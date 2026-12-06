import { config } from "../config.js";

const API_BASE = "https://developer.zhihu.com";

export class ZhihuApiError extends Error {
  constructor(message, { code, status, endpoint } = {}) {
    super(message);
    this.name = "ZhihuApiError";
    this.code = code;
    this.status = status;
    this.endpoint = endpoint;
  }
}

function authHeaders(secret, oauthToken) {
  const headers = {
    Authorization: `Bearer ${secret}`,
    // 服务端校验秒级 Unix 时间戳，每次请求实时生成
    "X-Request-Timestamp": String(Math.floor(Date.now() / 1000)),
    "Content-Type": "application/json"
  };
  if (oauthToken) headers["X-OAuth-Token"] = oauthToken;
  return headers;
}

export function stripHtml(input = "") {
  return String(input)
    .replace(/<em>/g, "")
    .replace(/<\/em>/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

/** 搜索结果的标题常带站点后缀（"xxx - 知乎"），展示时去掉更干净 */
export function cleanTitle(title = "") {
  return stripHtml(title)
    .replace(/\s*[-_|]\s*知乎\s*$/, "")
    .replace(/\s*[-_|]\s*腾讯云开发者社区\S*$/, "")
    .replace(/\s*[-_|]\s*CSDN博客\s*$/, "")
    .replace(/\s*[-_|]\s*博客园\s*$/, "")
    .trim();
}

/** 统一内容结构：知乎站内与全网搜索结果共用一套字段，方便前端无差别渲染证据卡 */
export function normalizeItem(raw, source) {
  const votes = Number(raw.VoteUpCount ?? 0);
  const comments = Number(raw.CommentCount ?? 0);
  // 内容发表在「那一年」才算那一年声音，所以优先取 CreateTime，没有才退回 EditTime
  const time = Number(raw.CreateTime ?? raw.EditTime ?? 0);
  const rawUrl = String(raw.Url ?? raw.OriginUrl ?? "").trim();
  const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : "";
  // 来源以落地域名判定：全网搜索也会返回知乎站内内容，标签要如实
  const resolvedSource = /(^|\/\/|\.)zhihu\.com\//.test(url) || url.includes("zhihu.com") ? "zhihu" : source;
  return {
    id: String(raw.ContentID ?? url ?? Math.random().toString(36).slice(2)),
    title: cleanTitle(raw.Title ?? raw.Question?.Title ?? ""),
    excerpt: stripHtml(raw.ContentText ?? raw.Summary ?? "").slice(0, 320),
    url,
    author: raw.AuthorName ?? "",
    votes: Number.isFinite(votes) ? votes : 0,
    comments: Number.isFinite(comments) ? comments : 0,
    authority: Number(raw.AuthorityLevel ?? 0) || 0,
    ranking: Number(raw.RankingScore ?? 0) || 0,
    time: Number.isFinite(time) && time > 0 ? time * 1000 : null,
    type: raw.ContentType ?? "Answer",
    source: resolvedSource
  };
}

/** 归一化用户数据接口（创作列表 / 收藏列表）返回条目，复用统一证据卡结构 */
export function normalizeUserItem(raw, kind = "content") {
  const rawUrl = String(raw.Url ?? "").trim();
  const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : "";
  // 收藏条目优先取收藏时间 FavTime（代表「那一年我关心这件事」），没有则退回内容创建时间 CreatedAt
  const ts = Number(kind === "collection" ? (raw.FavTime || raw.CreatedAt || 0) : (raw.CreatedAt || 0));
  const votes = Number(raw.LikeCount ?? 0);
  const comments = Number(raw.CommentCount ?? 0);
  const favNames = Array.isArray(raw.Favlists)
    ? raw.Favlists.map((f) => String(f?.Title ?? "").trim()).filter(Boolean)
    : [];
  const prefix = kind === "content" ? "我的创作" : favNames[0] ? `收藏·${favNames[0]}` : "我的收藏";
  return {
    id: `${kind}-${String(raw.Url ?? raw.Title ?? Math.random().toString(36).slice(2)).slice(-32)}`,
    title: cleanTitle(raw.Title ?? "") || (kind === "content" ? "我的知乎动态" : "我的知乎收藏"),
    excerpt: stripHtml(raw.Summary ?? "").slice(0, 320),
    url,
    author: raw.Author?.Name ? `${prefix} · ${raw.Author.Name}` : prefix,
    votes: Number.isFinite(votes) ? votes : 0,
    comments: Number.isFinite(comments) ? comments : 0,
    authority: 2,
    ranking: 0,
    time: Number.isFinite(ts) && ts > 0 ? ts * 1000 : null,
    type: raw.ContentType ?? "answer",
    source: "zhihu",
    origin: kind
  };
}

export function createHttpClient({ accessSecret = config.accessSecret, timeoutMs = 25000 } = {}) {
  // 全局节流：开放接口对瞬时并发敏感，所有请求按最小间隔排队，避免 30001
  const MIN_GAP_MS = 180;
  let nextSlot = 0;
  async function waitTurn() {
    const now = Date.now();
    const slot = Math.max(now, nextSlot);
    nextSlot = slot + MIN_GAP_MS;
    const delay = slot - now;
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
  }

  async function request(endpoint, { method = "GET", query, body, retries = 2, timeout = timeoutMs, oauthToken } = {}) {
    if (!accessSecret) {
      throw new ZhihuApiError("缺少 ZHIHU_ACCESS_SECRET，无法调用知乎开放接口", {
        code: "AUTH_REQUIRED",
        endpoint
      });
    }

    const url = new URL(endpoint, API_BASE);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null || value === "") continue;
        url.searchParams.set(key, String(value));
      }
    }

    let lastError;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        await waitTurn();
        const response = await fetch(url, {
          method,
          headers: authHeaders(accessSecret, oauthToken),
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(timeout)
        });
        const text = await response.text();

        let json = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch {
          json = null;
        }

        if (!response.ok) {
          const detail = json?.error?.message || json?.Message;
          if (response.status === 429) {
            // 直答等生成接口有独立的频率闸门，退避后重试
            lastError = new ZhihuApiError(`知乎接口限流：${detail ?? "rate limit exceeded"}`, {
              code: "RATE_LIMITED",
              status: 429,
              endpoint
            });
            await new Promise((resolve) => setTimeout(resolve, 4000 * (attempt + 1)));
            continue;
          }
          throw new ZhihuApiError(`知乎接口 HTTP ${response.status}${detail ? `：${detail}` : ""}`, {
            code: json?.error?.code ?? response.status,
            status: response.status,
            endpoint
          });
        }
        if (json && typeof json.Code === "number" && json.Code !== 0) {
          const error = new ZhihuApiError(json.Message || `知乎接口返回 Code=${json.Code}`, {
            code: json.Code,
            status: response.status,
            endpoint
          });
          // 鉴权与参数错误不重试；限流退避后重试
          if ([20001, 10001].includes(json.Code)) throw error;
          if (json.Code === 30001) {
            lastError = error;
            await new Promise((resolve) => setTimeout(resolve, 900 * (attempt + 1)));
            continue;
          }
          lastError = error;
          continue;
        }
        return json?.Data ?? json;
      } catch (error) {
        lastError = error;
        if (error instanceof ZhihuApiError && [20001, 10001, 30001, "AUTH_REQUIRED"].includes(error.code)) {
          throw error;
        }
        if (attempt === retries) break;
        await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
      }
    }
    throw lastError ?? new ZhihuApiError("知乎接口请求失败", { endpoint });
  }

  return {
    async hotList(limit = 20) {
      const data = await request("/api/v1/content/hot_list", { query: { Limit: limit } });
      return (data?.Items ?? []).map((item) => ({
        title: stripHtml(item.Title ?? ""),
        url: item.Url ?? "",
        thumbnail: item.ThumbnailUrl ?? "",
        summary: stripHtml(item.Summary ?? "")
      }));
    },

    async zhihuSearch(query, count = 10) {
      const data = await request("/api/v1/content/zhihu_search", {
        query: { Query: query, Count: Math.min(Math.max(count, 1), 10) }
      });
      return (data?.Items ?? []).map((item) => normalizeItem(item, "zhihu"));
    },

    async globalSearch(query, { count = 20, filter, searchDB = "all" } = {}) {
      const data = await request("/api/v1/content/global_search", {
        query: { Query: query, Count: Math.min(Math.max(count, 1), 20), Filter: filter, SearchDB: searchDB }
      });
      return (data?.Items ?? []).map((item) => normalizeItem(item, "web"));
    },

    async questionAnswers(questionUrl, { offset = 0, limit = 20 } = {}) {
      const data = await request("/api/v1/content/question_answers", {
        query: { QuestionUrl: questionUrl, Offset: offset, Limit: Math.min(Math.max(limit, 1), 50) }
      });
      const items = (data?.Items ?? []).map((item) => ({
        id: String(item.ContentToken ?? item.Url ?? ""),
        url: item.Url ?? "",
        excerpt: stripHtml(item.Summary ?? ""),
        type: item.ContentType ?? "Answer",
        source: "zhihu"
      }));
      return { items, paging: data?.Paging ?? { IsEnd: true } };
    },

    async answer({ messages, model = config.zhidaModel, stream = false }) {
      return request("/v1/chat/completions", {
        method: "POST",
        body: { model, messages, stream },
        // 直答是生成型接口，长上下文下需要更宽的等待窗口；限流时退避重试
        timeout: 120000,
        retries: 1
      });
    },

    /** 流式直答：把 SSE chunk 逐个吐出来，供上层转为业务 SSE */
    async *answerStream({ messages, model = config.zhidaModel }) {
      if (!accessSecret) {
        throw new ZhihuApiError("缺少 ZHIHU_ACCESS_SECRET，无法调用知乎直答", { code: "AUTH_REQUIRED" });
      }
      const response = await fetch(`${API_BASE}/v1/chat/completions`, {
        method: "POST",
        headers: authHeaders(accessSecret),
        body: JSON.stringify({ model, messages, stream: true }),
        signal: AbortSignal.timeout(120000)
      });
      if (!response.ok || !response.body) {
        throw new ZhihuApiError(`直答接口 HTTP ${response.status}`, { status: response.status });
      }
      const decoder = new TextDecoder();
      let buffer = "";
      for await (const chunk of response.body) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const payload = trimmed.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const json = JSON.parse(payload);
            const delta = json?.choices?.[0]?.delta;
            if (delta?.reasoning_content) yield { type: "reasoning", text: delta.reasoning_content };
            if (delta?.content) yield { type: "content", text: delta.content };
            if (json?.choices?.[0]?.finish_reason === "error" || json?.error) {
              yield { type: "error", text: json?.error?.message ?? "直答生成中断" };
            }
          } catch {
            /* 心跳注释 ": keep-alive" 直接跳过 */
          }
        }
      }
    },

    async quota(apiIds) {
      const data = await request("/api/v1/quota", { query: { APIIDs: apiIds } });
      return data ?? [];
    },

    /** 授权用户公开创作列表：严格要求传入 oauthToken，绝不回退到 Access Secret 本人 */
    async userContents(oauthToken, { contentType = "all", offset = 0, limit = 50 } = {}) {
      if (!oauthToken) {
        throw new ZhihuApiError("缺少用户 OAuth Token，无法读取个人创作", {
          code: "OAUTH_TOKEN_REQUIRED",
          endpoint: "/api/v1/user/contents"
        });
      }
      const data = await request("/api/v1/user/contents", {
        query: { ContentType: contentType, Offset: offset, Limit: Math.min(Math.max(limit, 1), 50) },
        oauthToken
      });
      return {
        items: (data?.Items ?? []).map((item) => normalizeUserItem(item, "content")),
        paging: data?.Paging ?? { IsEnd: true, Totals: 0 }
      };
    },

    /** 授权用户近期公开收藏 */
    async userCollections(oauthToken, { limit = 50 } = {}) {
      if (!oauthToken) {
        throw new ZhihuApiError("缺少用户 OAuth Token，无法读取个人收藏", {
          code: "OAUTH_TOKEN_REQUIRED",
          endpoint: "/api/v1/user/collections"
        });
      }
      const data = await request("/api/v1/user/collections", {
        query: { Limit: Math.min(Math.max(limit, 1), 50) },
        oauthToken
      });
      return (data?.Items ?? []).map((item) => normalizeUserItem(item, "collection"));
    },

    /** 授权用户公开收藏夹列表 */
    async userFavlists(oauthToken, { limit = 20 } = {}) {
      if (!oauthToken) {
        throw new ZhihuApiError("缺少用户 OAuth Token，无法读取收藏夹列表", {
          code: "OAUTH_TOKEN_REQUIRED",
          endpoint: "/api/v1/user/favlists"
        });
      }
      const data = await request("/api/v1/user/favlists", {
        query: { Limit: Math.min(Math.max(limit, 1), 50) },
        oauthToken
      });
      return (data?.Items ?? []).filter((f) => f?.IsPublic !== false && f?.UrlToken);
    },

    /** 指定公开收藏夹中的内容 */
    async userFavlistContents(oauthToken, favlistUrlToken, { offset = 0, limit = 50 } = {}) {
      if (!oauthToken) {
        throw new ZhihuApiError("缺少用户 OAuth Token，无法读取收藏夹内容", {
          code: "OAUTH_TOKEN_REQUIRED",
          endpoint: "/api/v1/user/favlist_contents"
        });
      }
      const data = await request("/api/v1/user/favlist_contents", {
        query: { FavlistUrlToken: favlistUrlToken, Offset: offset, Limit: Math.min(Math.max(limit, 1), 50) },
        oauthToken
      });
      return {
        items: (data?.Items ?? []).map((item) => normalizeUserItem(item, "collection")),
        paging: data?.Paging ?? { IsEnd: true, Totals: 0 }
      };
    }
  };
}
