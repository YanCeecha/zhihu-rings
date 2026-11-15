/**
 * 把仓库推到 GitHub（默认先建私有仓做备份，提报前再转公开）。
 *
 * 用法：
 *   node scripts/publish-repo.mjs --repo zhihu-rings --backup        # 建私有仓并推送（备份）
 *   node scripts/publish-repo.mjs --repo zhihu-rings --public        # 建公开仓并推送（提报用）
 *   node scripts/publish-repo.mjs --repo zhihu-rings --flip-public   # 已有私有仓 → 转公开
 *
 * 前置：gh 已登录（gh auth status 显示有 repo 权限）。
 */
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const repo = args[args.indexOf("--repo") + 1] || "zhihu-rings";
const backup = args.includes("--backup");
const makePublic = args.includes("--public");
const flipPublic = args.includes("--flip-public");

function run(command, commandArgs, { allowFail = false } = {}) {
  console.log(`\n$ ${command} ${commandArgs.join(" ")}`);
  const result = spawnSync(command, commandArgs, { stdio: "inherit" });
  if (result.status !== 0 && !allowFail) {
    console.error(`命令失败，退出码 ${result.status}`);
    process.exit(result.status ?? 1);
  }
  return result.status ?? 0;
}

const auth = spawnSync("gh", ["auth", "status"], { encoding: "utf8" });
if (auth.status !== 0) {
  console.error("gh 未登录，先执行：gh auth login");
  process.exit(1);
}

const account = (auth.stdout.match(/account (\S+)/) ?? auth.stderr.match(/account (\S+)/) ?? [])[1];
console.log(`GitHub 账号：${account ?? "未知"}`);

if (flipPublic) {
  run("gh", ["repo", "edit", `${account}/${repo}`, "--visibility", "public", "--accept-visibility-change-consequences"]);
  console.log(`\n✅ 已转为公开：https://github.com/${account}/${repo}`);
  process.exit(0);
}

const visibility = makePublic ? "--public" : "--private";
run("gh", [
  "repo",
  "create",
  `${account}/${repo}`,
  visibility,
  "--description",
  "知乎年轮 · 一个问题，十年答案 —— 知乎黑客松 S3 湾区共创季参赛作品（AI × 知识与探索）"
]);

run("git", ["branch", "-M", "main"]);
run("git", ["remote", "add", "origin", `https://github.com/${account}/${repo}.git`], { allowFail: true });
run("git", ["remote", "set-url", "origin", `https://github.com/${account}/${repo}.git`], { allowFail: true });
run("git", ["push", "-u", "origin", "main"]);

console.log(`\n✅ 已推送：https://github.com/${account}/${repo} （${makePublic ? "公开" : "私有"}）`);
if (!makePublic) {
  console.log("提报前执行：node scripts/publish-repo.mjs --repo " + repo + " --flip-public");
}
