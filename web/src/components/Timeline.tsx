import type { RingResult } from "../types";

type Props = {
  result: RingResult;
  selectedYear: number | null;
  onSelect: (year: number) => void;
};

export default function Timeline({ result, selectedYear, onSelect }: Props) {
  const years = result.years;
  return (
    <div className="timeline">
      <div className="timeline-head">
        <span className="section-label">共识度时间轴</span>
        <span className="timeline-legend">
          <i className="legend-dot" /> 转折年
        </span>
      </div>
      <div className="timeline-bars">
        {years.map((year) => {
          const active = selectedYear === year.year;
          const height = 26 + (year.consensus / 100) * 46;
          return (
            <button
              key={year.year}
              type="button"
              className={`timeline-col${active ? " is-active" : ""}`}
              onClick={() => onSelect(year.year)}
              title={`${year.year} · 共识度 ${year.consensus} · ${year.headline}`}
            >
              <span className={`timeline-bar${year.isTurningPoint ? " is-turning" : ""}`} style={{ height }} />
              {year.isTurningPoint && <span className="timeline-mark" />}
              <span className="timeline-year">{year.year}</span>
            </button>
          );
        })}
      </div>
      <p className="timeline-summary">{result.summary}</p>
      {result.turningPoints.length > 0 && (
        <ul className="turning-list">
          {result.turningPoints.map((point) => (
            <li key={point.year}>
              <button type="button" onClick={() => onSelect(point.year)}>
                <strong>{point.year}</strong>
                <span>{point.note}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
