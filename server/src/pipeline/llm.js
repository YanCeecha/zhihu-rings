import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";

/** 解析失败时把模型原文落盘，便于排查提示词与截断问题 */
function dumpRaw(content) {
  try {
    fs.mkdirSync(config.cacheDir, { recursive: true });
    const file = path.join(config.cacheDir, `llm-raw-${Date.now()}.txt`);
    fs.writeFileSync(file, content ?? "", "utf8");
    return file;
  } catch {
    return "";
  }
}

/** 从模型输出里抠出 JSON：兼容 ```json 代码块、前后解释性文字、全角引号等常见脏格式 */
export function extractJson(text) {
  if (!text) return null;
  let cleaned = String(text).trim();

  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) cleaned = fence[1].trim();

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;

  const slice = cleaned.slice(start, end + 1);
  try {
    return JSON.parse(slice);
  } catch {
    try {
      return JSON.parse(slice.replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, "$1"));
    } catch {
      return null;
    }
  }
}

function compactYearBuckets(buckets, { perYear = 5, excerpt = 90 } = {}) {
  return buckets.map((bucket) => ({
    year: bucket.year,
    items: bucket.items.slice(0, perYear).map((entry) => ({
      id: entry.id,
      title: entry.title,
      excerpt: (entry.excerpt || "").slice(0, excerpt),
      votes: entry.votes
    }))
  }));
}

const STANCE_KEYS = ["support", "oppose", "conditional", "neutral"];

function clampShare(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(1, num));
}

/**
 * 用知乎直答把「按年分桶的原始内容」提炼成「时代主张 + 观点阵营 + 共识度」。
 * 任何异常都返回 null，由调用方走规则综合，保证 Demo 不会因为一次模型失败而空白。
 */
export async function synthesizeRings({ client, topic, buckets, onEvent = () => {} }) {
  const payload = compactYearBuckets(buckets);
  if (!payload.length) return null;

  const allowedIds = new Set(payload.flatMap((bucket) => bucket.items.map((entry) => entry.id)));

  const system = [
    "你是知乎的内容策展人，擅长把十几年的社区讨论整理成一部「观点变迁史」。",
    "你的输出必须是严格合法的 JSON，不能包含 Markdown 代码块、注释或解释性文字。",
    "你只能基于用户提供的材料下判断，不得引入材料之外的事实或数据。"
  ].join("");

  const user = [
    `话题：「${topic}」`,
    `下面是这个话题在知乎与全网的真实内容，按年份分组（id / 标题 / 摘要 / 赞数）：`,
    JSON.stringify(payload),
    "",
    "请完成：",
    "1. 为每一年提炼一句「那一年的主流答案」（headline，18 字以内，要像那个年代的断言）。",
    "2. 用一句话概括当年最主流的答案（dominant，40 字以内）。",
    "3. 把当年内容归入 2-4 个观点阵营，阵营 key 从 support / oppose / conditional / neutral 中选；每个阵营的 claim 不超过 26 字。",
    "4. 找出共识发生明显迁移的年份，写进 turningPoints 并解释「为什么变」（note，50 字以内）。",
    "5. 写一段总述 summary（120 字以内），描述这个话题的共识迁移轨迹。",
    "",
    "输出 JSON 结构：",
    '{"summary":"","years":[{"year":2014,"headline":"","dominant":"","stances":[{"key":"support","label":"看好","share":0.5,"claim":"","evidence":["id1"]}]}],"turningPoints":[{"year":2019,"note":""}]}',
    "",
    "硬性约束：",
    "- evidence 只能使用上文出现过的 id，不要编造。",
    "- 同一年内各阵营 share 之和为 1。",
    "- 上游材料里没有内容的年份不要输出。",
    "- label 用中文短标签（2-6 字）。",
    "- 严格控制在上面给定的字数上限内，输出越短越好，不要展开解释。",
    "- 只输出 JSON 本身，不要任何前后缀说明。"
  ].join("\n");

  try {
    onEvent({ type: "synthesis_start", years: payload.length });
    const data = await client.answer({
      messages: [
        { role: "system", content: system },
        { role: "user", content: user }
      ],
      model: config.zhidaModel
    });
    const content = data?.choices?.[0]?.message?.content ?? "";
    const finish = data?.choices?.[0]?.finish_reason ?? "unknown";
    const json = extractJson(content);
    if (!json || !Array.isArray(json.years)) {
      const file = dumpRaw(content);
      throw new Error(
        `直答返回内容无法解析为 JSON（${content.length} 字，finish=${finish}${file ? `，原文见 ${path.basename(file)}` : ""}）`
      );
    }

    const years = json.years
      .map((year) => {
        const stances = (year.stances ?? [])
          .map((stance) => ({
            key: STANCE_KEYS.includes(stance.key) ? stance.key : "neutral",
            label: String(stance.label ?? "").slice(0, 8) || "其他",
            share: clampShare(stance.share),
            claim: String(stance.claim ?? "").slice(0, 120),
            evidence: (stance.evidence ?? []).filter((id) => allowedIds.has(String(id))).map(String)
          }))
          .filter((stance) => stance.share > 0.02);
        return {
          year: Number(year.year),
          headline: String(year.headline ?? "").slice(0, 40),
          dominant: String(year.dominant ?? "").slice(0, 140),
          consensus: Math.max(0, Math.min(100, Number(year.consensus) || 0)),
          shift: String(year.shift ?? "").slice(0, 80),
          stances
        };
      })
      .filter((year) => Number.isFinite(year.year) && year.headline);

    if (!years.length) return null;
    onEvent({ type: "synthesis_done", years: years.length });

    return {
      summary: String(json.summary ?? "").slice(0, 400),
      years,
      turningPoints: (json.turningPoints ?? [])
        .map((point) => ({ year: Number(point.year), note: String(point.note ?? "").slice(0, 120) }))
        .filter((point) => Number.isFinite(point.year))
    };
  } catch (error) {
    onEvent({ type: "synthesis_error", message: error?.message ?? "直答调用失败" });
    throw new Error(error?.message ?? "直答调用失败");
  }
}

/**
 * 跨时空对质：让两个年份各自基于当年的真实材料作答，并解释「为什么答案变了」。
 */
export async function synthesizeDuel({ client, topic, yearA, yearB }) {
  const system = [
    "你是知乎的「时代代言人」，负责用某个年份的真实社区材料，重演那一年的知乎会怎么回答同一个问题。",
    "输出必须是严格合法 JSON，不要 Markdown 代码块或额外解释。",
    "只能使用给出的材料，不得编造数据、作者或事件。"
  ].join("");

  const buildSide = (ring) => ({
    year: ring.year,
    headline: ring.headline,
    dominant: ring.dominant,
    stances: ring.stances.map((stance) => ({ label: stance.label, claim: stance.claim })),
    evidence: ring.evidence.slice(0, 5).map((entry) => ({
      title: entry.title,
      excerpt: (entry.excerpt || "").slice(0, 120),
      votes: entry.votes,
      author: entry.author
    }))
  });

  const user = [
    `话题：「${topic}」`,
    `A 组：${yearA.year} 年的知乎`,
    JSON.stringify(buildSide(yearA)),
    `B 组：${yearB.year} 年的知乎`,
    JSON.stringify(buildSide(yearB)),
    "",
    "请分别以两个年份的社区口吻各写一段回答（每段 130-170 字，第一人称，用那个年代的语气和关注点），",
    "再指出两段回答的分歧核心（what_changed，80 字以内），最后给出一句「这十年真正改变的是什么」（one_line，30 字以内）。",
    "",
    '输出 JSON：{"a":"","b":"","what_changed":"","one_line":""}'
  ].join("\n");

  const data = await client.answer({
    messages: [
      { role: "system", content: system },
      { role: "user", content: user }
    ],
    model: config.zhidaDuelModel
  });
  const json = extractJson(data?.choices?.[0]?.message?.content ?? "");
  if (!json?.a || !json?.b) throw new Error("直答未能返回可用的对质内容");
  return {
    a: String(json.a).slice(0, 800),
    b: String(json.b).slice(0, 800),
    whatChanged: String(json.what_changed ?? "").slice(0, 300),
    oneLine: String(json.one_line ?? "").slice(0, 120)
  };
}
