import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { config } from "./config.js";

const memory = new Map();
const inflight = new Map();

function keyOf(namespace, payload) {
  const hash = crypto
    .createHash("sha1")
    .update(JSON.stringify(payload))
    .digest("hex")
    .slice(0, 24);
  return `${namespace}-${hash}`;
}

async function ensureDir() {
  await fs.mkdir(config.cacheDir, { recursive: true });
}

/**
 * 带 TTL 的两级缓存：进程内存 + 本地文件。文件缓存让 Demo 在接口额度耗尽时依然稳定。
 */
export async function cached(namespace, payload, producer, { ttlMs = config.cacheTtlMs } = {}) {
  const key = keyOf(namespace, payload);
  const now = Date.now();

  const hit = memory.get(key);
  if (hit && hit.expiresAt > now) return { value: hit.value, cache: "memory" };

  const file = path.join(config.cacheDir, `${key}.json`);
  try {
    const raw = JSON.parse(await fs.readFile(file, "utf8"));
    if (raw.expiresAt > now) {
      memory.set(key, raw);
      return { value: raw.value, cache: "disk" };
    }
  } catch {
    /* 无缓存，继续生成 */
  }

  const value = await (async () => {
    // 同一个 key 正在生成时，后来的请求直接复用同一个 Promise，避免重复消耗接口额度
    if (inflight.has(key)) return inflight.get(key);
    const promise = Promise.resolve()
      .then(producer)
      .finally(() => inflight.delete(key));
    inflight.set(key, promise);
    return promise;
  })();

  const record = { key, expiresAt: now + ttlMs, createdAt: now, value };
  memory.set(key, record);
  try {
    await ensureDir();
    await fs.writeFile(file, JSON.stringify(record), "utf8");
  } catch {
    /* 缓存写入失败不影响主流程 */
  }
  return { value, cache: "miss" };
}

export function clearMemoryCache() {
  memory.clear();
}
