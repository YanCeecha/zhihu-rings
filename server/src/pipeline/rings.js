import { synthesizeRings } from "./llm.js";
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

function stanceOf(text) {
  const content = String(text ?? "");
  let scores = { support: 0, oppose: 0, conditional: 0, neutral: 0 };
  for (const [key, words] of Object.entries(KEYWORDS)) {
    for (const word of words) {
      if (content.includes(word)) scores[key] += 1;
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

function firstSentence(text, max = 90) {
  const cleaned = String(text ?? "").trim();
  const match = cleaned.match(/^[^。！？!?]+[。！？!?]?/);
  return (match ? match[0] : cleaned).slice(0, max);
}

function entropyConsensus(shares) {
  const values = Object.values(shares).filter((share) => share > 0.001);
  if (values.length <= 1) return 96;
  const entropy = -values.reduce((sum, share) => sum + share * Math.log(share), 0);
  const maxEntropy = Math.log(4);
  return Math.round(Math.max(6, Math.min(98, (1 - entropy / maxEntropy) * 100)));
}

export function bucketByYear(items) {
  const map = new Map();
  for (const entry of items) {
    const year = yearOf(entry);
    if (!year) continue;
    if (!map.has(year)) map.set(year, []);
    map.get(year).push(entry);
  }
  const buckets = [...map.entries()]
    .map(([year, list]) => ({
      year,
      items: list.sort((a, b) => b.votes - a.votes)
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

async function collect({ client, topic, onEvent }) {
  onEvent({ type: "collect_start", topic });
  const tasks = [
    client.zhihuSearch(topic, 10).catch((error) => ({ error })),
    client.zhihuSearch(`${topic} 怎么看`, 10).catch((error) => ({ error })),
    client.globalSearch(topic, { count: 20 }).catch((error) => ({ error }))
  ];
  const results = await Promise.all(tasks);

  const items = [];
  const warnings = [];
  results.forEach((result, index) => {
    if (Array.isArray(result)) {
      items.push(...result);
    } else if (result?.error) {
      warnings.push(`第 ${index + 1} 路检索失败：${result.error.message ?? "未知错误"}`);
    }
  });

  const unique = dedupe(items).filter((entry) => entry.time);
  onEvent({ type: "collect_done", count: unique.length, warnings });
  return { items: unique, warnings };
}

/** 当某些年份没有样本时，用全网搜索的时间过滤器补采，让年轮不至于出现空洞 */
async function fillGaps({ client, topic, buckets, onEvent, maxCalls = 6 }) {
  if (!buckets.length) return { items: [], calls: 0 };
  const years = new Set(buckets.map((bucket) => bucket.year));
  const currentYear = new Date().getFullYear();
  const from = Math.min(...years);
  const to = Math.min(Math.max(...years), currentYear);
  const gaps = [];
  for (let year = from; year <= to; year += 1) {
    if (!years.has(year) && year >= 2013) gaps.push(year);
  }

  const calls = gaps.slice(0, maxCalls);
  if (!calls.length) return { items: [], calls: 0 };

  onEvent({ type: "gap_fill_start", years: calls });
  const collected = [];
  for (const year of calls) {
    const start = Math.floor(Date.UTC(year, 0, 1) / 1000);
    const end = Math.floor(Date.UTC(year + 1, 0, 1) / 1000);
    try {
      const items = await client.globalSearch(topic, {
        count: 10,
        filter: `publish_time>=${start} AND publish_time<${end}`
      });
      collected.push(...items);
    } catch (error) {
      log("gap fill failed", year, error?.message);
    }
  }
  onEvent({ type: "gap_fill_done", count: collected.length });
  return { items: dedupe(collected).filter((entry) => entry.time), calls: calls.length };
}

function mergeAiYears({ aiYears, buckets, allItems }) {
  const byId = new Map(allItems.map((entry) => [entry.id, entry]));
  const aiByYear = new Map(aiYears.map((year) => [year.year, year]));

  return buckets.map((bucket) => {
    const ai = aiByYear.get(bucket.year);
    const fallback = ruleSynthesisForYear(bucket, null);

    if (!ai) return fallback;

    const stances = ai.stances
      .map((stance) => {
        const evidence = stance.evidence
          .map((id) => byId.get(id))
          .filter(Boolean)
          .slice(0, 4);
        return {
          key: stance.key,
          label: stance.label,
          color: STANCE_META[stance.key]?.color ?? STANCE_META.neutral.color,
          share: stance.share,
          claim: stance.claim || evidence[0]?.title || "",
          evidence: evidence.length ? evidence : bucket.items.slice(0, 2)
        };
      })
      .filter((stance) => stance.share > 0.02 && (stance.evidence.length || stance.claim));

    if (!stances.length) return fallback;

    const sum = stances.reduce((total, stance) => total + stance.share, 0);
    const normalized = sum > 0 ? stances.map((stance) => ({ ...stance, share: stance.share / sum })) : stances;

    return {
      year: bucket.year,
      headline: ai.headline || fallback.headline,
      dominant: ai.dominant || fallback.dominant,
      consensus: Number.isFinite(ai.consensus) ? ai.consensus : fallback.consensus,
      shift: ai.shift || fallback.shift,
      stances: normalized,
      count: bucket.items.length,
      avgVotes: fallback.avgVotes,
      generatedBy: "zhida"
    };
  });
}

export async function buildRings({ client, topic, onEvent = () => {}, source = "live" }) {
  const collected = await collect({ client, topic, onEvent });
  let buckets = bucketByYear(collected.items);

  if (!buckets.length) {
    const error = new Error("没有采集到带时间的内容，暂时无法生成年轮");
    error.code = "NO_DATA";
    throw error;
  }

  if (source === "live") {
    const gaps = await fillGaps({ client, topic, buckets, onEvent });
    if (gaps.items.length) {
      buckets = bucketByYear(dedupe([...collected.items, ...gaps.items]));
    }
  }

  const allItems = buckets.flatMap((bucket) => bucket.items);
  onEvent({ type: "buckets_ready", years: buckets.map((bucket) => bucket.year) });

  const rule = ruleSynthesis(buckets);
  let synthesis = rule;
  let aiFailed = false;

  if (source === "live") {
    const ai = await synthesizeRings({ client, topic, buckets, onEvent });
    if (ai) {
      synthesis = {
        summary: ai.summary || rule.summary,
        years: mergeAiYears({ aiYears: ai.years, buckets, allItems }),
        turningPoints: (ai.turningPoints.length ? ai.turningPoints : rule.turningPoints).slice(0, 3)
      };
    } else {
      aiFailed = true;
    }
  }

  const turningYears = new Set(synthesis.turningPoints.map((point) => point.year));
  const years = synthesis.years
    .map((year) => ({ ...year, isTurningPoint: turningYears.has(year.year) }))
    .filter((year) => year.year >= MIN_YEAR);

  const evidence = [...allItems]
    .sort((a, b) => b.votes - a.votes)
    .slice(0, 160);

  const result = {
    topic,
    fromYear: years[0]?.year ?? null,
    toYear: years[years.length - 1]?.year ?? null,
    summary: synthesis.summary,
    turningPoints: synthesis.turningPoints,
    years,
    evidence,
    meta: {
      source,
      generatedAt: new Date().toISOString(),
      model: source === "live" ? config.zhidaModel : null,
      aiFailed,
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
