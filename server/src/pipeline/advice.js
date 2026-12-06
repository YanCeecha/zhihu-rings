/**
 * 决策层：把「十年的共识迁移」翻译成「这件事今天还怎么用」。
 *
 * 为什么单独一层：年轮回答的是「变了什么」，但用户打开知乎是为了做一个决定。
 * 只展示迁移属于「认知消费」，评委也容易把它归为「检索 + 总结 + 画图」。
 * 这一层只做一件事：从同一份年轮数据里，算出三句话——
 *   1) 哪条论据已经不能直接拿来用（expired）
 *   2) 哪条主张穿过多轮讨论依然在场（stillTrue）
 *   3) 今天真正的分歧在哪（tension），以及今年该看哪一段（move）
 *
 * 设计约束与共识度保持一致：**能算出来的就不让模型编**。
 * 这里是确定性规则版（零额度、永不失败、可解释）；知乎直答只负责把它说得更像人话
 * （见 llm.js 的 synthesizeAdvice），失败就退回规则版，并在页面上如实标注来源。
 */

const pct = (share) => Math.round(Math.max(0, Math.min(1, Number(share) || 0)) * 100);

function cut(text, max) {
  const value = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[。；;，,]+$/, "");
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

/** 阵营按份额从大到小：年轮的弧长就是这个顺序 */
function byShare(year) {
  return [...(year?.stances ?? [])].sort((a, b) => (b?.share ?? 0) - (a?.share ?? 0));
}

function shareMap(year) {
  return new Map(byShare(year).map((stance) => [stance.key, stance.share ?? 0]));
}

/** 同一句话只留一条：去掉引号与空白后比较，避免「headline = 当年主流 claim」时出现重复 */
function dedupe(items) {
  const seen = new Set();
  return items.filter((item) => {
    const key = String(item.text ?? "")
      .replace(/[「」『』"“”]/g, "")
      .replace(/\s+/g, "");
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * 确定性决策卡：输入年轮 + 转折点，输出四段可读判断。
 * 所有文字都能回指到具体的年份/阵营，避免出现「看起来很对但无从核对」的结论。
 */
export function ruleAdvice({ topic = "", years = [], turningPoints = [] }) {
  const list = [...(years ?? [])]
    .filter((year) => year && Number.isFinite(year.year))
    .sort((a, b) => a.year - b.year);
  if (!list.length) return null;

  const first = list[0];
  const last = list[list.length - 1];
  const earliest = byShare(first);
  const latest = byShare(last);
  const firstShares = shareMap(first);
  const lastShares = shareMap(last);

  // 1) 已经不成立的：早期的主流答案（仅在主流立场切换或份额明显回落时纳入）+ 份额塌掉的阵营
  const expired = [];
  const firstTop = earliest[0];
  const lastTop = latest[0];
  const firstTopDeclined =
    firstTop &&
    ((lastTop && lastTop.key !== firstTop.key) ||
      (firstShares.get(firstTop.key) ?? 0) - (lastShares.get(firstTop.key) ?? 0) >= 0.15);
  if (list.length >= 3 && first.headline && firstTopDeclined) {
    expired.push({
      text: `「${cut(first.headline, 24)}」`,
      note: `${first.year} 年的主流答案`,
      year: first.year
    });
  }
  for (const stance of earliest) {
    if (expired.length >= 2) break;
    const before = firstShares.get(stance.key) ?? 0;
    const after = lastShares.get(stance.key) ?? 0;
    if (before >= 0.35 && after <= 0.2) {
      expired.push({
        text: cut(stance.claim || `${stance.label}的论据`, 26),
        note: `${first.year} 占 ${pct(before)}% → ${last.year} 只剩 ${pct(after)}%`,
        year: first.year
      });
    }
  }

  // 2) 依然成立的：首尾都在场（份额 ≥20%）的阵营，这才是「穿越十年」
  const stillTrue = latest
    .filter((stance) => (lastShares.get(stance.key) ?? 0) >= 0.2 && (firstShares.get(stance.key) ?? 0) >= 0.2)
    .slice(0, 2)
    .map((stance) => ({
      text: cut(stance.claim || stance.label, 26),
      note: `${stance.label} · ${first.year} ${pct(firstShares.get(stance.key))}% → ${last.year} ${pct(stance.share)}%`
    }));

  if (!stillTrue.length) {
    // 没有跨年延续的阵营：退一步，给出最新一年仍然占主导的主张
    for (const stance of latest) {
      if (stillTrue.length >= 2 || (stance.share ?? 0) < 0.28) break;
      stillTrue.push({
        text: cut(stance.claim || stance.label, 26),
        note: `${stance.label} · ${last.year} 年 ${pct(stance.share)}%`
      });
    }
  }

  // 3) 今天真正的分歧：最新一年两条主线并存 → 分歧未解；否则说明已经收敛
  const [topA, topB] = latest;
  let tension;
  if (topA && topB && topB.key !== topA.key && (topB.share ?? 0) >= 0.2) {
    tension = `「${topA.label}」${pct(topA.share)}% 与「${topB.label}」${pct(topB.share)}% 同时成立——这件事到今天还没有统一答案。`;
  } else if (last.consensus >= 70) {
    tension = `讨论已经收敛：${last.year} 年的共识度 ${last.consensus}，主流答案基本一致。`;
  } else {
    tension = `${last.year} 年的共识度只有 ${last.consensus}，几种说法仍在并行，没有哪一条能代表所有人。`;
  }

  // 4) 一句行动提示：不替用户下结论，只告诉他该看哪一段、别用哪一段
  const turning = [...(turningPoints ?? [])].sort((a, b) => (b?.year ?? 0) - (a?.year ?? 0))[0];
  let move;
  if (turning?.note) {
    move = `先看 ${turning.year} 年那次转向：${cut(turning.note, 34)}；再决定要不要沿用更早的经验。`;
  } else if (last.consensus < 40) {
    move = `共识度只有 ${last.consensus}：把这个话题的高赞回答当作「一种立场」来读，而不是「一个结论」。`;
  } else {
    move = `共识度 ${last.consensus}，主流相对稳定：优先读 ${last.year} 年之后的内容，更早的经验只当背景。`;
  }

  return {
    question: `如果你今年正在纠结「${cut(topic, 18)}」`,
    // 首年的 headline 与当年主流的 claim 常常是同一句话：去重，别让卡片里出现两条一样的判断
    expired: dedupe(expired).slice(0, 2),
    stillTrue: stillTrue.slice(0, 2),
    tension,
    move,
    generatedBy: "rule",
    basis: {
      fromYear: first.year,
      toYear: last.year,
      years: list.length,
      consensus: last.consensus,
      turningPoints: (turningPoints ?? []).map((point) => point.year)
    }
  };
}

/** 直答返回的决策卡与规则版结构对齐；脏字段一律丢掉，缺关键内容就当作失败 */
export function normalizeAdvice({ topic = "", json, fallback = null }) {
  if (!json || typeof json !== "object") return fallback;

  const pick = (value, max, noteMax) =>
    (Array.isArray(value) ? value : [])
      .map((item) => ({
        text: cut(item?.text, max),
        note: cut(item?.note, noteMax)
      }))
      .filter((item) => item.text)
      .slice(0, 2);

  const expired = pick(json.expired, 34, 26);
  const stillTrue = pick(json.still_true ?? json.stillTrue, 34, 26);
  const tension = cut(json.tension, 80);
  const move = cut(json.move, 90);

  // 一条判断都没有，说明模型没读懂材料：交给规则版，别把空卡片摆给用户
  if (!expired.length && !stillTrue.length && !tension) return fallback;

  return {
    question: `如果你今年正在纠结「${cut(topic, 18)}」`,
    expired,
    stillTrue,
    tension,
    move,
    generatedBy: "zhida",
    basis: fallback?.basis ?? null
  };
}
