/**
 * 调用 CloudBase CLI 的小包装：解决 Windows 下 PowerShell 传 JSON 参数会吃掉双引号的问题。
 *
 * 用法：
 *   node scripts/tcb-run.mjs routes add -e <envId> --data-file build/route.json
 *   node scripts/tcb-run.mjs fn list -e <envId>
 *
 * 说明：--data-file 会被读成字符串，替换成 `-d <json>` 传给 CLI；直接写参数数组绕过 shell 转义。
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const candidates = [
  path.join(path.dirname(process.execPath), "node_modules/@cloudbase/cli/dist/standalone/cli.js"),
  "D:/cli-home/npm-global/node_modules/@cloudbase/cli/dist/standalone/cli.js"
];
const cli = candidates.find((candidate) => fs.existsSync(candidate));
if (!cli) {
  console.error("找不到 @cloudbase/cli，请先 npm i -g @cloudbase/cli");
  process.exit(1);
}

const input = process.argv.slice(2);
const args = [];
for (let index = 0; index < input.length; index += 1) {
  const arg = input[index];
  if (arg === "--data-file") {
    const file = input[index + 1];
    args.push("-d", fs.readFileSync(file, "utf8").trim());
    index += 1;
    continue;
  }
  args.push(arg);
}

const result = spawnSync(process.execPath, [cli, ...args], { stdio: "inherit" });
process.exit(result.status ?? 1);
