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
  const safeHref = /^https?:\/\//i.test(item.url) ? item.url : undefined;
  return (
    <a className="evidence-card" href={safeHref} target="_blank" rel="noreferrer noopener">
      <span className="evidence-title">{item.title || "（无标题）"}</span>
      <span className="evidence-meta">
        {item.author || "知乎用户"}
        {item.votes > 0 && ` · ${item.votes.toLocaleString()} 赞同`}
      </span>
    </a>
  );
}

/** 十年共识度走势：只留曲线，不放刻度与说明 */
function ConsensusSpark({ years, currentYear }: { years: YearRing[]; currentYear: number }) {
  const width = 340;
  const height = 58;
  const padX = 6;
  const padY = 8;
  if (years.length < 2) return null;

  const points = years.map((year, index) => ({
    x: padX + (index * (width - padX * 2)) / (years.length - 1),
    y: height - padY - (Math.max(0, Math.min(100, year.consensus)) / 100) * (height - padY * 2),
    year: year.year,
    turning: year.isTurningPoint
  }));
  const line = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" ");
  const area = `${line} L ${points[points.length - 1].x.toFixed(1)} ${height - padY} L ${points[0].x.toFixed(1)} ${
    height - padY
  } Z`;
  const active = points.find((point) => point.year === currentYear) ?? points[points.length - 1];

  return (
    <svg className="spark" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="十年共识度走势">
      <defs>
        <linearGradient id="spark-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgba(232,176,75,0.32)" />
          <stop offset="100%" stopColor="rgba(232,176,75,0)" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#spark-fill)" />
      <path d={line} fill="none" stroke="rgba(232,176,75,0.7)" strokeWidth={1.4} strokeLinejoin="round" />
      <line
        x1={active.x}
        y1={padY - 4}
        x2={active.x}
        y2={height - padY}
        stroke="rgba(232,176,75,0.3)"
        strokeWidth={1}
        strokeDasharray="2 3"
      />
      {points.map((point) => (
        <circle
          key={point.year}
          cx={point.x}
          cy={point.y}
          r={point.year === active.year ? 3.4 : point.turning ? 2.2 : 1.5}
          fill={point.year === active.year ? "#F5D791" : point.turning ? "#4CC3FF" : "rgba(232,176,75,0.5)"}
        />
      ))}
    </svg>
  );
}

export default function DetailPanel({ result, year, selectedStance, onSelectStance, onOpenDuel }: Props) {
  const evidence = (
    selectedStance
      ? year.stances.find((stance) => stance.key === selectedStance)?.evidence ?? []
      : year.stances.flatMap((stance) => stance.evidence)
  )
    .slice()
    .sort((a, b) => b.votes - a.votes || b.authority - a.authority)
    .filter((item, index, list) => list.findIndex((entry) => entry.title === item.title) === index)
    .slice(0, 3);

  return (
    <div className="detail-panel">
      <ConsensusSpark years={result.years} currentYear={year.year} />

      <div key={year.year} className="detail-fade">
        <h2 className="detail-headline">{year.headline}</h2>
        <p className="detail-dominant">{year.dominant}</p>
        {year.shift && <p className="detail-shift">{year.shift}</p>}

        <div className="stances">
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
                <span className="stance-swatch" style={{ background: `var(--stance-${stance.key})` }} />
                <span className="stance-label">{stance.label}</span>
                <span className="stance-bar">
                  <i style={{ width: `${Math.max(stance.share * 100, 3)}%`, background: `var(--stance-${stance.key})` }} />
                </span>
                <span className="stance-share">{Math.round(stance.share * 100)}</span>
              </button>
            );
          })}
        </div>

        <div className="evidence-list">
          {evidence.length === 0 ? (
            <p className="evidence-empty">
              {selectedStance ? "这个阵营在这一年没有留下可点开的原文" : "这一年没有抓到可点开的原文"}
            </p>
          ) : (
            evidence.map((item) => <EvidenceCard key={item.id + item.url} item={item} />)
          )}
        </div>
      </div>

      {result.years.length >= 2 && (
        <button type="button" className="duel-cta" onClick={onOpenDuel}>
          跨时空对质
          <span aria-hidden="true">→</span>
        </button>
      )}
    </div>
  );
}
