import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../..");

function bool(value, fallback = false) {
  if (value === undefined) return fallback;
  return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
}

const accessSecret = (process.env.ZHIHU_ACCESS_SECRET || "").trim();
const requestedSource = (process.env.DATA_SOURCE || "auto").toLowerCase();

export const config = {
  rootDir,
  serverDir: path.resolve(__dirname, ".."),
  webDist: path.resolve(rootDir, "web/dist"),
  port: Number(process.env.PORT || 8787),
  accessSecret,
  // auto: 有 secret 走真实接口，否则使用演示数据；显式 live 时即使没有 secret 也会尝试（用于报错观察）
  dataSource: requestedSource === "auto" ? (accessSecret ? "live" : "mock") : requestedSource,
  // 结构化提炼用 fast 档：thinking 档的 reasoning 会挤占输出预算，导致长 JSON 被截断
  zhidaModel: process.env.ZHIDA_MODEL || "zhida-fast-1p5",
  // 跨时空对质输出较短、更看重表达质量，默认用 thinking 档
  zhidaDuelModel: process.env.ZHIDA_DUEL_MODEL || "zhida-thinking-1p5",
  // 直答单次请求覆盖的年数：太长会触发服务端兜底（返回与话题无关的内容）
  synthesisChunk: Number(process.env.SYNTHESIS_CHUNK || 5),
  // 直答提炼的总时间预算（毫秒），超时后剩余年份走规则综合
  synthesisDeadlineMs: Number(process.env.SYNTHESIS_DEADLINE_MS || 45000),
  // 云函数（API 网关）会缓冲响应，SSE 不可用；开启后前端直接走一次性请求
  noSse: bool(process.env.NO_SSE, false),
  cacheDir: path.resolve(rootDir, process.env.CACHE_DIR || ".cache"),
  cacheTtlMs: Number(process.env.CACHE_TTL_MS || 1000 * 60 * 60 * 8),
  verbose: bool(process.env.VERBOSE, false),
  oauth: {
    appId: (process.env.ZHIHU_OAUTH_APP_ID || "").trim(),
    appKey: (process.env.ZHIHU_OAUTH_APP_KEY || "").trim(),
    redirectUri: process.env.ZHIHU_OAUTH_REDIRECT_URI || "http://127.0.0.1:8787/api/auth/zhihu/callback",
    // 本地联调：跳过知乎授权页，验证会话与页面逻辑（绝不在生产开启）
    mock: bool(process.env.OAUTH_MOCK, false)
  }
};

export function log(...args) {
  if (config.verbose) console.log("[rings]", ...args);
}
