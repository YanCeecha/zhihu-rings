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
  zhidaModel: process.env.ZHIDA_MODEL || "zhida-thinking-1p5",
  cacheDir: path.resolve(rootDir, process.env.CACHE_DIR || ".cache"),
  cacheTtlMs: Number(process.env.CACHE_TTL_MS || 1000 * 60 * 60 * 8),
  verbose: bool(process.env.VERBOSE, false),
  oauth: {
    appId: (process.env.ZHIHU_OAUTH_APP_ID || "").trim(),
    appKey: (process.env.ZHIHU_OAUTH_APP_KEY || "").trim(),
    redirectUri: process.env.ZHIHU_OAUTH_REDIRECT_URI || "http://127.0.0.1:8787/api/auth/zhihu/callback"
  }
};

export function log(...args) {
  if (config.verbose) console.log("[rings]", ...args);
}
