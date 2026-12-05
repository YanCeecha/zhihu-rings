/**
 * 一条命令接通知乎 OAuth（拿到 APP_ID / APP_KEY 之后跑这个，别手改三处配置）
 *
 * 用法：
 *   node scripts/oauth-setup.mjs --app-id 2001234567 --app-key 8ebd73848xxxxxxxx
 *   node scripts/oauth-setup.mjs --app-id ... --app-key ... --redirect https://<域名>/api/auth/zhihu/callback
 *   node scripts/oauth-setup.mjs --app-id ... --app-key ... --deploy      # 顺手构建 + 打包 + 部署
 *   node scripts/oauth-setup.mjs --show                                  # 只看当前配置状态（密钥打码）
 *
 * 做四件事：
 *   1. 校验 APP_ID / APP_KEY 形态（APP_ID 是纯数字，APP_KEY 是 32 位十六进制）
 *   2. 幂等写入 .env（保留原有内容与注释，只覆盖这三个 key）
 *   3. 校验回调地址与线上域名一致（不一致就是 400 redirect_uri_mismatch 的来源）
 *   4. --deploy 时依次跑 npm run build → prepare-function → tcb fn deploy
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envFile = path.join(root, ".env");

const PROD_ORIGIN = "https://zhihu-historygo-d7f63mdw43facb96-1318035811.ap-shanghai.app.tcloudbase.com";
const PROD_CALLBACK = `${PROD_ORIGIN}/api/auth/zhihu/callback`;
const ENV_ID = process.env.CLOUDBASE_ENV_ID || "zhihu-historygo-d7f63mdw43facb96";

function parseArgs(argv) {
  const out = { flags: new Set(), values: {} };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      out.values[key] = next;
      i += 1;
    } else {
      out.flags.add(key);
    }
  }
  return out;
}

function readEnvFile() {
  const map = new Map();
  if (!fs.existsSync(envFile)) return map;
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match) map.set(match[1], match[2].trim());
  }
  return map;
}

function upsertEnv(updates) {
  const original = fs.existsSync(envFile) ? fs.readFileSync(envFile, "utf8") : "";
  const lines = original.length ? original.split(/\r?\n/) : [];
  const pending = new Map(Object.entries(updates));

  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].match(/^\s*([A-Z0-9_]+)\s*=/);
    if (match && pending.has(match[1])) {
      lines[i] = `${match[1]}=${pending.get(match[1])}`;
      pending.delete(match[1]);
    }
  }
  if (pending.size) {
    if (lines.length && lines[lines.length - 1].trim() !== "") lines.push("");
    lines.push("# 知乎 OAuth（赛事项目发布后从「编辑项目 → 查看分配的 APP_ID 和 KEY」获取）");
    for (const [key, value] of pending) lines.push(`${key}=${value}`);
  }
  fs.writeFileSync(envFile, `${lines.join("\n").replace(/\n+$/, "")}\n`, "utf8");
}

function mask(value) {
  if (!value) return "(空)";
  if (value.length <= 8) return `${value.slice(0, 2)}***`;
  return `${value.slice(0, 4)}***${value.slice(-4)}`;
}

function run(label, command, args, cwd = root) {
  console.log(`\n▶ ${label}\n  ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { stdio: "inherit", cwd, shell: process.platform === "win32" });
  if (result.status !== 0) {
    console.error(`✗ ${label} 失败（exit ${result.status}）`);
    process.exit(result.status ?? 1);
  }
}

// ---------------------------------------------------------------- main
const { flags, values } = parseArgs(process.argv.slice(2));
const current = readEnvFile();

if (flags.has("show")) {
  const redirect = current.get("ZHIHU_OAUTH_REDIRECT_URI") || "(未设置 → 服务端回落到 127.0.0.1:8787)";
  console.log(".env 现状：");
  console.log(`  ZHIHU_OAUTH_APP_ID       ${mask(current.get("ZHIHU_OAUTH_APP_ID"))}`);
  console.log(`  ZHIHU_OAUTH_APP_KEY      ${mask(current.get("ZHIHU_OAUTH_APP_KEY"))}`);
  console.log(`  ZHIHU_OAUTH_REDIRECT_URI ${redirect}`);
  console.log(`  期望回调                 ${PROD_CALLBACK}`);
  process.exit(0);
}

const appId = (values["app-id"] ?? process.env.ZHIHU_OAUTH_APP_ID ?? "").trim();
const appKey = (values["app-key"] ?? process.env.ZHIHU_OAUTH_APP_KEY ?? "").trim();
const redirect = (values.redirect ?? PROD_CALLBACK).trim();

if (!appId || !appKey) {
  console.error(
    [
      "缺少凭证。用法：",
      "  node scripts/oauth-setup.mjs --app-id <APP_ID> --app-key <APP_KEY> [--deploy]",
      "",
      "凭证获取路径（项目发布之后才有）：",
      "  1. 先把项目【发布】出去（提交表单点发布）",
      "  2. 回到项目 → 【编辑项目】",
      "  3. 点右上角【查看分配的三方应用的 APP_ID 和 KEY】→ 复制全部"
    ].join("\n")
  );
  process.exit(1);
}

if (!/^\d{2,10}$/.test(appId)) {
  console.warn(`⚠ APP_ID 不是纯数字（${mask(appId)}）：确认没把 APP_KEY 填进 app-id`);
}
if (!/^[0-9a-zA-Z]{16,}$/.test(appKey)) {
  console.warn(`⚠ APP_KEY 形态可疑（${mask(appKey)}）：应为长串字母数字，注意别截断`);
}
if (!redirect.startsWith("https://")) {
  console.warn("⚠ 生产回调必须是 https（知乎不会把授权码送到 http 地址）");
}

const updates = {
  ZHIHU_OAUTH_APP_ID: appId,
  ZHIHU_OAUTH_APP_KEY: appKey,
  ZHIHU_OAUTH_REDIRECT_URI: redirect
};
upsertEnv(updates);
console.log("✓ 已写入 .env");
console.log(`  ZHIHU_OAUTH_APP_ID       ${appId}`);
console.log(`  ZHIHU_OAUTH_APP_KEY      ${mask(appKey)}`);
console.log(`  ZHIHU_OAUTH_REDIRECT_URI ${redirect}`);

if (redirect !== PROD_CALLBACK) {
  console.log(
    `\n⚠ 回调地址与线上域名不一致。提交表单里的「知乎登录回调地址」必须填这个值：\n  ${redirect}\n` +
      `  官方期望：${PROD_CALLBACK}`
  );
} else {
  console.log(`\n✓ 回调地址与线上域名一致（提交表单里填同一串）`);
}

if (!flags.has("deploy")) {
  console.log(
    [
      "",
      "下一步（补齐部署，三选一）：",
      "  a) 一条命令：node scripts/oauth-setup.mjs --app-id ... --app-key ... --deploy",
      "  b) 手动三步：",
      "     npm run build",
      `     CLOUDBASE_ENV_ID=${ENV_ID} node scripts/prepare-function.mjs`,
      `     cd build/function && tcb fn deploy api -e ${ENV_ID} --dir . --force --install-dependency true --path /`,
      "  c) 只改环境变量不重部署（CloudBase 控制台 → 云函数 api → 函数配置 → 环境变量）：",
      `     ZHIHU_OAUTH_APP_ID=${appId}`,
      "     ZHIHU_OAUTH_APP_KEY=***",
      `     ZHIHU_OAUTH_REDIRECT_URI=${redirect}`,
      "",
      "部署完验证：node scripts/check-oauth.mjs"
    ].join("\n")
  );
  process.exit(0);
}

run("1/3 构建前端", "npm", ["run", "build"]);
run("2/3 打包云函数", process.execPath, [path.join(root, "scripts/prepare-function.mjs")], root);

const tcbEntry = [
  path.join(path.dirname(process.execPath), "node_modules/@cloudbase/cli/dist/standalone/cli.js"),
  "D:/cli-home/npm-global/node_modules/@cloudbase/cli/dist/standalone/cli.js"
].find((candidate) => fs.existsSync(candidate));

if (!tcbEntry) {
  console.error("找不到 @cloudbase/cli：npm i -g @cloudbase/cli，或到控制台手动上传 build/function");
  process.exit(1);
}

run(
  "3/3 部署云函数",
  process.execPath,
  [tcbEntry, "fn", "deploy", "api", "-e", ENV_ID, "--dir", ".", "--force", "--install-dependency", "true"],
  // 必须在 build/function 里部署：CLI 只从当前目录读 cloudbaserc.json，
  // 在仓库根目录跑 --dir build/function 会退回 smart inference，envVariables 不会下发。
  path.join(root, "build/function")
);

console.log("\n✓ 部署完成，下一步：node scripts/check-oauth.mjs");
