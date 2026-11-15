/**
 * 本地用 API 网关事件直接调用云函数入口，验证 serverless-http 适配是否正常。
 * 用法：node scripts/invoke-function.mjs
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "build/function/index.js"));

process.env.DATA_SOURCE = process.env.DATA_SOURCE || "mock";
process.env.NO_SSE = "1";

const fn = require(path.join(root, "build/function/index.js"));

function event(pathname, method = "GET", query = null) {
  return {
    path: pathname,
    httpMethod: method,
    headers: { host: "127.0.0.1", "user-agent": "local-invoke" },
    queryStringParameters: query,
    isBase64Encoded: false,
    body: ""
  };
}

for (const [label, ev] of [
  ["health", event("/api/health")],
  ["topics", event("/api/topics")],
  ["spa root", event("/")],
  ["rings", event("/api/rings", "GET", { topic: "考研值得吗" })]
]) {
  const started = Date.now();
  try {
    const res = await fn.main(ev, {});
    const body = String(res.body ?? "");
    const preview = body.slice(0, 90).replace(/\s+/g, " ");
    console.log(
      `${label}: status=${res.statusCode} type=${res.headers?.["content-type"] ?? ""} len=${body.length} ${(
        (Date.now() - started) / 1000
      ).toFixed(1)}s`
    );
    if (label !== "rings") console.log(`   ${preview}`);
  } catch (error) {
    console.log(`${label}: ERROR ${error.message}`);
  }
}
