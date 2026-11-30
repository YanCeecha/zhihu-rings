/**
 * 端到端冒烟测试：不依赖测试框架，直接打真实 HTTP 接口并校验数据结构。
 * 用法：node scripts/smoke.mjs [http://127.0.0.1:8787]
 * 说明：默认只用一个已缓存的话题，避免消耗直答额度；加 --full 会额外跑跨时空对质。
 */

const base = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "http://127.0.0.1:8787";
const full = process.argv.includes("--full");
const topic = "AI 会取代程序员吗";

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
}

async function json(path, options) {
  const response = await fetch(`${base}${path}`, options);
  const text = await response.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  return { response, body, text };
}

const health = await json("/api/health");
check("健康检查", health.response.ok && health.body?.ok === true, `dataSource=${health.body?.dataSource}`);

const topics = await json("/api/topics");
check("话题列表", topics.response.ok && topics.body?.curated?.length >= 3, `策展 ${topics.body?.curated?.length} 个`);

const rings = await json(`/api/rings?topic=${encodeURIComponent(topic)}`);
const result = rings.body;
const years = result?.years ?? [];
check("年轮接口", rings.response.ok && years.length >= 3, `${years.length} 圈 · ${result?.meta?.stats?.items ?? 0} 条内容`);
check(
  "每年都有主张与阵营",
  years.every((year) => year.headline && Array.isArray(year.stances) && year.stances.length >= 1)
);
check(
  "共识度在 0-100",
  years.every((year) => Number.isFinite(year.consensus) && year.consensus >= 0 && year.consensus <= 100)
);
check(
  "阵营份额合计接近 1",
  years.every((year) => Math.abs(year.stances.reduce((sum, stance) => sum + stance.share, 0) - 1) < 0.02)
);
check(
  "证据都指向真实链接",
  years.every((year) => year.stances.every((stance) => stance.evidence.every((item) => /^https?:\/\//.test(item.url))))
);
check("时间轴有总述", typeof result?.summary === "string" && result.summary.length > 10);

const advice = result?.advice;
check(
  "决策卡四段齐全",
  Boolean(
    advice &&
      Array.isArray(advice.expired) &&
      Array.isArray(advice.stillTrue) &&
      typeof advice.tension === "string" &&
      advice.tension.length > 5 &&
      typeof advice.move === "string" &&
      advice.move.length > 5
  ),
  advice ? `${advice.generatedBy} · 过期 ${advice.expired.length} / 仍成立 ${advice.stillTrue.length}` : "缺少 advice 字段"
);
check(
  "决策卡不越过年轮范围",
  Boolean(advice?.basis && advice.basis.fromYear === result.fromYear && advice.basis.toYear === result.toYear)
);

const poster = await fetch(`${base}/api/poster?topic=${encodeURIComponent(topic)}`);
const posterText = await poster.text();
check("分享卡是 SVG", poster.ok && posterText.startsWith("<svg") && posterText.includes("<text"));

const auth = await json("/api/auth/status");
check(
  "登录状态接口",
  auth.response.ok && typeof auth.body?.configured === "boolean" && typeof auth.body?.loggedIn === "boolean",
  `configured=${auth.body?.configured} mock=${auth.body?.mock}`
);

if (!auth.body?.configured && !auth.body?.mock) {
  const start = await fetch(`${base}/api/auth/zhihu/start`, { redirect: "manual" });
  check("未配置 OAuth 时给出明确 503", start.status === 503);
}

if (full) {
  const first = years[0]?.year;
  const last = years[years.length - 1]?.year;
  const duel = await json(`/api/duel?topic=${encodeURIComponent(topic)}&a=${first}&b=${last}`);
  check(
    "跨时空对质",
    duel.response.ok && duel.body?.a?.length > 20 && duel.body?.b?.length > 20,
    `${first} vs ${last} · ${duel.body?.generatedBy ?? "?"}`
  );
}

const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
// 用 exitCode 而不是 process.exit：Windows 下带着未关闭的 fetch 连接强制退出会触发 libuv 断言
process.exitCode = failed.length ? 1 : 0;
