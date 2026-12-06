import test from "node:test";
import assert from "node:assert/strict";

import { renderPoster } from "../src/pipeline/poster.js";

test("renderPoster：输出合法 SVG、转义 XML 特殊字符、含决策卡与防标尺重叠", () => {
  const years = Array.from({ length: 10 }, (_, idx) => ({
    year: 2017 + idx,
    headline: idx === 9 ? '测试<标题>&"引号"' : `第${idx}年`,
    consensus: 40 + idx,
    stances: [
      { key: "support", label: "看好", share: 0.6 },
      { key: "oppose", label: "看衰", share: 0.4 }
    ]
  }));

  const svg = renderPoster({
    result: {
      topic: 'AI & <测试>"话题"',
      fromYear: 2017,
      toYear: 2026,
      years,
      advice: {
        move: "先看 2024 年那次转向，再决定要不要沿用更早经验。",
        generatedBy: "zhida"
      }
    },
    year: 2026
  });

  assert.ok(svg.startsWith("<svg "));
  assert.ok(svg.endsWith("</svg>"));
  assert.ok(svg.includes("AI &amp; &lt;测试&gt;&quot;话题&quot;"));
  assert.ok(svg.includes("知乎直答生成"));
  assert.ok(svg.includes("先看 2024 年那次转向"));
  assert.ok(svg.includes(">2026</text>"));
  assert.ok(!svg.includes(">2025</text>"), "紧邻选中年份 2026 的 2025 标尺应跳过，避免文字贴连");
});
