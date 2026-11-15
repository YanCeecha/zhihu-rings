// 一条命令同时拉起 API 与 Vite（开发用），生产环境用 npm run build && npm start
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

const children = [
  spawn(npm, ["run", "dev", "--workspace", "server"], { cwd: root, stdio: "inherit", shell: true }),
  spawn(npm, ["run", "dev", "--workspace", "web"], { cwd: root, stdio: "inherit", shell: true })
];

const shutdown = (code = 0) => {
  for (const child of children) child.kill();
  process.exit(code);
};

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
for (const child of children) {
  child.on("exit", (code) => {
    if (code && code !== 0) shutdown(code);
  });
}
