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
const pendingStates = new Map();

export const SESSION_COOKIE = "rings_sid";
const SESSION_TTL_MS = 1000 * 60 * 60 * 12;
const STATE_TTL_MS = 1000 * 60 * 10;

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
  const state = crypto.randomBytes(16).toString("hex");
  pendingStates.set(state, Date.now() + STATE_TTL_MS);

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

/** 回调里的 state 只在平台回传时校验；未回传时按协议现状跳过（不能因此当成强 CSRF 防护） */
export function verifyState(state) {
  if (!state) return { ok: true, checked: false };
  const expiresAt = pendingStates.get(state);
  if (!expiresAt) return { ok: false, checked: true };
  pendingStates.delete(state);
  if (expiresAt < Date.now()) return { ok: false, checked: true };
  return { ok: true, checked: true };
}

function parseUidLosslessly(text) {
  // uid 是 int64，直接 JSON.parse 会丢精度：先把 uid 数字转成字符串再解析
  const safe = text.replace(/"uid"\s*:\s*(\d{6,})/g, '"uid":"$1"');
  return JSON.parse(safe);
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
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  if (!json?.access_token) {
    throw new Error(json?.error ?? json?.message ?? `换取 access_token 失败（HTTP ${response.status}）`);
  }
  return json;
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
  const profile = parseUidLosslessly(text);
  if (!profile?.uid && !profile?.hash_id) throw new Error("知乎用户信息缺少有效标识");
  return profile;
}

export function createSession({ token, profile }) {
  const sid = crypto.randomBytes(24).toString("hex");
  sessions.set(sid, {
    token,
    user: {
      uid: String(profile.uid ?? ""),
      name: profile.fullname ?? "知乎用户",
      headline: profile.headline ?? "",
      avatar: profile.avatar_path ?? ""
    },
    expiresAt: Date.now() + SESSION_TTL_MS
  });
  return sid;
}

export function getSession(sid) {
  if (!sid) return null;
  const session = sessions.get(sid);
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    sessions.delete(sid);
    return null;
  }
  return session;
}

export function destroySession(sid) {
  if (sid) sessions.delete(sid);
}

export function sessionCount() {
  return sessions.size;
}
