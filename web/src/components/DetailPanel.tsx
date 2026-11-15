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

/** 面板顶部的十年共识度走势：一眼看到「现在这一年在整条曲线上的位置」 */
function ConsensusSpark({ years, currentYear }: { years: YearRing[]; currentYear: number }) {
  const width = 340;
  const height = 54;
  const padX = 6;
  const padY = 7;
  if (years.length < 2) return null;

  const points = years.map((year, index) => ({
    x: padX + (index * (width - padX * 2)) / (years.length - 1),
    y: height - padY - (Math.max(0, Math.min(100, year.consensus)) / 100) * (height - padY * 2),
    year: year.year,
    consensus: year.consensus,
    turning: year.isTurningPoint
  }));
  const line = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" ");
  const area = `${line} L ${points[points.length - 1].x.toFixed(1)} ${height - padY} L ${points[0].x.toFixed(1)} ${
    height - padY
  } Z`;
  const active = points.find((point) => point.year === currentYear) ?? points[points.length - 1];

  return (
    <div className="spark">
      <div className="spark-head">
        <span>十年共识度</span>
        <span className="spark-value">
          {years[0].year}—{years[years.length - 1].year} · 当前 {active.consensus}
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="十年共识度走势">
        <defs>
          <linearGradient id="spark-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(232,176,75,0.38)" />
            <stop offset="100%" stopColor="rgba(232,176,75,0)" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#spark-fill)" />
        <path d={line} fill="none" stroke="rgba(232,176,75,0.75)" strokeWidth={1.4} strokeLinejoin="round" />
        <line
          x1={active.x}
          y1={padY - 3}
          x2={active.x}
          y2={height - padY}
          stroke="rgba(232,176,75,0.35)"
          strokeWidth={1}
          strokeDasharray="2 3"
        />
        {points.map((point) => (
          <circle
            key={point.year}
            cx={point.x}
            cy={point.y}
            r={point.year === active.year ? 3.2 : point.turning ? 2.2 : 1.6}
            fill={point.year === active.year ? "#F5D791" : point.turning ? "#4CC3FF" : "rgba(232,176,75,0.55)"}
          />
        ))}
      </svg>
      <div className="spark-axis">
        <span>{years[0].year}</span>
        <span>{years[years.length - 1].year}</span>
      </div>
    </div>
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

      <ConsensusSpark years={result.years} currentYear={year.year} />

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
