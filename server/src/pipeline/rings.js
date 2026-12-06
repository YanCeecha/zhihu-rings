import { synthesizeRings, synthesizeAdvice } from "./llm.js";
import { ruleAdvice } from "./advice.js";
import { config, log } from "../config.js";

const MIN_YEAR = 2011; // 知乎上线年份
const MAX_YEARS = 16;

const STANCE_META = {
  support: { label: "看好 / 支持", color: "#D9A24C" },
  oppose: { label: "看衰 / 反对", color: "#B95B42" },
  conditional: { label: "有条件成立", color: "#5C8A98" },
  neutral: { label: "旁观 / 中立", color: "#6B7280" }
};

const KEYWORDS = {
  oppose: ["不会", "不能", "不存在", "伪命题", "别", "错", "高估", "下降", "风险", "泡沫", "割", "取代不了", "反对", "不建议", "没用", "失败"],
  support: ["会", "可以", "值得", "涨", "机会", "必须", "建议", "看好", "应该", "真的", "已经"],
  conditional: ["取决于", "看情况", "因人而异", "如果", "前提", "分人", "看城市", "看行业", "有条件", "边界"]
};

export function stanceOf(text) {
  const content = String(text ?? "");
  let scores = { support: 0, oppose: 0, conditional: 0, neutral: 0 };
  for (const [key, words] of Object.entries(KEYWORDS)) {
    for (const word of words) {
      if (content.includes(word)) {
        // 词越长越具体：「取决于」比「会」更可信，权重按长度给（上限 2）
        scores[key] += Math.min(2, [...word].length);
      }
    }
  }
  const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  if (!best || best[1] === 0) return "neutral";
  // 只有明显信号才算阵营，否则归为中立
  if (best[1] < 2) return "neutral";
  return best[0];
}

const STANCE_ALIAS = { s: "support", o: "oppose", c: "conditional", n: "neutral" };

/** 优先使用条目自带的阵营标注（演示数据/上游标注），否则用关键词判定 */
function stanceOfEntry(entry) {
  const alias = STANCE_ALIAS[entry?.stance] ?? entry?.stance;
  if (alias && STANCE_META[alias]) return alias;
  return stanceOf(`${entry?.title ?? ""} ${entry?.excerpt ?? ""}`);
}

function yearOf(item) {
  if (!item.time) return null;
  const year = new Date(item.time + 8 * 3600 * 1000).getUTCFullYear();
  if (!Number.isFinite(year) || year < MIN_YEAR) return null;
  return year;
}

function dedupe(items) {
  const seen = new Set();
  const output = [];
  for (const entry of items) {
    const key = entry.url || `${entry.title}|${entry.author}`;
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(entry);
  }
  return output;
}

/**
 * 话题相关性打分的词表：英文按单词、中文按 3 字滑窗。
 * 搜索接口对宽泛话题（如「在大湾区买房」）会混进「海南湾区」这类噪声，
 * 用词表给每年内部排序，让那一年的「主流答案」更贴题（不做硬过滤，避免误杀）。
 */
export function gramsFor(topic) {
  const grams = new Set();
  const lower = String(topic).toLowerCase();
  for (const word of lower.match(/[a-z][a-z0-9+#.]{1,}/g) ?? []) {
    if (word.length >= 2) grams.add(word);
  }
  for (const run of lower.match(/[\u4e00-\u9fa5]+/g) ?? []) {
    if (run.length <= 3) {
      grams.add(run);
      continue;
    }
    for (let index = 0; index + 3 <= run.length; index += 1) grams.add(run.slice(index, index + 3));
  }
  return [...grams];
}

export function relevanceOf(entry, grams) {
  if (!grams.length) return 0;
  const text = `${entry.title} ${entry.excerpt}`.toLowerCase();
  let score = 0;
  for (const gram of grams) {
    if (text.includes(gram)) score += 1;
  }
  return score;
}

function firstSentence(text, max = 90) {
  const cleaned = String(text ?? "").trim();
  const match = cleaned.match(/^[^。！？!?]+[。！？!?]?/);
  return (match ? match[0] : cleaned).slice(0, max);
}

export function entropyConsensus(shares) {
  const values = Object.values(shares).filter((share) => share > 0.001);
  if (values.length <= 1) return 96;
  const entropy = -values.reduce((sum, share) => sum + share * Math.log(share), 0);
  const maxEntropy = Math.log(4);
  return Math.round(Math.max(6, Math.min(98, (1 - entropy / maxEntropy) * 100)));
}

export function bucketByYear(items, topic = "") {
  const grams = gramsFor(topic);
  const map = new Map();
  for (const entry of items) {
    const year = yearOf(entry);
    if (!year) continue;
    entry.relevance = relevanceOf(entry, grams);
    if (!map.has(year)) map.set(year, []);
    map.get(year).push(entry);
  }
  const buckets = [...map.entries()]
    .map(([year, list]) => ({
      year,
      // 先看是否贴题，再看热度：避免宽泛话题下「当年最被认可的答案」跑题
      items: list.sort((a, b) => b.relevance - a.relevance || b.votes - a.votes || (b.ranking ?? 0) - (a.ranking ?? 0))
    }))
    .sort((a, b) => a.year - b.year);

  if (buckets.length > MAX_YEARS) return buckets.slice(-MAX_YEARS);
  return buckets;
}

function ruleSynthesisForYear(bucket, previous) {
  const weights = new Map();
  let totalWeight = 0;
  for (const entry of bucket.items) {
    const stance = stanceOfEntry(entry);
    const weight = Math.sqrt(Math.max(entry.votes, 0)) + 1;
    weights.set(stance, (weights.get(stance) ?? 0) + weight);
    totalWeight += weight;
  }

  const shares = { support: 0, oppose: 0, conditional: 0, neutral: 0 };
  for (const [stance, weight] of weights) shares[stance] = weight / totalWeight;

  const stances = Object.entries(shares)
    .filter(([, share]) => share > 0.02)
    .sort((a, b) => b[1] - a[1])
    .map(([key, share]) => {
      const members = bucket.items
        .filter((entry) => stanceOfEntry(entry) === key)
        .slice(0, 3);
      return {
        key,
        label: STANCE_META[key].label,
        color: STANCE_META[key].color,
        share: Number(share.toFixed(3)),
        claim: members[0]?.title?.slice(0, 48) ?? "",
        evidence: members
      };
    });

  const consensus = entropyConsensus(shares);
  const top = bucket.items[0];
  const dominantStance = stances[0];

  let shift = "";
  if (previous) {
    const delta = consensus - previous.consensus;
    if (Math.abs(delta) >= 8) {
      shift = delta > 0 ? `共识度上升 ${delta} 点` : `共识度下降 ${Math.abs(delta)} 点`;
    }
    const prevTop = previous.stances?.[0];
    if (prevTop && dominantStance && prevTop.key !== dominantStance.key) {
      shift = shift
        ? `${shift}，主流从「${prevTop.label}」转向「${dominantStance.label}」`
        : `主流从「${prevTop.label}」转向「${dominantStance.label}」`;
    }
  }

  return {
    year: bucket.year,
    headline: (top?.title ?? "").replace(/[？?]$/, "").slice(0, 36) || `${bucket.year} 年的讨论`,
    dominant: firstSentence(top?.excerpt, 96) || "这一年还没有形成压倒性的答案。",
    consensus,
    shift,
    stances,
    count: bucket.items.length,
    avgVotes: Math.round(bucket.items.reduce((sum, entry) => sum + entry.votes, 0) / bucket.items.length),
    generatedBy: "rule"
  };
}

export function ruleSynthesis(buckets) {
  const years = [];
  let previous = null;
  for (const bucket of buckets) {
    const year = ruleSynthesisForYear(bucket, previous);
    years.push(year);
    previous = year;
  }

  const candidates = [];
  for (let index = 1; index < years.length; index += 1) {
    const delta = years[index].consensus - years[index - 1].consensus;
    const stanceChanged = years[index].stances[0]?.key !== years[index - 1].stances[0]?.key;
    if (Math.abs(delta) >= 12 || stanceChanged) {
      candidates.push({
        year: years[index].year,
        delta,
        note:
          years[index].shift ||
          (delta > 0
            ? `讨论收敛，共识度相比 ${years[index - 1].year} 年上升 ${delta} 点`
            : `分歧扩大，共识度相比 ${years[index - 1].year} 年下降 ${Math.abs(delta)} 点`)
      });
    }
  }
  // 只保留变化最剧烈的三个年份，避免把每一年都标成"转折"
  const turningPoints = candidates
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 3)
    .sort((a, b) => a.year - b.year)
    .map(({ year, note }) => ({ year, note }));

  const first = years[0];
  const last = years[years.length - 1];
  const summary =
    years.length <= 1
      ? "这个话题在现有的时间切片里样本还太少，暂不足以画出共识迁移。"
      : `从 ${first.year} 年到 ${last.year} 年，围绕这个话题的共识度从 ${first.consensus} 变到 ${last.consensus}；${
          turningPoints.length
            ? `其中 ${turningPoints.map((point) => point.year).join("、")} 年的转向最值得看。`
            : "讨论整体保持着稳定，没有出现剧烈翻转。"
        }`;

  return { summary, years, turningPoints, generatedBy: "rule" };
}

/** 并发受控地执行一组任务，避免瞬间打满开放接口的频率限制 */
async function runWithConcurrency(factories, limit = 5) {
  const results = new Array(factories.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, factories.length) }, async () => {
    while (cursor < factories.length) {
      const index = cursor++;
      try {
        results[index] = { ok: true, value: await factories[index]() };
      } catch (error) {
        results[index] = { ok: false, error };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

/** 覆盖最近 N 年：年轮靠「逐年在时间窗口里检索」才能拿到真实的历史声音 */
const COLLECT_YEARS = 10;

function collectYears() {
  const current = new Date().getFullYear();
  const start = Math.max(2013, current - (COLLECT_YEARS - 1));
  const years = [];
  for (let year = start; year <= current; year += 1) years.push(year);
  return years;
}

function yearFilter(year) {
  const start = Math.floor(Date.UTC(year, 0, 1) / 1000);
  const end = Math.floor(Date.UTC(year + 1, 0, 1) / 1000);
  return `publish_time>=${start} AND publish_time<${end}`;
}

async function collect({ client, topic, onEvent }) {
  const years = collectYears();
  onEvent({ type: "collect_start", topic, years: years.length });

  // 站内当下热门的 2 路检索 + 每个年份 1 路带时间过滤的全网检索
  const factories = [
    () => client.zhihuSearch(topic, 10),
    () => client.zhihuSearch(`${topic} 怎么看`, 10),
    ...years.map((year) => () => client.globalSearch(topic, { count: 20, filter: yearFilter(year) }))
  ];

  const results = await runWithConcurrency(factories, 3);

  const items = [];
  const warnings = [];
  const byYear = new Map();
  results.forEach((result, index) => {
    if (result.ok) {
      const list = Array.isArray(result.value) ? result.value : [];
      items.push(...list);
      if (index >= 2 && list.length) byYear.set(years[index - 2], list.length);
    } else {
      const label = index === 0 || index === 1 ? "站内检索" : `${years[index - 2]} 年`;
      warnings.push(`${label}失败：${result.error?.message ?? "未知错误"}`);
    }
  });

  const unique = dedupe(items).filter((entry) => entry.time);
  onEvent({ type: "collect_done", count: unique.length, years: byYear.size, warnings });
  return { items: unique, warnings, yearsWithData: [...byYear.keys()].sort() };
}

/** 当某些年份没有样本时，用全网搜索的时间过滤器补采，让年轮不至于出现空洞 */
/** 把直答给出的「按年主张」与原始材料对齐：证据 id 必须真实存在，重复立场合并，份额归一化 */
export function mergeAiYears({ aiYears, buckets, allItems }) {
  const byId = new Map(allItems.map((entry) => [entry.id, entry]));
  const aiByYear = new Map(aiYears.map((year) => [year.year, year]));

  return buckets.map((bucket) => {
    const ai = aiByYear.get(bucket.year);
    const fallback = ruleSynthesisForYear(bucket, null);

    if (!ai) return fallback;

    const mergedByKey = new Map();
    for (const stance of ai.stances ?? []) {
      const evidence = (stance.evidence ?? [])
        .map((id) => byId.get(id))
        .filter(Boolean)
        .slice(0, 4);
      const item = {
        key: stance.key,
        label: stance.label,
        color: STANCE_META[stance.key]?.color ?? STANCE_META.neutral.color,
        share: stance.share,
        claim: stance.claim || evidence[0]?.title || "",
        evidence: evidence.length ? evidence : bucket.items.slice(0, 2)
      };
      if (item.share <= 0.02 || (!item.evidence.length && !item.claim)) continue;

      const existing = mergedByKey.get(item.key);
      if (existing) {
        existing.share += item.share;
        const seenIds = new Set(existing.evidence.map((entry) => entry.id));
        for (const entry of item.evidence) {
          if (!seenIds.has(entry.id) && existing.evidence.length < 4) {
            seenIds.add(entry.id);
            existing.evidence.push(entry);
          }
        }
      } else {
        mergedByKey.set(item.key, item);
      }
    }

    const stances = [...mergedByKey.values()];
    if (!stances.length) return fallback;

    const sum = stances.reduce((total, stance) => total + stance.share, 0);
    const normalized = sum > 0 ? stances.map((stance) => ({ ...stance, share: stance.share / sum })) : stances;

    // 共识度统一由阵营分布计算，保证同一套指标可比较、可解释（不让模型各年份各给一套口径）
    const shareMap = { support: 0, oppose: 0, conditional: 0, neutral: 0 };
    for (const stance of normalized) shareMap[stance.key] = (shareMap[stance.key] ?? 0) + stance.share;

    return {
      year: bucket.year,
      headline: ai.headline || fallback.headline,
      dominant: ai.dominant || fallback.dominant,
      consensus: entropyConsensus(shareMap),
      shift: ai.shift || "",
      stances: normalized,
      count: bucket.items.length,
      avgVotes: fallback.avgVotes,
      generatedBy: "zhida"
    };
  });
}

/** 直答按年分批时不再产出全局总述，这里用首尾年份的主张拼出一句可读的轨迹描述 */
function composeSummary(years, turningPoints) {
  if (years.length <= 1) return "这个话题在现有的时间切片里样本还太少，暂不足以画出共识迁移。";
  const first = years[0];
  const last = years[years.length - 1];
  const years_ = turningPoints.map((point) => point.year);
  return `从 ${first.year} 年的「${first.headline}」到 ${last.year} 年的「${last.headline}」，共识度从 ${first.consensus} 变为 ${last.consensus}${
    years_.length ? `；其中 ${years_.join("、")} 年的转向最值得看。` : "；讨论整体保持稳定。"
  }`;
}

export async function buildRings({ client, topic, onEvent = () => {}, source = "live" }) {
  const startedAt = Date.now();
  const collected = await collect({ client, topic, onEvent });
  const buckets = bucketByYear(collected.items, topic);

  if (!buckets.length) {
    const error = new Error("没有采集到带时间的内容，暂时无法生成年轮");
    error.code = "NO_DATA";
    throw error;
  }

  const allItems = buckets.flatMap((bucket) => bucket.items);
  onEvent({ type: "buckets_ready", years: buckets.map((bucket) => bucket.year) });

  const rule = ruleSynthesis(buckets);
  let synthesis = rule;
  let aiFailed = false;

  if (source === "live") {
    try {
      const ai = await synthesizeRings({ client, topic, buckets, onEvent });
      if (ai) {
        synthesis = {
          summary: ai.summary || "",
          years: mergeAiYears({ aiYears: ai.years, buckets, allItems }),
          turningPoints: (ai.turningPoints.length ? ai.turningPoints : rule.turningPoints).slice(0, 3)
        };
        if (ai.failures?.length) {
          collected.warnings.push(`部分年份的知乎直答提炼失败，已用规则综合补齐：${ai.failures.join("；")}`);
        }
      } else {
        aiFailed = true;
        collected.warnings.push("知乎直答没有返回可解析的结构化结果，改用规则综合");
      }
    } catch (error) {
      aiFailed = true;
      collected.warnings.push(`知乎直答提炼失败（${error?.message ?? "未知错误"}），改用规则综合`);
    }
  }

  const turningYears = new Set(synthesis.turningPoints.map((point) => point.year));
  const years = synthesis.years
    .map((year) => ({ ...year, isTurningPoint: turningYears.has(year.year) }))
    .filter((year) => year.year >= MIN_YEAR);

  // 逐年补齐「与上一年的变化」，让每一圈都有可读的迁移说明
  for (let index = 1; index < years.length; index += 1) {
    const previous = years[index - 1];
    const current = years[index];
    if (current.shift) continue;
    const delta = current.consensus - previous.consensus;
    const previousTop = previous.stances?.[0];
    const currentTop = current.stances?.[0];
    if (previousTop && currentTop && previousTop.key !== currentTop.key) {
      current.shift = `主流从「${previousTop.label}」转向「${currentTop.label}」`;
    } else if (Math.abs(delta) >= 8) {
      current.shift = delta > 0 ? `共识度上升 ${delta} 点` : `共识度下降 ${Math.abs(delta)} 点`;
    }
  }

  const evidence = [...allItems]
    .sort((a, b) => b.votes - a.votes)
    .slice(0, 160);

  // 决策层：年轮把「变了什么」说清楚之后，再回答「这件事今天还怎么用」。
  // 规则版先算，直答只负责润色；直答失败不写进 warnings —— 决策卡有兜底，不打断体验。
  let advice = ruleAdvice({ topic, years, turningPoints: synthesis.turningPoints });
  let adviceMs = 0;
  if (advice && source === "live") {
    const adviceStartedAt = Date.now();
    onEvent({ type: "advice_start" });
    try {
      const polished = await synthesizeAdvice({
        client,
        topic,
        years,
        turningPoints: synthesis.turningPoints
      });
      if (polished) advice = { ...polished, basis: advice.basis };
    } catch (error) {
      log("advice failed", error?.message);
    }
    adviceMs = Date.now() - adviceStartedAt;
    log("advice", `${advice.generatedBy} · ${adviceMs}ms`);
    onEvent({ type: "advice_done", generatedBy: advice.generatedBy });
  }

  // 站内占比过低时如实提示：结论更多来自站外内容，不是「知乎共识」
  const zhihuCount = allItems.filter((entry) => entry.source === "zhihu").length;
  const zhihuShare = allItems.length ? zhihuCount / allItems.length : 0;
  if (zhihuShare < 0.2 && allItems.length > 20) {
    collected.warnings.push(
      `这个话题的知乎站内样本只占 ${Math.round(zhihuShare * 100)}%，年轮更多反映站外讨论，建议换一个更具体的说法`
    );
  }

  const result = {
    topic,
    fromYear: years[0]?.year ?? null,
    toYear: years[years.length - 1]?.year ?? null,
    summary: synthesis.summary?.trim() ? synthesis.summary : composeSummary(years, synthesis.turningPoints),
    turningPoints: synthesis.turningPoints,
    years,
    evidence,
    advice,
    meta: {
      source,
      generatedAt: new Date().toISOString(),
      model: source === "live" ? config.zhidaModel : null,
      aiFailed,
      // 耗时拆开记：决策卡是一次额外直答，慢了要能一眼看出来
      timings: { totalMs: Date.now() - startedAt, adviceMs },
      warnings: collected.warnings,
      stats: {
        items: allItems.length,
        years: years.length,
        zhihuItems: allItems.filter((entry) => entry.source === "zhihu").length,
        webItems: allItems.filter((entry) => entry.source === "web").length
      }
    }
  };

  onEvent({ type: "done" });
  return result;
}
