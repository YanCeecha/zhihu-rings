// 探针：复现「远程办公」话题的直答异常，定位是输入规模还是内容触发
import fs from "node:fs";
import path from "node:path";
import { createHttpClient } from "../server/src/zhihu/http.js";
import { synthesizeRings } from "../server/src/pipeline/llm.js";

const cacheDir = path.resolve(".cache");
const files = fs.readdirSync(cacheDir).filter((file) => file.startsWith("rings-") && file.endsWith(".json"));
const results = files
  .map((file) => JSON.parse(fs.readFileSync(path.join(cacheDir, file), "utf8")).value)
  .filter((value) => value?.topic?.includes("远程办公"));

if (!results.length) {
  console.log("找不到「远程办公」的缓存，先跑一次该话题");
  process.exit(0);
}

const result = results[0];
const buckets = result.years.map((year) => ({
  year: year.year,
  items: result.evidence.filter((item) => new Date(item.time + 8 * 3600e3).getUTCFullYear() === year.year)
}));

console.log("years:", buckets.length, "items per year:", buckets.map((bucket) => bucket.items.length).join(","));

const client = createHttpClient();

for (const [label, subset] of [
  ["全量 13 年", buckets],
  ["前 5 年", buckets.slice(0, 5)],
  ["后 5 年", buckets.slice(-5)]
]) {
  const started = Date.now();
  try {
    const json = await synthesizeRings({ client, topic: result.topic, buckets: subset });
    console.log(
      `${label}: ok years=${json?.years?.length} ${((Date.now() - started) / 1000).toFixed(1)}s summary="${(
        json?.summary ?? ""
      ).slice(0, 40)}"`
    );
  } catch (error) {
    console.log(`${label}: FAIL ${error.message}`);
  }
}
