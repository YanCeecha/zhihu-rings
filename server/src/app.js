import express from "express";
import fs from "node:fs";
import path from "node:path";
import { config, log } from "./config.js";
import { cached } from "./cache.js";
import { createHttpClient, ZhihuApiError } from "./zhihu/http.js";
import { createMockClient } from "./zhihu/mock.js";
import { buildRings } from "./pipeline/rings.js";
import { buildPersonalRings, PersonalRingsError } from "./pipeline/personal.js";
import { synthesizeDuel } from "./pipeline/llm.js";
import { renderPoster } from "./pipeline/poster.js";
import {
  SESSION_COOKIE,
  TOKEN_COOKIE,
  createSession,
  decryptToken,
  destroySession,
  encryptToken,
  exchangeCode,
  fetchProfile,
  getSession,
  oauthConfigured,
  oauthStatus,
  sessionCount,
  startAuthorization,
  verifyState
} from "./auth/zhihu-oauth.js";

/**
 * Express 应用工厂：本地/容器跑 `index.js`，云函数跑 `functions/api`，
 * 两边共用同一套路由，保证「本地能跑」和「线上能跑」是同一份代码。
 */
export function createApp({ serveStatic = true, staticDir = config.webDist } = {}) {
const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(express.json({ limit: "256kb" }));

// 简易内存限流：保护开放接口额度，避免演示期间被刷爆
const buckets = new Map();
function rateLimit({ windowMs = 60 * 60 * 1000, max = 30 } = {}) {
  return (req, res, next) => {
    const key = req.ip ?? "anonymous";
    const now = Date.now();
    if (buckets.size > 500) {
      for (const [k, v] of buckets) {
        if (now > v.resetAt) buckets.delete(k);
      }
    }
    const record = buckets.get(key) ?? { count: 0, resetAt: now + windowMs };
    if (now > record.resetAt) {
      record.count = 0;
      record.resetAt = now + windowMs;
    }
    record.count += 1;
    buckets.set(key, record);
    if (record.count > max) {
      res.status(429).json({ error: "RATE_LIMITED", message: "请求太频繁了，休息一下再来生成年轮。" });
      return;
    }
    next();
  };
}

let sharedLiveClient = null;
function liveClient() {
  if (!sharedLiveClient) {
    sharedLiveClient = createHttpClient({ accessSecret: config.accessSecret });
  }
  return sharedLiveClient;
}

const CURATED_TOPICS = [
  { topic: "AI 会取代程序员吗", hint: "十年里，从「不会」吵到「已经在发生」" },
  { topic: "考研值得吗", hint: "从改变命运，到重新算一笔账" },
  { topic: "在大湾区买房", hint: "从「赶紧上车」到「先租三年」" }
];

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    dataSource: config.dataSource,
    hasSecret: Boolean(config.accessSecret),
    model: config.zhidaModel,
    // 云函数走 API 网关会缓冲响应，SSE 不可用
    streaming: !config.noSse,
    node: process.version,
    time: new Date().toISOString()
  });
});

app.get("/api/topics", async (req, res) => {
  try {
    const { value } = await cached("hot", { limit: 20 }, async () => {
      if (config.dataSource === "mock") return createMockClient().hotList(20);
      return liveClient().hotList(20);
    });
    const seen = new Set(CURATED_TOPICS.map((entry) => entry.topic));
    const hot = value
      .map((entry) => {
        const raw = String(entry.title ?? "").replace(/[？?]$/, "");
        // 热榜标题太长，截断时避免停在标点后，展示更像一个「话题」
        const clipped = raw.length > 22 ? `${raw.slice(0, 22).replace(/[，、：；,.:;]+$/, "")}…` : raw;
        return { topic: clipped, hint: entry.summary || "知乎热榜话题", full: raw };
      })
      .filter((entry) => entry.topic && !seen.has(entry.topic))
      .slice(0, 4);
    res.json({ source: config.dataSource, curated: CURATED_TOPICS, hot });
  } catch (error) {
    log("topics failed", error?.message);
    res.json({ source: "fallback", curated: CURATED_TOPICS, hot: [] });
  }
});

async function generateRings({ topic, onEvent }) {
  const source = config.dataSource;
  if (source === "mock") {
    const result = await buildRings({ client: createMockClient(), topic, onEvent, source: "mock" });
    return result;
  }

  try {
    return await buildRings({ client: liveClient(), topic, onEvent, source: "live" });
  } catch (error) {
    log("live generation failed", error?.message);
    // 真实接口失败时用演示样本兜底，并在 meta 里如实标注，不伪装成线上数据
    const fallback = await buildRings({ client: createMockClient(), topic, onEvent, source: "mock" });
    fallback.meta.warnings = [
      ...(fallback.meta.warnings ?? []),
      `实时接口不可用（${error instanceof ZhihuApiError ? error.message : error?.message ?? "未知错误"}），已降级为演示样本`
    ];
    return fallback;
  }
}

// 管线逻辑变化时提升版本号，自动让旧缓存失效（v9：决策卡改用直答整理版（保留规则兜底））
const RINGS_VERSION = 9;
const PERSONAL_VERSION = 1;

function resolveUserAuth(req) {
  const session = getSession(readCookie(req, SESSION_COOKIE));
  const oauthToken = decryptToken(readCookie(req, TOKEN_COOKIE)) || session?.token || "";
  return { session, oauthToken };
}

async function generatePersonalForRequest(req, onEvent = () => {}) {
  const { session, oauthToken } = resolveUserAuth(req);
  if (!session) {
    throw new PersonalRingsError("请先使用知乎账号登录，再生成你的个人年轮。", {
      code: "LOGIN_REQUIRED",
      status: 401
    });
  }
  if (!oauthToken) {
    throw new PersonalRingsError("知乎登录凭证已过期，请重新点击「知乎登录」后再试。", {
      code: "TOKEN_EXPIRED",
      status: 401
    });
  }
  const source = config.dataSource;
  const client = source === "mock" ? createMockClient() : liveClient();
  return cached(
    "personal-rings",
    { uid: session.user.uid || session.user.name, source, v: PERSONAL_VERSION },
    () => buildPersonalRings({ client, oauthToken, user: session.user, onEvent, source }),
    { ttlMs: 1000 * 60 * 60 }
  );
}

app.get("/api/rings/me", rateLimit({ max: 30 }), async (req, res) => {
  try {
    const { value, cache } = await generatePersonalForRequest(req);
    res.json({ ...value, cache });
  } catch (error) {
    if (error instanceof PersonalRingsError) {
      res.status(error.status).json({ error: error.code, message: error.message });
      return;
    }
    res.status(500).json({ error: "PERSONAL_FAILED", message: error?.message ?? "个人年轮生成失败" });
  }
});

app.get("/api/rings", rateLimit({ max: 40 }), async (req, res) => {
  const rawTopic = String(req.query.topic ?? "").trim();
  const topic = rawTopic.slice(0, 40);
  const stream = !config.noSse && String(req.query.stream ?? "") === "1";

  if (!topic) {
    res.status(400).json({ error: "BAD_TOPIC", message: "请先输入一个话题" });
    return;
  }

  if (!stream) {
    try {
      const { value, cache } = await cached("rings", { topic, source: config.dataSource, v: RINGS_VERSION }, () =>
        generateRings({ topic, onEvent: () => {} })
      );
      res.json({ ...value, cache });
    } catch (error) {
      res.status(500).json({ error: "GENERATION_FAILED", message: error?.message ?? "生成失败" });
    }
    return;
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no"
  });
  const send = (payload) => {
    if (!res.writableEnded) res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };
  const heartbeat = setInterval(() => send({ type: "ping", at: Date.now() }), 15000);

  try {
    const { value, cache } = await cached("rings", { topic, source: config.dataSource, v: RINGS_VERSION }, () =>
      generateRings({ topic, onEvent: (event) => send({ type: "progress", ...event }) })
    );
    send({ type: "result", cache, data: value });
  } catch (error) {
    send({ type: "error", message: error?.message ?? "生成失败" });
  } finally {
    clearInterval(heartbeat);
    res.end();
  }

  res.on("close", () => clearInterval(heartbeat));
});

app.get("/api/duel", rateLimit({ max: 60 }), async (req, res) => {
  const isPersonal = String(req.query.mode ?? "") === "me";
  const topic = String(req.query.topic ?? "").trim().slice(0, 40);
  const yearA = Number(req.query.a);
  const yearB = Number(req.query.b);
  if ((!isPersonal && !topic) || !Number.isFinite(yearA) || !Number.isFinite(yearB) || yearA === yearB) {
    res.status(400).json({ error: "BAD_REQUEST", message: "需要 topic 与两个不同的年份" });
    return;
  }

  try {
    const { value } = isPersonal
      ? await generatePersonalForRequest(req)
      : await cached("rings", { topic, source: config.dataSource, v: RINGS_VERSION }, () =>
          generateRings({ topic, onEvent: () => {} })
        );
    const effectiveTopic = value.topic || topic;
    const ringA = value.years.find((year) => year.year === yearA);
    const ringB = value.years.find((year) => year.year === yearB);
    if (!ringA || !ringB) {
      res.status(404).json({ error: "YEAR_NOT_FOUND", message: "这两个年份里至少有一个没有样本" });
      return;
    }

    const duelScope = isPersonal ? `me:${resolveUserAuth(req).session?.user?.uid ?? ""}` : effectiveTopic;
    const { value: duel, cache } = await cached(
      "duel",
      { scope: duelScope, a: yearA, b: yearB, source: value.meta.source },
      async () => {
        if (value.meta.source !== "live") {
          return {
            a: `${ringA.year} 年的知乎：${ringA.dominant}`,
            b: `${ringB.year} 年的知乎：${ringB.dominant}`,
            whatChanged: `${ringA.year} 年的主流是「${ringA.headline}」，到 ${ringB.year} 年变成「${ringB.headline}」。`,
            oneLine: "变的不是问题本身，而是回答它的那批人所处的世界。",
            generatedBy: "rule"
          };
        }
        const result = await synthesizeDuel({
          client: liveClient(),
          topic: effectiveTopic,
          yearA: { ...ringA, evidence: flattenEvidence(ringA) },
          yearB: { ...ringB, evidence: flattenEvidence(ringB) }
        });
        return { ...result, generatedBy: "zhida" };
      }
    );

    res.json({ topic: effectiveTopic, yearA, yearB, ...duel, cache });
  } catch (error) {
    if (error instanceof PersonalRingsError) {
      res.status(error.status).json({ error: error.code, message: error.message });
      return;
    }
    res.status(500).json({ error: "DUEL_FAILED", message: error?.message ?? "对质生成失败" });
  }
});

app.get("/api/poster", rateLimit({ max: 120 }), async (req, res) => {
  const isPersonal = String(req.query.mode ?? "") === "me";
  const topic = String(req.query.topic ?? "").trim().slice(0, 40);
  const year = Number(req.query.year);
  if (!isPersonal && !topic) {
    res.status(400).json({ error: "BAD_TOPIC", message: "需要 topic" });
    return;
  }
  try {
    const { value } = isPersonal
      ? await generatePersonalForRequest(req)
      : await cached("rings", { topic, source: config.dataSource, v: RINGS_VERSION }, () =>
          generateRings({ topic, onEvent: () => {} })
        );
    const svg = renderPoster({ result: value, year: Number.isFinite(year) ? year : value.toYear });
    res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
    res.setHeader("Cache-Control", isPersonal ? "private, max-age=300" : "public, max-age=600");
    res.send(svg);
  } catch (error) {
    if (error instanceof PersonalRingsError) {
      res.status(error.status).json({ error: error.code, message: error.message });
      return;
    }
    res.status(500).json({ error: "POSTER_FAILED", message: error?.message ?? "分享卡生成失败" });
  }
});

function flattenEvidence(ring) {  const list = [];
  for (const stance of ring.stances ?? []) {
    for (const entry of stance.evidence ?? []) {
      if (!list.some((item) => item.id === entry.id)) list.push(entry);
    }
  }
  return list.slice(0, 6);
}

// ===== 知乎 OAuth 登录 =====

function readCookie(req, name) {
  const header = req.headers.cookie ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

function isSecure(req) {
  return req.secure || String(req.headers["x-forwarded-proto"] ?? "").includes("https");
}

function buildCookie(name, value, req, maxAgeSec) {
  const attributes = [`${name}=${value}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAgeSec}`];
  if (isSecure(req)) attributes.push("Secure");
  return attributes.join("; ");
}

function setSessionCookie(res, req, sid, encryptedTok = "", tokMaxAgeSec = 60 * 60 * 12) {
  const cookies = [buildCookie(SESSION_COOKIE, sid, req, 60 * 60 * 12)];
  if (encryptedTok) cookies.push(buildCookie(TOKEN_COOKIE, encryptedTok, req, tokMaxAgeSec));
  res.setHeader("Set-Cookie", cookies);
}

function clearSessionCookie(res, req) {
  res.setHeader("Set-Cookie", [
    buildCookie(SESSION_COOKIE, "", req, 0),
    buildCookie(TOKEN_COOKIE, "", req, 0)
  ]);
}

app.get("/api/auth/status", (req, res) => {
  const { session, oauthToken } = resolveUserAuth(req);
  res.json({
    ...oauthStatus(),
    loggedIn: Boolean(session),
    canBuildPersonal: Boolean(session && oauthToken),
    user: session?.user ?? null,
    sessions: sessionCount()
  });
});

app.get("/api/auth/zhihu/start", (req, res) => {
  if (!oauthConfigured() && !config.oauth.mock) {
    res.status(503).json({
      error: "OAUTH_NOT_CONFIGURED",
      message: "知乎 OAuth 凭证尚未配置（项目创建后由赛事页面分配 App ID / App Key）"
    });
    return;
  }
  res.redirect(startAuthorization());
});

// 仅在 OAUTH_MOCK=1 时可用：模拟知乎授权页把用户送回调
app.get("/api/auth/zhihu/mock-authorize", (req, res) => {
  if (!config.oauth.mock) {
    res.status(404).end();
    return;
  }
  const state = String(req.query.state ?? "");
  const separator = config.oauth.redirectUri.includes("?") ? "&" : "?";
  res.redirect(`${config.oauth.redirectUri}${separator}authorization_code=mock-code&state=${encodeURIComponent(state)}`);
});

app.get("/api/auth/zhihu/callback", async (req, res) => {
  const code = String(req.query.authorization_code ?? req.query.code ?? "");
  const state = String(req.query.state ?? "");

  if (!oauthConfigured() && !config.oauth.mock) {
    res.status(503).json({ error: "OAUTH_NOT_CONFIGURED", message: "知乎 OAuth 凭证尚未配置" });
    return;
  }
  if (!code) {
    res.redirect("/?login=failed&reason=no_code");
    return;
  }
  const stateCheck = verifyState(state);
  if (!stateCheck.ok) {
    res.redirect("/?login=failed&reason=bad_state");
    return;
  }

  try {
    const token = await exchangeCode(code);
    const profile = await fetchProfile(token.access_token);
    const sid = createSession({ token: token.access_token, profile });
    const rawExpires = Number(token.expires_in);
    const tokMaxAge = Number.isFinite(rawExpires) && rawExpires > 0 ? Math.min(rawExpires, 60 * 60 * 12) : 60 * 60 * 12;
    const encryptedTok = encryptToken(token.access_token, Date.now() + tokMaxAge * 1000);
    setSessionCookie(res, req, sid, encryptedTok, tokMaxAge);
    res.redirect("/?login=ok");
  } catch (error) {
    log("oauth failed", error?.message);
    res.redirect(`/?login=failed&reason=${encodeURIComponent(error?.message ?? "unknown")}`);
  }
});

app.post("/api/auth/logout", (req, res) => {
  destroySession(readCookie(req, SESSION_COOKIE));
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

// ===== 静态资源与 SPA 回退 =====
if (serveStatic && fs.existsSync(staticDir)) {
  app.use(express.static(staticDir, { maxAge: "1h", index: false }));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api/")) return next();
    res.sendFile(path.join(staticDir, "index.html"));
  });
} else if (serveStatic) {
  app.get("/", (req, res) => {
    res.type("text/plain").send("知乎年轮 API 已启动。前端未构建：请运行 npm run build，或使用 npm run dev 启动 Vite。");
  });
}

return app;
}
