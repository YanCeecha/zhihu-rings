import type { DuelResult, ProgressEvent, RingResult, TopicGroup } from "./types";

const JSON_HEADERS = { "Content-Type": "application/json" };

// 云函数模式下一次性生成要 20—40 秒，余量给足再判超时
const TIMEOUT_GENERATE_MS = 90_000;
const TIMEOUT_DUEL_MS = 120_000;
const TIMEOUT_FAST_MS = 12_000;

const TIMEOUT_GENERATE_HINT = "等了太久还没生成完，可能刚好在排队：再点一次，或换一个热门话题先看效果";
const TIMEOUT_DUEL_HINT = "两个年份还在对质，等太久了：关掉弹层再打开可以接着等";

/** 把状态码翻译成「用户知道下一步做什么」的话；服务端给了 message 就优先用它 */
function humanizeStatus(status: number, serverMessage?: string): string {
  if (serverMessage) return serverMessage;
  if (status === 400) return "这个请求没被接受，换一个话题再试一次";
  if (status === 404) return "没有找到这几个年份的内容，回上一步换一个年份";
  if (status === 429) return "请求有点频繁，休息一分钟再生成（每小时有次数上限）";
  if (status >= 500) return `服务暂时不可用（HTTP ${status}），稍等一会儿再试一次；已经生成过的年轮不受影响`;
  return `请求没有成功（HTTP ${status}），稍后再试一次`;
}

function isAbort(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && (error as { name?: string }).name === "AbortError");
}

export class CancelledError extends Error {
  constructor() {
    super("已取消生成");
    this.name = "CancelledError";
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

/**
 * 统一 JSON 请求：带超时 + 外部取消 + 容错解析。
 * 网关/云函数出错时常回一页 HTML，直接 res.json() 会抛 "Unexpected token '<'"，
 * 用户看不懂也没有下一步动作，所以这里一律换成能照着做的提示。
 */
async function requestJson<T>(
  input: string,
  init: RequestInit,
  timeoutMs: number,
  timeoutHint: string,
  externalSignal?: AbortSignal
): Promise<T> {
  if (externalSignal?.aborted) throw new CancelledError();
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", onExternalAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (externalSignal?.aborted) throw new CancelledError();
    throw new Error(isAbort(error) ? timeoutHint : "连不上服务，检查网络后重试一次");
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }

  const text = await response.text().catch(() => "");
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null; // 不是 JSON：多半是网关的 HTML 错误页
  }

  if (!response.ok) {
    const parsed = body as { message?: string; error?: string } | null;
    throw new ApiError(humanizeStatus(response.status, parsed?.message), response.status, parsed?.error);
  }
  if (!body || typeof body !== "object") {
    throw new Error("服务返回的内容读不懂，刷新页面再试一次");
  }
  return body as T;
}

export type HealthInfo = {
  dataSource: string;
  hasSecret: boolean;
  model: string;
  streaming?: boolean;
};

export function fetchTopics(): Promise<TopicGroup> {
  return requestJson<TopicGroup>("/api/topics", {}, TIMEOUT_FAST_MS, "话题列表加载有点慢，手动输入话题也能用");
}

export function fetchHealth(): Promise<HealthInfo> {
  return requestJson<HealthInfo>("/api/health", {}, TIMEOUT_FAST_MS, "服务状态没读到，仍可以直接生成年轮");
}

/**
 * 生成年轮：优先走 SSE，让「检索 → 分桶 → 直答提炼」的过程可见；
 * 浏览器不支持、服务端不支持（云函数网关会缓冲）或连接中断时回退到一次性 JSON 请求。
 */
export function generateRings(
  topic: string,
  onProgress: (event: ProgressEvent) => void,
  options: { streaming?: boolean; signal?: AbortSignal } = {}
): Promise<RingResult> {
  return new Promise((resolve, reject) => {
    const { signal } = options;
    if (signal?.aborted) {
      reject(new CancelledError());
      return;
    }
    if (options.streaming === false || typeof EventSource === "undefined") {
      void generateViaJson(topic, signal).then(resolve, reject);
      return;
    }

    const url = `/api/rings?stream=1&topic=${encodeURIComponent(topic)}`;
    const source = new EventSource(url);
    let settled = false;
    let watchdog: ReturnType<typeof setTimeout> | undefined;

    const onAbort = () => finish(() => reject(new CancelledError()));
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      if (watchdog) clearTimeout(watchdog);
      signal?.removeEventListener("abort", onAbort);
      source.close();
      callback();
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    // 连接可能既不报错也不给结果，一直挂着；用看门狗兜底，别让用户无限等
    watchdog = setTimeout(() => finish(() => reject(new Error(TIMEOUT_GENERATE_HINT))), TIMEOUT_GENERATE_MS);

    source.onmessage = (event) => {
      let payload: any;
      try {
        payload = JSON.parse(event.data);
      } catch {
        return;
      }
      if (payload.type === "ping") return;
      if (payload.type === "result") {
        finish(() => resolve(payload.data as RingResult));
        return;
      }
      if (payload.type === "error") {
        finish(() => reject(new Error(payload.message ?? "生成失败")));
        return;
      }
      onProgress(payload as ProgressEvent);
    };

    source.onerror = () => {
      // EventSource 连接断开：不自动重连，改用一次性请求兜底
      finish(() => {
        void generateViaJson(topic, signal).then(resolve, reject);
      });
    };
  });
}

function generateViaJson(topic: string, signal?: AbortSignal): Promise<RingResult> {
  return requestJson<RingResult>(
    `/api/rings?topic=${encodeURIComponent(topic)}`,
    {},
    TIMEOUT_GENERATE_MS,
    TIMEOUT_GENERATE_HINT,
    signal
  );
}

export function generatePersonalRings(options: { signal?: AbortSignal } = {}): Promise<RingResult> {
  return requestJson<RingResult>(
    "/api/rings/me",
    {},
    TIMEOUT_GENERATE_MS,
    TIMEOUT_GENERATE_HINT,
    options.signal
  );
}

export function fetchDuel(
  topic: string,
  yearA: number,
  yearB: number,
  options: { personal?: boolean } = {}
): Promise<DuelResult> {
  const query = options.personal
    ? `/api/duel?mode=me&a=${yearA}&b=${yearB}`
    : `/api/duel?topic=${encodeURIComponent(topic)}&a=${yearA}&b=${yearB}`;
  return requestJson<DuelResult>(query, { headers: JSON_HEADERS }, TIMEOUT_DUEL_MS, TIMEOUT_DUEL_HINT);
}
