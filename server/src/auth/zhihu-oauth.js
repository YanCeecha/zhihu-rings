/**
 * 知乎 OAuth（Authorization Code Flow）
 *
 * 协议要点（来自官方文档 + 线上实测）：
 * - 授权页：GET https://openapi.zhihu.com/authorize?redirect_uri=&app_id=&response_type=code
 * - 回调参数实测为 authorization_code（兼容 code）
 * - 换 token：POST https://openapi.zhihu.com/access_token（表单，code 参数）
 * - 基础信息：GET https://openapi.zhihu.com/user（Bearer = 用户 access_token）
 * - 回调不保证带回 state；uid 可能超出 JS 安全整数，需要无损解析
 *
 * 会话：浏览器只拿一个随机的 HttpOnly 会话标识，access_token 留在服务端内存。
 * 单实例 Demo 用进程内 Map；多实例部署时应换成共享存储。
 */

import crypto from "node:crypto";
import { config } from "../config.js";

const AUTHORIZE_URL = "https://openapi.zhihu.com/authorize";
const TOKEN_URL = "https://openapi.zhihu.com/access_token";
const PROFILE_URL = "https://openapi.zhihu.com/user";

const sessions = new Map();
const usedStates = new Map();

export const SESSION_COOKIE = "rings_sid";
export const TOKEN_COOKIE = "rings_tok";
const SESSION_TTL_MS = 1000 * 60 * 60 * 12;
const STATE_TTL_MS = 1000 * 60 * 10;

function pruneExpired(map, now = Date.now()) {
  if (map.size < 200) return;
  for (const [key, entry] of map) {
    const exp = typeof entry === "number" ? entry : entry?.expiresAt;
    if (!exp || exp < now) map.delete(key);
  }
}

export function oauthConfigured() {
  return Boolean(config.oauth.appId && config.oauth.appKey);
}

export function oauthStatus() {
  return {
    configured: oauthConfigured(),
    mock: config.oauth.mock,
    redirectUri: config.oauth.redirectUri
  };
}

export function startAuthorization() {
  const state = signToken({ n: crypto.randomBytes(12).toString("hex"), e: Date.now() + STATE_TTL_MS });

  if (config.oauth.mock) {
    // 本地联调：绕过知乎授权页，直接回到自己的回调，验证会话与页面逻辑
    return `/api/auth/zhihu/mock-authorize?state=${state}`;
  }

  const params = new URLSearchParams({
    redirect_uri: config.oauth.redirectUri,
    app_id: config.oauth.appId,
    response_type: "code",
    state
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

/**
 * 回调里的 state 只在平台回传时校验；未回传时按协议现状跳过（不能因此当成强 CSRF 防护）。
 * 使用 HMAC 签名无状态令牌，确保 CloudBase 多实例分发 /start 与 /callback 时也能跨实例验证。
 */
export function verifyState(state) {
  if (!state) return { ok: true, checked: false };
  const payload = verifyToken(state);
  if (!payload || !payload.n) return { ok: false, checked: true };
  if (usedStates.has(state)) return { ok: false, checked: true };
  pruneExpired(usedStates);
  usedStates.set(state, payload.e);
  return { ok: true, checked: true };
}

export function parseUidLosslessly(text) {
  // uid 是 int64，直接 JSON.parse 会丢精度：先把 uid 数字转成字符串再解析
  const safe = String(text ?? "").replace(/"uid"\s*:\s*(\d{6,})/g, '"uid":"$1"');
  return JSON.parse(safe);
}

export function parseTokenResponse(text, status = 200) {
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  const tokenObj = json?.access_token
    ? json
    : json?.data && typeof json.data === "object" && json.data.access_token
      ? json.data
      : null;
  if (!tokenObj?.access_token) {
    const detail =
      (typeof json?.data === "string" && json.data) ||
      json?.error ||
      json?.message ||
      `换取 access_token 失败（HTTP ${status}）`;
    throw new Error(detail);
  }
  return tokenObj;
}

export function parseProfileResponse(text) {
  let raw;
  try {
    raw = parseUidLosslessly(text);
  } catch {
    throw new Error("知乎用户信息格式异常");
  }
  const profile =
    raw?.uid || raw?.hash_id
      ? raw
      : raw?.data && typeof raw.data === "object" && (raw.data.uid || raw.data.hash_id)
        ? raw.data
        : null;
  if (!profile) {
    const detail = (typeof raw?.data === "string" && raw.data) || raw?.message || raw?.error || "";
    throw new Error(detail ? `获取知乎用户信息失败：${detail}` : "知乎用户信息缺少有效标识");
  }
  return profile;
}

export async function exchangeCode(code) {
  if (config.oauth.mock) {
    return { access_token: `mock-${code}`, token_type: "Bearer", expires_in: 7200 };
  }

  const body = new URLSearchParams({
    app_id: config.oauth.appId,
    app_key: config.oauth.appKey,
    grant_type: "authorization_code",
    redirect_uri: config.oauth.redirectUri,
    code
  });

  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(20000)
  });
  const text = await response.text();
  return parseTokenResponse(text, response.status);
}

export async function fetchProfile(accessToken) {
  if (config.oauth.mock) {
    return {
      uid: "10086",
      fullname: "看山的测试号",
      headline: "本地联调账号",
      avatar_path: "",
      url: ""
    };
  }

  const response = await fetch(PROFILE_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(20000)
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`获取知乎用户信息失败（HTTP ${response.status}）`);
  return parseProfileResponse(text);
}

/** 会话签名密钥：优先用 OAuth app key（只存服务端），没配置时退回本地开发值 */
function sessionSecret() {
  return process.env.SESSION_SECRET || config.oauth.appKey || "rings-dev-session-secret";
}

function b64url(input) {
  return Buffer.from(input).toString("base64url");
}

/**
 * 无状态会话：身份信息签名后放进 HttpOnly Cookie。
 * 为什么不用进程内 Map 当唯一真源：CloudBase 云函数可能起多个实例，
 * 回调落在 A 实例、下一次 /api/auth/status 落在 B 实例时，Map 里查不到 → 用户「登录了但显示未登录」。
 * 现在任何实例都能靠签名自证 Cookie，Map 只用来统计活跃会话数。
 * 代价：退出登录靠清 Cookie，token 无法服务端吊销（Demo 场景可接受；token 不放进 Cookie）。
 */
function signToken(payload) {
  const body = b64url(JSON.stringify(payload));
  const mac = crypto.createHmac("sha256", sessionSecret()).update(body).digest("base64url");
  return `${body}.${mac}`;
}

function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expected = crypto.createHmac("sha256", sessionSecret()).update(body).digest("base64url");
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!payload?.e || payload.e < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function tokenCipherKey() {
  return crypto.createHash("sha256").update(`rings-oauth-tok:${sessionSecret()}`).digest();
}

function encryptJson(payload) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", tokenCipherKey(), iv);
  const plain = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

function decryptJson(encoded) {
  if (!encoded || typeof encoded !== "string") return null;
  const parts = encoded.split(".");
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], "base64url");
    const tag = Buffer.from(parts[1], "base64url");
    const data = Buffer.from(parts[2], "base64url");
    if (iv.length !== 12 || tag.length !== 16) return null;
    const decipher = crypto.createDecipheriv("aes-256-gcm", tokenCipherKey(), iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
    return JSON.parse(plain);
  } catch {
    return null;
  }
}

/**
 * 加密保存 OAuth access_token（AES-256-GCM），保留导出供旧 Cookie 兼容与单测使用。
 */
export function encryptToken(token, expiresAt = Date.now() + SESSION_TTL_MS) {
  if (!token) return "";
  return encryptJson({ t: String(token), e: Number(expiresAt) });
}

export function decryptToken(encoded) {
  const payload = decryptJson(encoded);
  if (!payload?.t || !payload?.e || payload.e < Date.now()) return null;
  return String(payload.t);
}

/**
 * 单条 AES-256-GCM 加密会话：把用户基础信息与 OAuth access_token 合并进同一条 HttpOnly Cookie（rings_sid）。
 * 为什么必须单条 Cookie：腾讯云 CloudBase HTTP 网关（tcbgw）不支持多条 Set-Cookie 数组，
 * 发两条时会吞掉第一条 rings_sid 导致跳回后始终未登录；单条加密 Cookie 既跨多实例无状态自证，
 * 又保证浏览器 JS 不可读、网关 100% 透传。
 */
export function createSession({ token = "", tokenExpiresIn, profile }) {
  const now = Date.now();
  const sessionExpiresAt = now + SESSION_TTL_MS;
  const rawTokSec = Number(tokenExpiresIn);
  const tokenExpiresAt =
    token && Number.isFinite(rawTokSec) && rawTokSec > 0
      ? now + Math.min(rawTokSec * 1000, SESSION_TTL_MS)
      : sessionExpiresAt;
  const user = {
    uid: String(profile.uid ?? profile.hash_id ?? ""),
    name: String(profile.fullname ?? profile.name ?? "知乎用户"),
    headline: String(profile.headline ?? ""),
    avatar: String(profile.avatar_path ?? profile.avatar_url ?? profile.avatar ?? "")
  };
  const payload = {
    u: user,
    t: token ? String(token) : "",
    te: token ? tokenExpiresAt : 0,
    e: sessionExpiresAt
  };
  const sid = encryptJson(payload);
  pruneExpired(sessions);
  sessions.set(sid, { token: payload.t, tokenExpiresAt: payload.te, user, expiresAt: sessionExpiresAt });
  return sid;
}

export function getSession(sid) {
  if (!sid) return null;
  const now = Date.now();
  const cached = sessions.get(sid);
  if (cached) {
    if (cached.expiresAt < now) {
      sessions.delete(sid);
      return null;
    }
    const validToken = cached.token && (!cached.tokenExpiresAt || cached.tokenExpiresAt > now) ? cached.token : "";
    return { ...cached, token: validToken };
  }

  // 优先解析新版 3 段式 AES-256-GCM 单条加密会话
  const decrypted = decryptJson(sid);
  if (decrypted && decrypted.u && decrypted.e && decrypted.e > now) {
    const validToken = decrypted.t && (!decrypted.te || decrypted.te > now) ? String(decrypted.t) : "";
    const session = {
      token: validToken,
      tokenExpiresAt: Number(decrypted.te || 0),
      user: decrypted.u,
      expiresAt: decrypted.e
    };
    pruneExpired(sessions, now);
    sessions.set(sid, session);
    return session;
  }

  // 向后兼容旧版 2 段式 HMAC 签名 Cookie
  const payload = verifyToken(sid);
  if (!payload || !payload.u) return null;
  pruneExpired(sessions, now);
  const session = { token: "", tokenExpiresAt: 0, user: payload.u, expiresAt: payload.e };
  sessions.set(sid, session);
  return session;
}

export function destroySession(sid) {
  if (sid) sessions.delete(sid);
}

export function sessionCount() {
  return sessions.size;
}
