import type { DuelResult, ProgressEvent, RingResult, TopicGroup } from "./types";

const JSON_HEADERS = { "Content-Type": "application/json" };

export async function fetchTopics(): Promise<TopicGroup> {
  const response = await fetch("/api/topics");
  if (!response.ok) throw new Error("话题列表加载失败");
  return response.json();
}

export async function fetchHealth(): Promise<{
  dataSource: string;
  hasSecret: boolean;
  model: string;
  streaming?: boolean;
}> {
  const response = await fetch("/api/health");
  if (!response.ok) throw new Error("服务状态获取失败");
  return response.json();
}

/**
 * 生成年轮：优先走 SSE，让「检索 → 分桶 → 直答提炼」的过程可见；
 * 浏览器不支持、服务端不支持（云函数网关会缓冲）或连接中断时回退到一次性 JSON 请求。
 */
export function generateRings(
  topic: string,
  onProgress: (event: ProgressEvent) => void,
  options: { streaming?: boolean } = {}
): Promise<RingResult> {
  return new Promise((resolve, reject) => {
    if (options.streaming === false || typeof EventSource === "undefined") {
      void generateViaJson(topic).then(resolve, reject);
      return;
    }

    const url = `/api/rings?stream=1&topic=${encodeURIComponent(topic)}`;
    const source = new EventSource(url);
    let settled = false;

    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      source.close();
      callback();
    };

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
        void generateViaJson(topic).then(resolve, reject);
      });
    };
  });
}

async function generateViaJson(topic: string): Promise<RingResult> {
  const response = await fetch(`/api/rings?topic=${encodeURIComponent(topic)}`);
  const json = await response.json();
  if (!response.ok) throw new Error(json.message ?? "生成失败");
  return json as RingResult;
}

export async function fetchDuel(topic: string, yearA: number, yearB: number): Promise<DuelResult> {
  const response = await fetch(
    `/api/duel?topic=${encodeURIComponent(topic)}&a=${yearA}&b=${yearB}`,
    { headers: JSON_HEADERS }
  );
  const json = await response.json();
  if (!response.ok) throw new Error(json.message ?? "对质生成失败");
  return json as DuelResult;
}
