import { useState } from "react";
import type { Advice } from "../types";

type Props = {
  advice?: Advice | null;
  /** 决策卡里「看哪一年」的提示，点年份时直接跳到那一圈 */
  onJumpYear?: (year: number) => void;
};

/**
 * 决策卡：年轮讲完「变了什么」，这里回答「这件事今天还怎么用」。
 *
 * 形态上刻意做成页面底部的一条常驻横条：不抢年轮的视觉中心，但始终在场，
 * 点开才展开三段（已经过期的 / 依然成立的 / 今天的分歧），再给一句行动提示。
 * 结论全部来自年轮数据本身，标注是「知乎直答生成」还是「规则生成」，不装作用户看不见的来源。
 */
export default function VerdictBar({ advice, onJumpYear }: Props) {
  // 深链 `?verdict=open` 直接展开：演示与分享时可以把人送到「所以今年怎么用」这一段
  const [open, setOpen] = useState(
    () => new URLSearchParams(window.location.search).get("verdict") === "open"
  );
  if (!advice) return null;

  const teaser = advice.move || advice.tension;
  const basis = advice.basis;
  // 优先跳到「不是最后一年」的转折年：用户此刻往往正停在最新一年，跳过去看不出变化
  const turningYears = basis?.turningPoints ?? [];
  const earlierTurning = turningYears.filter((year) => year < (basis?.toYear ?? 0));
  const jumpYear = earlierTurning.length ? earlierTurning[earlierTurning.length - 1] : turningYears[turningYears.length - 1];

  return (
    <>
      {open && <button type="button" className="verdict-scrim" aria-label="收起决策卡" onClick={() => setOpen(false)} />}

      <section className={`verdict${open ? " is-open" : ""}`} aria-label="决策卡">
        <div className="verdict-inner">
          <button type="button" className="verdict-bar" aria-expanded={open} onClick={() => setOpen((previous) => !previous)}>
            <span className="verdict-tag">决策卡</span>
            <span className="verdict-teaser">{teaser}</span>
            <span className="verdict-more">
              {open ? "收起" : `展开 ${advice.expired.length + advice.stillTrue.length + 1} 条判断`}
              <i aria-hidden="true" className="verdict-chevron" />
            </span>
          </button>

          {open && (
            <div className="verdict-body" role="region" aria-label="决策卡详情">
              <header className="verdict-head">
                <div>
                  <span className="verdict-eyebrow">
                    决策卡 · {advice.generatedBy === "zhida" ? "知乎直答生成" : "规则生成"}
                    {basis ? ` · ${basis.fromYear}—${basis.toYear} · ${basis.years} 圈` : ""}
                  </span>
                  <h2 className="verdict-question">{advice.question}</h2>
                </div>
                <button type="button" className="verdict-close" onClick={() => setOpen(false)} aria-label="收起决策卡">
                  ✕
                </button>
              </header>

              <div className="verdict-grid">
                <article className="verdict-col is-expired">
                  <h3>
                    <span className="verdict-mark" aria-hidden="true">
                      ✕
                    </span>
                    已经不成立的
                  </h3>
                  {advice.expired.length === 0 ? (
                    <p className="verdict-empty">这十年里没有哪条主流论据彻底退场，变化发生在份额而不是有无。</p>
                  ) : (
                    <ul>
                      {advice.expired.map((item, index) => (
                        <li key={`expired-${index}`}>
                          <b>{item.text}</b>
                          {item.note && <span>{item.note}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </article>

                <article className="verdict-col is-still">
                  <h3>
                    <span className="verdict-mark" aria-hidden="true">
                      ✓
                    </span>
                    依然成立的
                  </h3>
                  {advice.stillTrue.length === 0 ? (
                    <p className="verdict-empty">没有哪一条主张从头到尾都在场——这个话题的答案一直是换人作答。</p>
                  ) : (
                    <ul>
                      {advice.stillTrue.map((item, index) => (
                        <li key={`still-${index}`}>
                          <b>{item.text}</b>
                          {item.note && <span>{item.note}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </article>

                <article className="verdict-col is-fork">
                  <h3>
                    <span className="verdict-mark" aria-hidden="true">
                      ⇄
                    </span>
                    今天真正的分歧
                  </h3>
                  <p className="verdict-tension">{advice.tension || "这一年没有形成明确的分歧线。"}</p>
                  {Number.isFinite(jumpYear) ? (
                    <button
                      type="button"
                      className="verdict-jump"
                      onClick={() => {
                        onJumpYear?.(jumpYear);
                        setOpen(false);
                      }}
                    >
                      跳到转折年 {jumpYear} →
                    </button>
                  ) : null}
                </article>
              </div>

              {advice.move && (
                <p className="verdict-move">
                  <span>所以</span>
                  {advice.move}
                </p>
              )}
            </div>
          )}
        </div>
      </section>
    </>
  );
}
