/**
 * 组装 CloudBase「事件型云函数」部署包：build/function
 *
 * 为什么是事件函数：
 * - 环境默认的 HTTP 路由把函数注册为 SCF（事件函数），Web 函数会被路由拒绝（FUNCTIONS_PARAM_INVALID）；
 * - 事件函数经 API 网关转发，响应会被缓冲 → SSE 不可用，因此注入 NO_SSE=1，
 *   前端读 /api/health 的 streaming=false 自动切换成一次性请求。
 *
 * 结构：
 *   index.js        云函数入口（CJS，serverless-http 适配 Express）
 *   package.json    运行依赖
 *   server/         业务代码（ESM）
 *   web/dist/       前端产物（由同一个函数托管，避免跨域）
 *   cloudbaserc.json 超时/内存/环境变量
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = path.join(root, "build/function");

const SKIP = new Set(["node_modules", "dist", ".cache", ".env"]);

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const source = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(source, dest);
    else fs.copyFileSync(source, dest);
  }
}

function readEnvFile() {
  const file = path.join(root, ".env");
  const map = new Map();
  if (!fs.existsSync(file)) return map;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match) map.set(match[1], match[2].trim());
  }
  return map;
}

fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });

// 1. 云函数入口（CJS）
fs.copyFileSync(path.join(root, "functions/api/index.js"), path.join(target, "index.js"));

// 2. 业务代码（ESM）
copyDir(path.join(root, "server/src"), path.join(target, "server/src"));
fs.writeFileSync(path.join(target, "server/package.json"), JSON.stringify({ type: "module" }, null, 2));

// 3. 前端产物：保持 web/dist 相对路径，服务端配置无需改动
const dist = path.join(root, "web/dist");
if (!fs.existsSync(dist)) {
  console.error("缺少 web/dist：先运行 npm run build");
  process.exit(1);
}
copyDir(dist, path.join(target, "web/dist"));

// 4. 运行依赖
fs.writeFileSync(
  path.join(target, "package.json"),
  JSON.stringify(
    {
      name: "zhihu-rings-function",
      version: "1.0.0",
      private: true,
      main: "index.js",
      dependencies: {
        express: "^4.21.2",
        "serverless-http": "^3.2.0"
      }
    },
    null,
    2
  )
);

// 5. cloudbaserc.json：超时、内存、环境变量写在配置里，避免密钥出现在命令行
const localEnv = readEnvFile();
const envId = process.env.CLOUDBASE_ENV_ID || "zhihu-historygo-d7f63mdw43facb96";
const secret = localEnv.get("ZHIHU_ACCESS_SECRET") ?? process.env.ZHIHU_ACCESS_SECRET ?? "";

// OAuth 三个变量只在真的填了才下发：空值会让服务端以为「已配置」，反而制造 401
const OAUTH_KEYS = ["ZHIHU_OAUTH_APP_ID", "ZHIHU_OAUTH_APP_KEY", "ZHIHU_OAUTH_REDIRECT_URI"];
const oauthEnv = {};
for (const key of OAUTH_KEYS) {
  const value = (localEnv.get(key) ?? process.env[key] ?? "").trim();
  if (value) oauthEnv[key] = value;
}

fs.writeFileSync(
  path.join(target, "cloudbaserc.json"),
  JSON.stringify(
    {
      envId,
      functionRoot: "./",
      functions: [
        {
          name: "api",
          handler: "index.main",
          runtime: "Nodejs20.19",
          timeout: 60,
          memorySize: 512,
          installDependency: true,
          envVariables: {
            DATA_SOURCE: "live",
            NO_SSE: "1",
            CACHE_DIR: "/tmp/.cache",
            ZHIHU_ACCESS_SECRET: secret,
            ZHIDA_MODEL: "zhida-fast-1p5",
            ZHIDA_DUEL_MODEL: "zhida-thinking-1p5",
            ...oauthEnv
          }
        }
      ]
    },
    null,
    2
  )
);

if (Object.keys(oauthEnv).length) {
  console.log(`[function] 已带上 OAuth 变量：${Object.keys(oauthEnv).join(", ")}`);
} else {
  console.log("[function] 未配置 OAuth 变量（登录入口在线上会保持隐藏）");
}

const files = fs.readdirSync(target, { recursive: true }).filter((entry) => fs.statSync(path.join(target, entry)).isFile());
console.log(`[function] 已生成 build/function（事件函数），共 ${files.length} 个文件，envId=${envId}`);
