import { useEffect, useState } from "react";
import { fetchDuel } from "../api";
import type { DuelResult, YearRing } from "../types";

type Props = {
  open: boolean;
  topic: string;
  personal?: boolean;
  years: YearRing[];
  initialA: number;
  initialB: number;
  onClose: () => void;
};

export default function DuelModal({ open, topic, personal = false, years, initialA, initialB, onClose }: Props) {
  const [yearA, setYearA] = useState(initialA);
  const [yearB, setYearB] = useState(initialB);
  const [data, setData] = useState<DuelResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setYearA(initialA);
    setYearB(initialB);
  }, [open, initialA, initialB]);

  useEffect(() => {
    if (!open) return;
    if (!years.some((year) => year.year === yearA) || !years.some((year) => year.year === yearB) || yearA === yearB) {
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);
    fetchDuel(topic, yearA, yearB, { personal })
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, topic, personal, yearA, yearB, years]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const ringA = years.find((year) => year.year === yearA);
  const ringB = years.find((year) => year.year === yearB);

  return (
    <div className="duel-overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label="跨时空对质">
      <div className="duel-panel" onClick={(event) => event.stopPropagation()}>
        <header className="duel-head">
          <div>
            <span className="duel-kicker">TIME DUEL · 跨时空对质</span>
            <h2>「{topic}」</h2>
          </div>
          <div className="duel-controls">
            <label>
              <span>A</span>
              <select value={yearA} onChange={(event) => setYearA(Number(event.target.value))}>
                {years.map((year) => (
                  <option key={year.year} value={year.year} disabled={year.year === yearB}>
                    {year.year}
                  </option>
                ))}
              </select>
            </label>
            <span className="duel-vs">VS</span>
            <label>
              <span>B</span>
              <select value={yearB} onChange={(event) => setYearB(Number(event.target.value))}>
                {years.map((year) => (
                  <option key={year.year} value={year.year} disabled={year.year === yearA}>
                    {year.year}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="duel-close" onClick={onClose} aria-label="关闭">
              ✕
            </button>
          </div>
        </header>

        <div className="duel-body">
          {loading && (
            <div className="duel-loading">
              <div className="duel-typing">
                <i />
                <i />
                <i />
              </div>
              <p>正在让两个年份的知乎分别作答…</p>
            </div>
          )}

          {error && <div className="duel-error">{error}</div>}

          {data && !loading && (
            <>
              <div className="duel-columns">
                <article className="duel-col a">
                  <div className="duel-year">
                    <strong>{yearA}</strong>
                    <span>{ringA?.headline}</span>
                  </div>
                  <span className="duel-source">基于 {yearA} 年的真实回答</span>
                  <p className="duel-answer">{data.a}</p>
                </article>
                <div className="duel-divider" aria-hidden="true">
                  <span className="duel-vs-mark">VS</span>
                </div>
                <article className="duel-col b">
                  <div className="duel-year">
                    <strong>{yearB}</strong>
                    <span>{ringB?.headline}</span>
                  </div>
                  <span className="duel-source">基于 {yearB} 年的真实回答</span>
                  <p className="duel-answer">{data.b}</p>
                </article>
              </div>

              <footer className="duel-foot">
                <p className="duel-changed">{data.whatChanged}</p>
                <div className="duel-closing">
                  <span className="duel-closing-label">一句话总结</span>
                  <p className="duel-oneline">{data.oneLine}</p>
                </div>
                <span className="duel-by">
                  {data.generatedBy === "zhida" ? "由知乎直答基于两年真实回答生成" : "演示样本 · 按年轮摘要生成"}
                </span>
              </footer>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
