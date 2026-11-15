import type { Evidence, RingResult, YearRing } from "../types";

type Props = {
  result: RingResult;
  year: YearRing;
  index: number;
  selectedStance: string | null;
  onSelectStance: (key: string | null) => void;
  onOpenDuel: () => void;
};

function EvidenceCard({ item }: { item: Evidence }) {
  return (
    <a className="evidence-card" href={item.url} target="_blank" rel="noreferrer noopener">
      <div className="evidence-meta">
        <span className={`evidence-source ${item.source}`}>{item.source === "zhihu" ? "知乎" : "全网"}</span>
        {item.author && <span>{item.author}</span>}
        <span>{item.votes.toLocaleString()} 赞同</span>
      </div>
      <div className="evidence-title">{item.title || "（无标题）"}</div>
      <p className="evidence-excerpt">{item.excerpt}</p>
    </a>
  );
}

export default function DetailPanel({ result, year, index, selectedStance, onSelectStance, onOpenDuel }: Props) {
  const evidence = selectedStance
    ? year.stances.find((stance) => stance.key === selectedStance)?.evidence ?? []
    : null;

  return (
    <div className="detail-panel">
      <div className="detail-head">
        <div className="detail-kicker">
          <span>第 {index + 1} 圈</span>
          <span className="dot" />
          <span>{year.year}</span>
          <span className="dot" />
          <span>{year.count} 条内容</span>
          {year.generatedBy === "zhida" && <em className="ai-tag">直答提炼</em>}
        </div>
        <h2 className="detail-headline">{year.headline}</h2>
        <p className="detail-dominant">{year.dominant}</p>
        {(year.shift || year.isTurningPoint) && (
          <div className="detail-shift">
            <span className="shift-mark" aria-hidden="true" />
            <span>{year.isTurningPoint ? `转折年 · ${year.shift || "共识发生明显迁移"}` : year.shift}</span>
          </div>
        )}
      </div>

      <div className="consensus">
        <div className="consensus-head">
          <span>当年共识度</span>
          <strong>{year.consensus}</strong>
        </div>
        <div className="consensus-track">
          <div className="consensus-fill" style={{ width: `${year.consensus}%` }} />
          <span className="consensus-mid" />
        </div>
        <p className="consensus-note">
          {year.count} 条内容 · 平均 {year.avgVotes.toLocaleString()} 赞同 · {year.stances.length} 个阵营
        </p>
      </div>

      <div className="stances">
        <div className="section-label">观点阵营</div>
        {year.stances.map((stance) => {
          const active = selectedStance === stance.key;
          const dim = selectedStance && !active;
          return (
            <button
              key={stance.key}
              type="button"
              className={`stance-row${active ? " is-active" : ""}${dim ? " is-dim" : ""}`}
              onClick={() => onSelectStance(active ? null : stance.key)}
            >
              <span className="stance-swatch" style={{ background: stance.color }} />
              <span className="stance-label">{stance.label}</span>
              <span className="stance-bar">
                <i style={{ width: `${Math.max(stance.share * 100, 3)}%`, background: stance.color }} />
              </span>
              <span className="stance-share">{Math.round(stance.share * 100)}%</span>
            </button>
          );
        })}
      </div>

      <div className="evidence-block">
        <div className="section-label">
          {evidence ? `「${year.stances.find((s) => s.key === selectedStance)?.label}」的代表回答` : "当年最被认可的回答"}
          {selectedStance && (
            <button type="button" className="text-button" onClick={() => onSelectStance(null)}>
              查看全部
            </button>
          )}
        </div>
        <div className="evidence-list">
          {(evidence ?? result.evidence.filter((item) => year.stances.some((s) => s.evidence.some((e) => e.id === item.id))).slice(0, 4)).map(
            (item) => (
              <EvidenceCard key={item.id + item.url} item={item} />
            )
          )}
        </div>
      </div>

      <div className="detail-actions">
        <button type="button" className="button button-primary" onClick={onOpenDuel}>
          让 {result.fromYear} 年与 {result.toYear} 年对质
        </button>
      </div>
    </div>
  );
}
