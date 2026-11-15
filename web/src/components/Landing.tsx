import { FormEvent } from "react";
import type { TopicGroup } from "../types";

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (topic: string) => void;
  topics: TopicGroup | null;
  loading: boolean;
  progress: string[];
  error: string | null;
  dataSource?: string;
};

const PROGRESS_FALLBACK = ["正在检索知乎站内与全网内容…"];

export default function Landing({ value, onChange, onSubmit, topics, loading, progress, error, dataSource }: Props) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const topic = value.trim();
    if (topic) onSubmit(topic);
  };

  const chips = [
    ...(topics?.curated ?? []).map((entry) => ({ ...entry, kind: "curated" as const })),
    ...(topics?.hot ?? []).map((entry) => ({ ...entry, kind: "hot" as const }))
  ];

  const recent: string[] = (() => {
    try {
      return JSON.parse(window.localStorage.getItem("rings:recent") ?? "[]");
    } catch {
      return [];
    }
  })();

  return (
    <section className="landing">
      <div className="landing-glow" aria-hidden="true" />
      <div className="landing-rings" aria-hidden="true">
        <svg viewBox="0 0 800 800">
          {Array.from({ length: 11 }).map((_, index) => (
            <circle
              key={index}
              cx={400}
              cy={400}
              r={120 + index * 26}
              fill="none"
              stroke={index % 3 === 0 ? "rgba(232,176,75,0.16)" : "rgba(255,255,255,0.05)"}
              strokeWidth={index % 3 === 0 ? 1.4 : 0.8}
              strokeDasharray={index % 4 === 0 ? "3 9" : undefined}
            />
          ))}
        </svg>
      </div>

      <div className="landing-inner">
        <div className="landing-kicker">
          <span className="kicker-line" />
          知乎黑客松 S3 · 湾区共创季 · AI × 知识与探索
        </div>

        <h1 className="landing-title">
          同一个问题，
          <br />
          <em>知乎人改了多少次答案</em>
        </h1>

        <p className="landing-lede">
          输入一个话题。我们把知乎十年的真实回答按年份切开，让直答提炼每一年的主流答案，
          画成一圈圈「观点年轮」——你能看见共识是怎么迁移的，也能让十年前的知乎和今天的知乎当场对质。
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
          {chips.map((chip) => (
            <button
              key={chip.topic}
              type="button"
              className={`chip${chip.kind === "hot" ? " is-hot" : ""}`}
              onClick={() => {
                onChange(chip.topic);
                onSubmit(chip.topic);
              }}
              disabled={loading}
              title={chip.hint}
            >
              {chip.kind === "hot" && <i className="chip-dot" />}
              {chip.topic}
            </button>
          ))}
        </div>

        {recent.length > 0 && (
          <div className="recent">
            <span className="recent-label">最近看过</span>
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

        <div className="landing-notes">
          <div>
            <strong>十年真实语料</strong>
            <span>知乎搜索 + 全网搜索，带时间、赞数与作者</span>
          </div>
          <div>
            <strong>直答提炼，不是瞎猜</strong>
            <span>每一条主张都挂在可点击的原文上</span>
          </div>
          <div>
            <strong>看得见的共识迁移</strong>
            <span>年轮越靠外越新，缺口处标着年份</span>
          </div>
        </div>
      </div>

      {loading && (
        <div className="loading-veil" role="status" aria-live="polite">
          <div className="loading-card">
            <div className="loading-ring" aria-hidden="true">
              <svg viewBox="0 0 120 120">
                {Array.from({ length: 5 }).map((_, index) => (
                  <circle
                    key={index}
                    cx={60}
                    cy={60}
                    r={22 + index * 8}
                    fill="none"
                    stroke="rgba(232,176,75,0.65)"
                    strokeWidth={2}
                    strokeDasharray={`${20 + index * 6} ${120}`}
                    className="spin"
                    style={{ animationDelay: `${index * 0.18}s`, transformOrigin: "60px 60px" }}
                  />
                ))}
              </svg>
            </div>
            <div className="loading-copy">
              <h3>正在切开盘面，数一数年轮</h3>
              <ul>
                {(progress.length ? progress : PROGRESS_FALLBACK).map((line, index) => (
                  <li key={`${line}-${index}`}>
                    <i />
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      <div className="landing-foot">
        <span>{dataSource === "mock" ? "演示样本模式 · 配置 Access Secret 后接入真实接口" : "真实接口 · 知乎开放平台"}</span>
        <span>知乎黑客松 S3 · 湾区共创季</span>
      </div>
    </section>
  );
}
