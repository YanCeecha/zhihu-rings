/**
 * 一条命令把当前仓库部署到 CloudBase 云托管。
 *
 * 为什么用 Node 而不是直接敲 CLI：`--env-params` 需要传一段 JSON，
 * Windows 的 PowerShell 会把参数里的双引号吃掉，导致 CLI 报
 * "must be a valid JSON string"。用 spawnSync 传参数数组可以完全绕开 shell 转义。
 *
 * 用法：
 *   node scripts/deploy-cloudbase.mjs <envId> [--min-num 0] [--max-num 1]
 * 依赖：已 `tcb login`，且环境已开通云托管。
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const envId = args.find((arg) => !arg.startsWith("--"));
if (!envId) {
  console.error("用法：node scripts/deploy-cloudbase.mjs <envId>");
  process.exit(1);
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

const localEnv = readEnvFile();
const secret = localEnv.get("ZHIHU_ACCESS_SECRET") ?? process.env.ZHIHU_ACCESS_SECRET ?? "";
if (!secret) {
  console.error("缺少 ZHIHU_ACCESS_SECRET：先在 .env 里配置，或设置同名环境变量");
  process.exit(1);
}

const envParams = {
  DATA_SOURCE: "live",
  ZHIHU_ACCESS_SECRET: secret,
  ZHIDA_MODEL: "zhida-fast-1p5",
  ZHIDA_DUEL_MODEL: "zhida-thinking-1p5"
};

// 部署源目录：只带运行所需文件，避免把 node_modules / .cache 传上去
const sourceDir = path.join(root, "build/cloudrun");
if (!fs.existsSync(path.join(sourceDir, "package.json"))) {
  console.error("缺少 build/cloudrun：先运行 `node scripts/prepare-deploy.mjs`");
  process.exit(1);
}

const cli = path.join(
  process.env.APPDATA ?? "",
  ""
);
const cliCandidates = [
  path.join(path.dirname(process.execPath), "node_modules/@cloudbase/cli/dist/standalone/cli.js"),
  "D:/cli-home/npm-global/node_modules/@cloudbase/cli/dist/standalone/cli.js"
];
const cliEntry = cliCandidates.find((candidate) => fs.existsSync(candidate));
if (!cliEntry) {
  console.error("找不到 @cloudbase/cli，请先 npm i -g @cloudbase/cli");
  process.exit(1);
}

const cliArgs = [
  cliEntry,
  "cloudrun",
  "deploy",
  "-e",
  envId,
  "--service-name",
  "zhihu-rings",
  "--source",
  sourceDir,
  "--port",
  "8787",
  "--env-params",
  JSON.stringify(envParams),
  "--open-access-types",
  "PUBLIC",
  "--min-num",
  "0",
  "--max-num",
  "1",
  "--force",
  "--wait"
];

console.log(`[deploy] env=${envId} source=${sourceDir}`);
const result = spawnSync(process.execPath, cliArgs, { stdio: "inherit", cwd: root });
process.exit(result.status ?? 1);
