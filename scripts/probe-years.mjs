// 探针 2：验证「按年 publish_time 过滤」能否稳定拿到历史内容，以及知乎站内占比
import { createHttpClient } from "../server/src/zhihu/http.js";

const topic = process.argv[2] || "AI 会取代程序员吗";
const client = createHttpClient();
const yearOf = (t) => (t ? new Date(t + 8 * 3600e3).getUTCFullYear() : null);

for (const year of [2014, 2016, 2018, 2020, 2022, 2024, 2026]) {
  const start = Math.floor(Date.UTC(year, 0, 1) / 1000);
  const end = Math.floor(Date.UTC(year + 1, 0, 1) / 1000);
  try {
    const items = await client.globalSearch(topic, {
      count: 20,
      filter: `publish_time>=${start} AND publish_time<${end}`
    });
    const zhihu = items.filter((i) => i.url.includes("zhihu.com")).length;
    const years = [...new Set(items.map((i) => yearOf(i.time)))].join(",");
    console.log(`${year}: total=${items.length} zhihu=${zhihu} years=[${years}]`);
    console.log("   " + items.slice(0, 3).map((i) => `${i.title.slice(0, 34)} (${i.votes}赞)`).join(" | "));
  } catch (error) {
    console.log(`${year}: ERROR ${error.message}`);
  }
}
