/**
 * 生成 CloudBase 部署用的最小源码目录 build/cloudrun。
 * 只保留运行与构建需要的文件，避免把 node_modules、.cache、本地抓取产物传上去。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = path.join(root, "build/cloudrun");

const FILES = ["package.json", "package-lock.json", "Dockerfile", ".dockerignore", "README.md", "LICENSE"];
const DIRS = ["server", "web"];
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

fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });

for (const file of FILES) {
  const source = path.join(root, file);
  if (fs.existsSync(source)) fs.copyFileSync(source, path.join(target, file));
}
for (const dir of DIRS) {
  const source = path.join(root, dir);
  if (fs.existsSync(source)) copyDir(source, path.join(target, dir));
}

const count = fs
  .readdirSync(target, { recursive: true })
  .filter((entry) => fs.statSync(path.join(target, entry)).isFile()).length;
console.log(`[prepare] 已生成 ${path.relative(root, target)}，共 ${count} 个文件`);
