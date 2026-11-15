/**
 * 预生成缓存：演示/评审前跑一遍，让热门话题秒开，也顺便验证接口链路是否正常。
 * 用法：node scripts/prewarm.mjs [http://127.0.0.1:8787]
 */
const base = process.argv[2] || "http://127.0.0.1:8787";

const TOPICS = ["AI 会取代程序员吗", "考研值得吗", "在大湾区买房"];

async function warm(topic) {
  const started = Date.now();
  const response = await fetch(`${base}/api/rings?topic=${encodeURIComponent(topic)}`);
  const json = await response.json();
  if (!response.ok) throw new Error(json.message ?? "生成失败");
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `✓ ${topic} · ${json.years.length} 圈 · ${json.meta.stats.items} 条内容 · ${json.meta.source} · ${seconds}s · cache=${json.cache}`
  );
}

for (const topic of TOPICS) {
  try {
    await warm(topic);
  } catch (error) {
    console.error(`✗ ${topic}: ${error.message}`);
  }
}
