import test from "node:test";
import assert from "node:assert/strict";

import { bucketByYear, entropyConsensus, gramsFor, mergeAiYears, relevanceOf, ruleSynthesis, stanceOf } from "../src/pipeline/rings.js";
import { extractJson } from "../src/pipeline/llm.js";

const item = (overrides) => ({
  id: "id",
  title: "",
  excerpt: "",
  url: "https://www.zhihu.com/question/1/answer/2",
  author: "",
  votes: 0,
  comments: 0,
  authority: 2,
  ranking: 0,
  time: Date.UTC(2020, 5, 1),
  type: "Answer",
  source: "zhihu",
  ...overrides
});

test("extractJson 能从各种脏格式里取出 JSON", () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
  assert.deepEqual(extractJson('```json\n{"a":2}\n```'), { a: 2 });
  assert.deepEqual(extractJson('好的，结果如下：\n```\n{"a":3}\n```\n以上。'), { a: 3 });
  assert.deepEqual(extractJson('{"a":"“引号”"}'), { a: "“引号”" });
  assert.deepEqual(extractJson('{"a":1,}'), { a: 1 });
  assert.equal(extractJson("完全不是 JSON"), null);
  assert.equal(extractJson(""), null);
});

test("entropyConsensus：阵营越集中，共识度越高", () => {
  const concentrated = entropyConsensus({ support: 1, oppose: 0, conditional: 0, neutral: 0 });
  const split = entropyConsensus({ support: 0.5, oppose: 0.5, conditional: 0, neutral: 0 });
  const scattered = entropyConsensus({ support: 0.25, oppose: 0.25, conditional: 0.25, neutral: 0.25 });
  assert.ok(concentrated > 90, `集中应接近满分，实际 ${concentrated}`);
  assert.ok(split < concentrated, "两分应低于集中");
  assert.ok(scattered < split, "四分应低于两分");
  assert.ok(scattered >= 0 && concentrated <= 100, "始终在 0-100 内");
});

test("gramsFor：英文按词、中文按 3 字滑窗", () => {
  const grams = gramsFor("AI 会取代程序员吗");
  assert.ok(grams.includes("ai"), "应包含英文词 ai");
  assert.ok(grams.includes("程序员"), "应包含 3 字窗口「程序员」");
  assert.ok(!grams.includes("程"), "不应产生单字");
});

test("relevanceOf：贴题内容得分更高", () => {
  const grams = gramsFor("在大湾区买房");
  const relevant = relevanceOf(item({ title: "在大湾区买房前要算清的三笔账", excerpt: "大湾区的房子" }), grams);
  const noise = relevanceOf(item({ title: "海南湾区养老热", excerpt: "海边养老" }), grams);
  assert.ok(relevant >= noise, "贴题条目不应低于噪声条目");
  assert.ok(relevant > 0);
});

test("bucketByYear：按年份分桶、贴题优先、年份升序", () => {
  const items = [
    item({ id: "a", title: "考研值得吗：一个过来人的账本", votes: 100, time: Date.UTC(2020, 3, 1) }),
    item({ id: "b", title: "随便写写", votes: 9000, time: Date.UTC(2020, 4, 1) }),
    item({ id: "c", title: "考研之后我后悔了", votes: 10, time: Date.UTC(2021, 1, 1) })
  ];
  const buckets = bucketByYear(items, "考研值得吗");
  assert.equal(buckets.length, 2);
  assert.deepEqual(buckets.map((bucket) => bucket.year), [2020, 2021]);
  assert.equal(buckets[0].items[0].id, "a", "贴题条目应排在更高赞的噪声条目前面");
});

test("bucketByYear：超过 16 年时只保留最近的年份（且不早于知乎上线年份）", () => {
  const items = Array.from({ length: 20 }, (_, index) => item({ id: `x${index}`, time: Date.UTC(2011 + index, 0, 1) }));
  const buckets = bucketByYear(items, "");
  assert.equal(buckets.length, 16);
  assert.equal(buckets[buckets.length - 1].year, 2030);

  // 2011 年之前的内容不属于知乎社区，直接丢弃
  const ancient = bucketByYear([item({ id: "old", time: Date.UTC(2008, 0, 1) })], "");
  assert.equal(ancient.length, 0);
});

test("stanceOf：关键词判定阵营", () => {
  assert.equal(stanceOf("AI 不会取代程序员，这是伪命题"), "oppose");
  assert.equal(stanceOf("考研值得，建议冲一把"), "support");
  assert.equal(stanceOf("取决于你的目标行业"), "conditional");
  assert.equal(stanceOf("今天天气不错"), "neutral");
});

test("ruleSynthesis：每年都有主张，阵营份额合计为 1", () => {
  const buckets = [
    {
      year: 2020,
      items: [
        item({ id: "1", title: "考研值得，建议冲", excerpt: "值得", votes: 300 }),
        item({ id: "2", title: "不建议考研", excerpt: "别考", votes: 100 }),
        item({ id: "3", title: "取决于你的目标", excerpt: "看情况", votes: 50 })
      ]
    },
    {
      year: 2021,
      items: [item({ id: "4", title: "考研性价比下降了", excerpt: "下降", votes: 500 })]
    }
  ];
  const result = ruleSynthesis(buckets);
  assert.equal(result.years.length, 2);
  for (const year of result.years) {
    assert.ok(year.headline.length > 0);
    assert.ok(year.consensus >= 0 && year.consensus <= 100);
    const total = year.stances.reduce((sum, stance) => sum + stance.share, 0);
    assert.ok(Math.abs(total - 1) < 0.01, `份额合计应为 1，实际 ${total}`);
    assert.ok(year.stances.every((stance) => stance.evidence.length > 0), "每个阵营都应有证据");
  }
  assert.ok(result.summary.includes("2020"));
});

test("mergeAiYears：合并同一年重复的立场 key 并保留合法证据", () => {
  const item1 = item({ id: "e1", title: "观点一", votes: 100, time: Date.UTC(2024, 5, 1) });
  const item2 = item({ id: "e2", title: "观点二", votes: 80, time: Date.UTC(2024, 6, 1) });
  const buckets = [{ year: 2024, items: [item1, item2] }];
  const years = mergeAiYears({
    buckets,
    allItems: [item1, item2],
    aiYears: [
      {
        year: 2024,
        headline: "观点分化",
        dominant: "中立声音较多",
        stances: [
          { key: "neutral", label: "中立A", share: 0.3, claim: "主张A", evidence: ["e1"] },
          { key: "neutral", label: "中立B", share: 0.3, claim: "主张B", evidence: ["e2", "hallucinated"] },
          { key: "support", label: "支持", share: 0.4, claim: "支持方", evidence: ["e1"] }
        ]
      }
    ]
  });
  assert.equal(years.length, 1);
  assert.equal(years[0].stances.length, 2, "同 key 的立场应合并，避免重复 key");
  const neutral = years[0].stances.find((s) => s.key === "neutral");
  assert.ok(Math.abs(neutral.share - 0.6) < 0.01);
  assert.deepEqual(
    neutral.evidence.map((e) => e.id),
    ["e1", "e2"]
  );
});
