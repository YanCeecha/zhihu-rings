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

function authHeaders(secret) {
  return {
    Authorization: `Bearer ${secret}`,
    // 服务端校验秒级 Unix 时间戳，每次请求实时生成
    "X-Request-Timestamp": String(Math.floor(Date.now() / 1000)),
    "Content-Type": "application/json"
  };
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

/** 统一内容结构：知乎站内与全网搜索结果共用一套字段，方便前端无差别渲染证据卡 */
export function normalizeItem(raw, source) {
  const votes = Number(raw.VoteUpCount ?? 0);
  const comments = Number(raw.CommentCount ?? 0);
  const time = Number(raw.EditTime ?? 0);
  return {
    id: String(raw.ContentID ?? raw.Url ?? Math.random().toString(36).slice(2)),
    title: stripHtml(raw.Title ?? raw.Question?.Title ?? ""),
    excerpt: stripHtml(raw.ContentText ?? raw.Summary ?? "").slice(0, 320),
    url: raw.Url ?? raw.OriginUrl ?? "",
    author: raw.AuthorName ?? "",
    votes: Number.isFinite(votes) ? votes : 0,
    comments: Number.isFinite(comments) ? comments : 0,
    authority: Number(raw.AuthorityLevel ?? 0) || 0,
    time: Number.isFinite(time) && time > 0 ? time * 1000 : null,
    type: raw.ContentType ?? "Answer",
    source
  };
}

export function createHttpClient({ accessSecret = config.accessSecret, timeoutMs = 25000 } = {}) {
  async function request(endpoint, { method = "GET", query, body, retries = 1 } = {}) {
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
        const response = await fetch(url, {
          method,
          headers: authHeaders(accessSecret),
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(timeoutMs)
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
          // 鉴权、参数、限流错误不重试
          if ([20001, 10001, 30001].includes(json.Code)) throw error;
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
        retries: 0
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
    }
  };
}
