/**
 * 个人年轮管线：基于授权用户的公开创作与公开收藏（X-OAuth-Token），
 * 复用现有年轮 SVG、证据面板、决策卡与跨时空对质的数据结构。
 *
 * 合规硬约束：
 * - 所有用户数据接口必须传入当前登录用户的 oauthToken；
 * - 任一接口返回鉴权失败（20001 / 401）立即终止并抛出 TOKEN_EXPIRED，绝不回退到 Access Secret 本人数据；
 * - 账号无公开创作且无公开收藏时返回明确的 EMPTY_PERSONAL_DATA，不伪造个人记录。
 */

import { bucketByYear, mergeAiYears, ruleSynthesis } from "./rings.js";
import { ruleAdvice } from "./advice.js";
import { synthesizeAdvice, synthesizeRings } from "./llm.js";
import { ZhihuApiError } from "../zhihu/http.js";
import { config, log } from "../config.js";

const MIN_YEAR = 2011;

export class PersonalRingsError extends Error {
  constructor(message, { code = "PERSONAL_FAILED", status = 500 } = {}) {
    super(message);
    this.name = "PersonalRingsError";
    this.code = code;
    this.status = status;
  }
}

function isAuthError(error) {
  if (!(error instanceof ZhihuApiError)) return false;
  return error.code === 20001 || error.code === "OAUTH_TOKEN_REQUIRED" || error.status === 401;
}

function dedupeItems(items) {
  const seen = new Set();
  const output = [];
  for (const entry of items) {
    const key = entry.url || `${entry.origin}|${entry.title}|${entry.time ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(entry);
  }
  return output;
}

/** 采集当前授权用户的公开创作（最多 2 页）+ 近期收藏 + 前 2 个公开收藏夹 */
export async function collectPersonalData({ client, oauthToken, onEvent = () => {} }) {
  if (!oauthToken) {
    throw new PersonalRingsError("知乎登录凭证已过期，请重新登录后再生成个人年轮。", {
      code: "TOKEN_EXPIRED",
      status: 401
    });
  }

  onEvent({ type: "collect_start", personal: true });

  const warnings = [];
  const items = [];
  let contentItems = 0;
  let collectionItems = 0;

  // 1. 公开创作（最多拉 2 页 × 50 条）
  let contentsResult = null;
  try {
    contentsResult = await client.userContents(oauthToken, { contentType: "all", offset: 0, limit: 50 });
    items.push(...contentsResult.items);
    contentItems += contentsResult.items.length;

    const paging = contentsResult.paging;
    if (paging && paging.IsEnd === false && paging.NextOffset !== undefined && paging.NextOffset !== "") {
      const nextOffset = Number(paging.NextOffset);
      if (Number.isSafeInteger(nextOffset) && nextOffset > 0) {
        const page2 = await client.userContents(oauthToken, { contentType: "all", offset: nextOffset, limit: 50 });
        items.push(...page2.items);
        contentItems += page2.items.length;
      }
    }
  } catch (error) {
    if (isAuthError(error)) {
      throw new PersonalRingsError("知乎授权已失效，请重新点击「知乎登录」后再试。", {
        code: "TOKEN_EXPIRED",
        status: 401
      });
    }
    warnings.push(`个人创作读取受限：${error?.message ?? "未知错误"}`);
  }

  // 2. 近期收藏（兼容 0 创作的潜水账号）
  try {
    const recent = await client.userCollections(oauthToken, { limit: 50 });
    items.push(...recent);
    collectionItems += recent.length;
  } catch (error) {
    if (isAuthError(error)) {
      throw new PersonalRingsError("知乎授权已失效，请重新点击「知乎登录」后再试。", {
        code: "TOKEN_EXPIRED",
        status: 401
      });
    }
    warnings.push(`近期收藏读取受限：${error?.message ?? "未知错误"}`);
  }

  // 3. 公开收藏夹（取前 2 个公开收藏夹补足更早年份）
  try {
    const favlists = await client.userFavlists(oauthToken, { limit: 10 });
    for (const fav of favlists.slice(0, 2)) {
      try {
        const favRes = await client.userFavlistContents(oauthToken, fav.UrlToken, { offset: 0, limit: 50 });
        items.push(...favRes.items);
        collectionItems += favRes.items.length;
      } catch (innerError) {
        if (isAuthError(innerError)) {
          throw new PersonalRingsError("知乎授权已失效，请重新点击「知乎登录」后再试。", {
            code: "TOKEN_EXPIRED",
            status: 401
          });
        }
        warnings.push(`收藏夹「${fav.Title || fav.UrlToken}」读取失败`);
      }
    }
  } catch (error) {
    if (error instanceof PersonalRingsError) throw error;
    if (isAuthError(error)) {
      throw new PersonalRingsError("知乎授权已失效，请重新点击「知乎登录」后再试。", {
        code: "TOKEN_EXPIRED",
        status: 401
      });
    }
    warnings.push(`收藏夹列表读取受限：${error?.message ?? "未知错误"}`);
  }

  const unique = dedupeItems(items).filter((entry) => entry.time);
  onEvent({ type: "collect_done", count: unique.length, warnings });
  return { items: unique, warnings, contentItems, collectionItems };
}

function composePersonalSummary(userName, years, turningPoints) {
  if (years.length <= 1) {
    const only = years[0];
    return `${userName}在知乎的公开记录目前集中在 ${only?.year ?? "近"} 年，共收录 ${only?.count ?? 0} 条创作与收藏。`;
  }
  const first = years[0];
  const last = years[years.length - 1];
  const tYears = turningPoints.map((point) => point.year);
  return `从 ${first.year} 年的「${first.headline}」到 ${last.year} 年的「${last.headline}」，${userName}的关注聚焦度从 ${first.consensus} 变化到 ${last.consensus}${
    tYears.length ? `；其中 ${tYears.join("、")} 年的转向最值得回看。` : "；多年关注主线整体保持连贯。"
  }`;
}

export async function buildPersonalRings({ client, oauthToken, user, onEvent = () => {}, source = "live" }) {
  const startedAt = Date.now();
  const userName = String(user?.name ?? "我").trim() || "我";
  const topic = `${userName}的知乎年轮`;

  const collected = await collectPersonalData({ client, oauthToken, onEvent });
  const buckets = bucketByYear(collected.items, "");

  if (!buckets.length) {
    throw new PersonalRingsError(
      "你的知乎账号暂无带时间的公开创作或公开收藏，暂时无法绘制个人年轮——可以在首页输入任意话题体验十年年轮。",
      { code: "EMPTY_PERSONAL_DATA", status: 422 }
    );
  }

  const allItems = buckets.flatMap((bucket) => bucket.items);
  onEvent({ type: "buckets_ready", years: buckets.map((bucket) => bucket.year) });

  const rule = ruleSynthesis(buckets);
  let synthesis = rule;
  let aiFailed = false;

  if (source === "live") {
    try {
      const ai = await synthesizeRings({ client, topic, buckets, onEvent, mode: "personal" });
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
        collected.warnings.push("知乎直答未返回可解析结果，改用规则综合");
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

  for (let index = 1; index < years.length; index += 1) {
    const previous = years[index - 1];
    const current = years[index];
    if (current.shift) continue;
    const previousTop = previous.stances?.[0];
    const currentTop = current.stances?.[0];
    if (previousTop && currentTop && previousTop.label !== currentTop.label) {
      current.shift = `关注重心从「${previousTop.label}」转向「${currentTop.label}」`;
    }
  }

  const evidence = [...allItems].sort((a, b) => b.votes - a.votes).slice(0, 160);

  let advice = ruleAdvice({ topic, years, turningPoints: synthesis.turningPoints });
  if (advice) {
    advice = { ...advice, question: `回看「${topic}」这 ${years.length} 年的轨迹` };
  }

  let adviceMs = 0;
  if (advice && source === "live") {
    const adviceStartedAt = Date.now();
    onEvent({ type: "advice_start" });
    try {
      const polished = await synthesizeAdvice({
        client,
        topic,
        years,
        turningPoints: synthesis.turningPoints,
        mode: "personal"
      });
      if (polished) {
        advice = { ...polished, question: `回看「${topic}」这 ${years.length} 年的轨迹`, basis: advice.basis };
      }
    } catch (error) {
      log("personal advice failed", error?.message);
    }
    adviceMs = Date.now() - adviceStartedAt;
    onEvent({ type: "advice_done", generatedBy: advice.generatedBy });
  }

  if (years.length === 1) {
    collected.warnings.push("目前仅采集到 1 个年份的公开记录，跨年迁移与跨时空对质需至少 2 个年份的数据");
  }

  const result = {
    topic,
    fromYear: years[0]?.year ?? null,
    toYear: years[years.length - 1]?.year ?? null,
    summary: synthesis.summary?.trim() ? synthesis.summary : composePersonalSummary(userName, years, synthesis.turningPoints),
    turningPoints: synthesis.turningPoints,
    years,
    evidence,
    advice,
    meta: {
      source,
      personal: true,
      generatedAt: new Date().toISOString(),
      model: source === "live" ? config.zhidaModel : null,
      aiFailed,
      timings: { totalMs: Date.now() - startedAt, adviceMs },
      warnings: collected.warnings,
      stats: {
        items: allItems.length,
        years: years.length,
        zhihuItems: allItems.length,
        webItems: 0,
        contentItems: collected.contentItems,
        collectionItems: collected.collectionItems
      }
    }
  };

  onEvent({ type: "done" });
  return result;
}
