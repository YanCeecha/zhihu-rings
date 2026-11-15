// 探针：验证真实接口返回结构与年份分布（不打印任何密钥）
import { createHttpClient } from "../server/src/zhihu/http.js";

const topic = process.argv[2] || "AI 会取代程序员吗";
const client = createHttpClient();

const yearOf = (t) => (t ? new Date(t + 8 * 3600e3).getUTCFullYear() : null);
const hist = (items) => {
  const map = new Map();
  for (const item of items) {
    const year = yearOf(item.time);
    if (!year) continue;
    map.set(year, (map.get(year) || 0) + 1);
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([y, c]) => `${y}:${c}`).join(" ");
};

console.log("== hot_list ==");
const hot = await client.hotList(5);
console.log(hot.map((h) => `- ${h.title} ${h.url}`).join("\n"));

console.log("\n== zhihu_search ==", topic);
const zhihu = await client.zhihuSearch(topic, 10);
console.log("count:", zhihu.length, "years:", hist(zhihu));
console.log(JSON.stringify(zhihu.slice(0, 2), null, 2).slice(0, 900));

console.log("\n== global_search ==", topic);
const global = await client.globalSearch(topic, { count: 20 });
console.log("count:", global.length, "years:", hist(global));
console.log(JSON.stringify(global.slice(0, 2), null, 2).slice(0, 900));

console.log("\n== global_search with publish_time filter (2018) ==");
const start = Math.floor(Date.UTC(2018, 0, 1) / 1000);
const end = Math.floor(Date.UTC(2019, 0, 1) / 1000);
const filtered = await client.globalSearch(topic, {
  count: 10,
  filter: `publish_time>=${start} AND publish_time<${end}`
});
console.log("count:", filtered.length, "years:", hist(filtered));
console.log(filtered.slice(0, 3).map((i) => `- [${yearOf(i.time)}] ${i.title}`).join("\n"));
