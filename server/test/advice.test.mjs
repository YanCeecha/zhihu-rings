import test from "node:test";
import assert from "node:assert/strict";

import { normalizeAdvice, ruleAdvice } from "../src/pipeline/advice.js";
import { buildRings } from "../src/pipeline/rings.js";
import { createMockClient } from "../src/zhihu/mock.js";

const year = (value, headline, stances, consensus = 50) => ({
  year: value,
  headline,
  dominant: "",
  consensus,
  shift: "",
  stances: stances.map(([key, share, claim]) => ({ key, label: `${key}方`, share, claim, evidence: [] })),
  count: 10,
  avgVotes: 100
});

test("ruleAdvice：指认退场的阵营与延续下来的主张", () => {
  const advice = ruleAdvice({
    topic: "考研值得吗",
    years: [
      year(2017, "考研是改变命运的长期投资", [
        ["support", 0.7, "学历就是入场券"],
        ["oppose", 0.3, "读研是拖延"]
      ], 70),
      year(2021, "按院校层次算性价比", [
        ["support", 0.45, "名校仍然值"],
        ["conditional", 0.55, "看院校和行业"]
      ], 45),
      year(2026, "就业差，性价比再被审视", [
        ["conditional", 0.4, "看专业与城市"],
        ["oppose", 0.4, "劝退盲目跟风"],
        ["neutral", 0.2, "旁观"]
      ], 24)
    ],
    turningPoints: [{ year: 2024, note: "就业转差，讨论转向投入产出" }]
  });

  assert.ok(advice);
  assert.equal(advice.generatedBy, "rule");
  assert.ok(advice.question.includes("考研值得吗"));
  assert.ok(advice.expired.some((item) => item.text.includes("改变命运")), "首年主流答案应被标为已过期");
  assert.ok(advice.expired.some((item) => item.note.includes("2017") && item.note.includes("2026")));
  assert.ok(advice.stillTrue.length >= 1);
  assert.ok(advice.stillTrue[0].note.includes("→"), "延续下来的主张要标出首尾份额");
  assert.ok(advice.tension.includes("同时成立"), "两条主线并存时应点明分歧");
  assert.ok(advice.move.includes("2024"), "行动提示应指向最近的转折年");
  assert.equal(advice.basis.consensus, 24);
});

test("ruleAdvice：样本过少时不给硬结论，但仍给出可读提示", () => {
  const advice = ruleAdvice({ topic: "写作值得吗", years: [year(2024, "先写起来", [["support", 0.6, "值得"]])] });
  assert.ok(advice);
  assert.deepEqual(advice.expired, []);
  assert.ok(advice.move.length > 0);
  assert.equal(ruleAdvice({ topic: "", years: [] }), null);
});

test("normalizeAdvice：脏字段被清理，空结果回落到规则版", () => {
  const fallback = { question: "q", expired: [], stillTrue: [], tension: "t", move: "m", generatedBy: "rule" };

  assert.equal(normalizeAdvice({ topic: "x", json: { tension: "" }, fallback }), fallback, "没有判断就回落");
  assert.equal(normalizeAdvice({ topic: "x", json: null, fallback }), fallback);

  const normalized = normalizeAdvice({
    topic: "考研值得吗",
    json: {
      expired: [{ text: "学历就是入场券", note: "2017 主流" }, { text: "" }, { text: "第三条" }],
      still_true: [{ text: "看院校和行业", note: "条件派 40%" }],
      tension: "劝退与看条件并行",
      move: "先看 2024 年那次转向"
    }
  });
  assert.equal(normalized.generatedBy, "zhida");
  assert.equal(normalized.expired.length, 2, "最多两条，空文本丢弃");
  assert.equal(normalized.stillTrue.length, 1);
  assert.ok(normalized.question.includes("考研值得吗"));
});

test("buildRings（演示样本）：端到端产出决策卡", async () => {
  const result = await buildRings({ client: createMockClient(), topic: "考研值得吗", source: "mock" });
  assert.ok(result.years.length >= 2);
  assert.ok(result.advice, "年轮结果必须带决策卡");
  assert.equal(result.advice.generatedBy, "rule");
  assert.ok(result.advice.question.includes("考研值得吗"));
  assert.ok(result.advice.expired.length + result.advice.stillTrue.length > 0);
  assert.ok(result.advice.tension.length > 0);
  assert.ok(result.advice.move.length > 0);
  assert.equal(result.advice.basis.toYear, result.years[result.years.length - 1].year);
});

test("ruleAdvice：十年主流立场稳固时，不误把首年主流标题标为已过期", () => {
  const advice = ruleAdvice({
    topic: "坚持运动值得吗",
    years: [
      year(2017, "规律运动明显改善精力", [["support", 0.8, "值得坚持"]], 82),
      year(2021, "规律运动仍是健康基础", [["support", 0.78, "长期有益"]], 80),
      year(2026, "长期运动收益稳定", [["support", 0.75, "依然值得"]], 78)
    ]
  });
  assert.equal(advice.expired.length, 0, "主流未衰退时不应误判为已过期");
  assert.ok(advice.stillTrue.length >= 1);
});
