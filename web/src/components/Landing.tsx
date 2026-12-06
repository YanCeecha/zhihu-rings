import { FormEvent, useEffect, useState } from "react";
import type { TopicGroup } from "../types";

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (topic: string) => void;
  onPersonal?: () => void;
  canPersonal?: boolean;
  onCancel?: () => void;
  topics: TopicGroup | null;
  loading: boolean;
  elapsedSec?: number;
  progress: string[];
  error: string | null;
  dataSource?: string;
};

const PROGRESS_FALLBACK = ["正在检索知乎站内与全网内容…"];

export default function Landing({
  value,
  onChange,
  onSubmit,
  onPersonal,
  canPersonal = false,
  onCancel,
  topics,
  loading,
  elapsedSec = 0,
  progress,
  error
}: Props) {
  const [compact, setCompact] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 640px)").matches
  );

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 640px)");
    const onChangeMq = (event: MediaQueryListEvent) => setCompact(event.matches);
    mq.addEventListener("change", onChangeMq);
    return () => mq.removeEventListener("change", onChangeMq);
  }, []);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const topic = value.trim();
    if (topic) onSubmit(topic);
  };

  const chips: Array<{ topic: string; hint: string; full?: string; kind: "curated" | "hot" }> = [
    ...(topics?.curated ?? []).map((entry) => ({ ...entry, kind: "curated" as const })),
    ...(topics?.hot ?? []).slice(0, 3).map((entry) => ({ ...entry, kind: "hot" as const }))
  ];

  // 热榜标题常常是一整句长问句，首屏只保留到第一个断句，避免胶囊被硬切成半个字
  const chipLabel = (topic: string) => {
    const head = topic.split(/[，,。？?！!、：:]/)[0] ?? topic;
    const label = head.length >= 6 ? head : topic;
    return label.length > 13 ? `${label.slice(0, 13)}…` : label;
  };

  const recent: string[] = (() => {
    try {
      const stored: string[] = JSON.parse(window.localStorage.getItem("rings:recent") ?? "[]");
      // 与上方推荐话题去重，避免同一个话题在首屏出现两次
      const shown = new Set(chips.map((chip) => chip.topic));
      return stored.filter((entry) => !shown.has(entry));
    } catch {
      return [];
    }
  })();

  return (
    <section className="landing">
      <div className="landing-glow" aria-hidden="true" />
      <div className="landing-rings" aria-hidden="true">
        <svg viewBox="0 0 800 800">
          {/* 品牌图形：抽象年轮，纯装饰、不带任何数据 */}
          <circle
            cx={400}
            cy={400}
            r={352}
            fill="none"
            stroke="rgba(232,176,75,0.16)"
            strokeWidth={1}
            strokeDasharray="1 9"
          />
          {[
            { r: 150, seg: [0.42, 0.3, 0.28], colors: ["#D9A24C", "#8A7250", "#B95B42"], opacity: 0.5 },
            { r: 190, seg: [0.62, 0.38], colors: ["#7E6A4E", "#D9A24C"], opacity: 0.42 },
            { r: 230, seg: [0.25, 0.45, 0.3], colors: ["#B95B42", "#D9A24C", "#6E6250"], opacity: 0.4 },
            { r: 270, seg: [0.55, 0.45], colors: ["#D9A24C", "#8A7250"], opacity: 0.34 },
            { r: 310, seg: [0.34, 0.26, 0.4], colors: ["#7E6A4E", "#D9A24C", "#B95B42"], opacity: 0.26 },
            { r: 348, seg: [0.7, 0.3], colors: ["#D9A24C", "#6E6250"], opacity: 0.2 }
          ].map((ring, ringIndex) => {
            const circumference = 2 * Math.PI * ring.r;
            let offset = 0;
            return (
              <g key={ring.r} transform={`rotate(${-90 + ringIndex * 23} 400 400)`}>
                {ring.seg.map((share, segIndex) => {
                  const length = circumference * share;
                  const dash = `${Math.max(length - 3, 1)} ${circumference}`;
                  const dashOffset = -circumference * offset;
                  offset += share;
                  return (
                    <circle
                      key={segIndex}
                      cx={400}
                      cy={400}
                      r={ring.r}
                      fill="none"
                      stroke={ring.colors[segIndex]}
                      strokeWidth={ringIndex < 2 ? 9 : 7}
                      strokeOpacity={ring.opacity}
                      strokeDasharray={dash}
                      strokeDashoffset={dashOffset}
                    />
                  );
                })}
              </g>
            );
          })}
          <circle cx={400} cy={400} r={2.5} fill="rgba(232,176,75,0.55)" />
        </svg>
      </div>

      {/* 赛事官方的刘看山素材：站在首屏右下角打个招呼；窄屏不渲染避免无谓流量 */}
      {!compact && (
        <div className="landing-kanshan" aria-hidden="true">
          <picture>
            <source srcSet="/kanshan/kanshan-hello.webp" type="image/webp" />
            <img src="/kanshan/kanshan-hello.gif" alt="" decoding="async" draggable={false} />
          </picture>
        </div>
      )}

      <div className="landing-inner">
        <h1 className="landing-title">
          你要做的决定，
          <br />
          <em>十年前有人替你试过</em>
        </h1>

        <p className="landing-lede">
          输入一个话题。我们把知乎十年的真实回答按年份切开，算出每一年的共识强度，
          标出它在哪一年发生转折，最后给一张决策卡：哪些论据已经失效、哪些穿越十年依然成立。
        </p>

        <p className="landing-proof">
          <b>共识度由信息熵计算，跨年可比</b>
          <b>转折年份自动检测</b>
          <b>决策卡：论据过期了没有</b>
          <b>每条主张可点回知乎原文</b>
        </p>

        <form className="search-bar" onSubmit={submit}>
          <span className="search-icon" aria-hidden="true">
            <svg viewBox="0 0 20 20" fill="none">
              <circle cx="8.6" cy="8.6" r="5.4" stroke="currentColor" strokeWidth="1.4" />
              <path d="m12.8 12.8 3.6 3.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </span>
          <input
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder="输入一个话题，例如：AI 会取代程序员吗"
            maxLength={40}
            disabled={loading}
            aria-label="输入话题"
          />
          <button type="submit" className="search-submit" disabled={loading || !value.trim()}>
            {loading ? "正在生成…" : "生成年轮"}
            <span aria-hidden="true">→</span>
          </button>
        </form>

        {error && <div className="landing-error">{error}</div>}

        <div className="chips">
          {canPersonal && onPersonal && (
            <button
              type="button"
              className="chip chip-personal"
              onClick={onPersonal}
              disabled={loading}
              title="基于你的公开知乎创作与收藏，生成专属年度年轮"
            >
              <span className="chip-star" aria-hidden="true">
                ✦
              </span>
              <span className="chip-text">生成我的知乎年轮</span>
            </button>
          )}
          {chips.map((chip) => (
            <button
              key={chip.topic}
              type="button"
              className={`chip${chip.kind === "hot" ? " is-hot" : ""}`}
              onClick={() => {
                const query = (chip.full ?? chip.topic).replace(/…$/, "");
                onChange(query);
                onSubmit(query);
              }}
              disabled={loading}
              title={chip.kind === "hot" ? chip.topic : chip.hint}
            >
              {chip.kind === "hot" && <i className="chip-dot" />}
              <span className="chip-text">{chipLabel(chip.topic)}</span>
            </button>
          ))}
        </div>

        {recent.length > 0 && (
          <div className="recent">
            {recent.slice(0, 4).map((entry) => (
              <button
                key={entry}
                type="button"
                className="recent-chip"
                onClick={() => {
                  onChange(entry);
                  onSubmit(entry);
                }}
                disabled={loading}
              >
                {entry}
              </button>
            ))}
          </div>
        )}
      </div>

      {loading && (
        <div className="loading-veil" role="status" aria-live="polite">
          <div className="loading-card">
            <div className="loading-stage">
              <div className="grow-rings" aria-hidden="true">
                <svg viewBox="0 0 200 200">
                  {[0, 1, 2, 3, 4, 5].map((index) => (
                    <circle
                      key={index}
                      cx={100}
                      cy={100}
                      r={26 + index * 13}
                      fill="none"
                      stroke={index % 2 === 0 ? "rgba(232,176,75,0.85)" : "rgba(92,138,152,0.7)"}
                      strokeWidth={index % 2 === 0 ? 5 : 4}
                      strokeDasharray={`${200 + index * 40} 900`}
                      className="grow-ring"
                      style={{
                        animationDelay: `${index * 0.22}s`,
                        transformOrigin: "100px 100px",
                        transform: `rotate(${index * 37}deg)`
                      }}
                    />
                  ))}
                </svg>
              </div>
              {/* 赛事提供的刘看山素材：等 20—40 秒时有人在旁边一起干活，比纯进度条更有人味 */}
              <picture>
                <source srcSet="/kanshan/kanshan-working.webp" type="image/webp" />
                <img
                  className="loading-kanshan"
                  src="/kanshan/kanshan-working.gif"
                  alt=""
                  aria-hidden="true"
                  decoding="async"
                  draggable={false}
                />
              </picture>
            </div>
            <p key={(progress.length ? progress : PROGRESS_FALLBACK)[progress.length - 1]} className="loading-line">
              {(progress.length ? progress : PROGRESS_FALLBACK)[progress.length - 1]}
            </p>
            <div className="loading-meta">
              {elapsedSec > 0 && <span className="loading-elapsed">已用 {elapsedSec}s</span>}
              {onCancel && (
                <button type="button" className="loading-cancel" onClick={onCancel}>
                  取消
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
