import { useMemo, useState } from "react";
import type { CSSProperties } from "react";
import type { RingResult } from "../types";

const SIZE = 660;
const CX = 396;
const CY = 330;
const R0 = 100;
const MAX_R = 268;
const RULER_X = 112;

function polar(radius: number, degrees: number) {
  const radians = ((degrees - 90) * Math.PI) / 180;
  return { x: CX + radius * Math.cos(radians), y: CY + radius * Math.sin(radians) };
}

function arcPath(radius: number, startDeg: number, endDeg: number) {
  const start = polar(radius, startDeg);
  const end = polar(radius, endDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

type Props = {
  result: RingResult;
  selectedYear: number | null;
  selectedStance: string | null;
  onSelect: (year: number, stanceKey?: string) => void;
};

export default function RingChart({ result, selectedYear, selectedStance, onSelect }: Props) {
  const [hoverYear, setHoverYear] = useState<number | null>(null);

  const years = result.years;
  const step = years.length > 1 ? (MAX_R - R0) / (years.length - 1) : 0;
  const thickness = Math.max(7, Math.min(19, step * 0.66));
  const radiusOf = (index: number) => R0 + index * step;
  const activeYear = hoverYear ?? selectedYear;

  const geometry = useMemo(
    () =>
      years.map((year, index) => {
        const radius = radiusOf(index);
        let cursor = 1.6;
        const sweep = 356.8;
        const arcs = year.stances.map((stance) => {
          const span = Math.max(stance.share * sweep, 0.6);
          const start = cursor;
          const end = Math.min(cursor + span - 0.7, 358.4);
          cursor += span;
          return { stance, start, end };
        });
        return { year, radius, arcs, index };
      }),
    [years, step]
  );

  const selected = years.find((year) => year.year === selectedYear) ?? null;
  const readout = years.find((year) => year.year === (hoverYear ?? selectedYear)) ?? null;

  return (
    <div className="ring-chart">
      <svg key={result.topic} viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={`${result.topic} 的观点年轮`}>
        <defs>
          <filter id="ring-glow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <radialGradient id="core-fade">
            <stop offset="0%" stopColor="rgba(232,176,75,0.16)" />
            <stop offset="100%" stopColor="rgba(232,176,75,0)" />
          </radialGradient>
        </defs>

        <circle cx={CX} cy={CY} r={MAX_R + 22} fill="url(#core-fade)" opacity={0.6} />

        {/* 左侧标尺：像看树的横截面一样读年份 */}
        <g className="ruler">
          <line
            x1={RULER_X}
            y1={CY - MAX_R}
            x2={RULER_X}
            y2={CY - R0}
            stroke="rgba(255,255,255,0.1)"
            strokeWidth={1}
          />
          {geometry.map(({ year, radius }) => {
            const isSelected = selectedYear === year.year;
            return (
              <g key={year.year}>
                <line
                  x1={RULER_X}
                  y1={CY - radius}
                  x2={RULER_X + 8}
                  y2={CY - radius}
                  stroke={isSelected ? "rgba(232,176,75,0.85)" : "rgba(255,255,255,0.16)"}
                  strokeWidth={1}
                />
                <text
                  x={RULER_X - 7}
                  y={CY - radius}
                  textAnchor="end"
                  dominantBaseline="middle"
                  className={`ring-year${isSelected ? " is-selected" : ""}${year.isTurningPoint ? " is-turning" : ""}`}
                  onClick={() => onSelect(year.year)}
                >
                  {year.year}
                </text>
              </g>
            );
          })}
        </g>

        {geometry.map(({ year, radius, arcs, index }) => {
          const isActive = activeYear === year.year;
          const isSelected = selectedYear === year.year;
          return (
            <g
              key={year.year}
              className={`ring-group${isActive ? " is-active" : ""}${isSelected ? " is-selected" : ""}`}
              onMouseEnter={() => setHoverYear(year.year)}
              onMouseLeave={() => setHoverYear(null)}
              onClick={() => onSelect(year.year)}
              tabIndex={0}
              role="button"
              aria-label={`${year.year} 年：${year.headline}，共识度 ${year.consensus}，${year.stances.length} 个阵营`}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(year.year);
                }
              }}
            >
              <circle
                cx={CX}
                cy={CY}
                r={radius}
                fill="none"
                stroke="rgba(255,255,255,0.045)"
                strokeWidth={thickness}
                className="ring-track"
              />
              {arcs.map(({ stance, start, end }) => {
                const dimmed = selectedStance && selectedStance !== stance.key && isSelected;
                return (
                  <path
                    key={stance.key + start}
                    d={arcPath(radius, start, end)}
                    className="ring-arc"
                    stroke={stance.color}
                    strokeWidth={isSelected ? thickness + 2.5 : thickness}
                    strokeOpacity={dimmed ? 0.14 : isActive ? 0.98 : 0.62}
                    onMouseEnter={(event) => {
                      event.stopPropagation();
                      setHoverYear(year.year);
                    }}
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelect(year.year, stance.key);
                    }}
                    pathLength={1}
                    style={
                      {
                        "--delay": `${index * 38}ms`,
                        filter: isSelected ? "url(#ring-glow)" : undefined
                      } as CSSProperties
                    }
                  />
                );
              })}
            </g>
          );
        })}

        <circle cx={CX} cy={CY} r={R0 - 24} fill="rgba(8,9,12,0.78)" stroke="rgba(255,255,255,0.07)" />
        <text x={CX} y={CY - 32} textAnchor="middle" className="core-label">
          {result.fromYear} — {result.toYear}
        </text>
        <text x={CX} y={CY + 8} textAnchor="middle" className="core-year">
          {selected?.year ?? "—"}
        </text>
        <text x={CX} y={CY + 30} textAnchor="middle" className="core-caption">
          共识度 {selected?.consensus ?? "—"}
        </text>
        <text x={CX} y={CY + 48} textAnchor="middle" className="core-caption dim">
          {selected?.stances?.length ?? 0} 个阵营 · {selected?.count ?? 0} 条内容
        </text>
      </svg>

      <div className="ring-readout">
        {readout ? (
          <>
            <span className="readout-year">{readout.year}</span>
            <span className="readout-headline">{readout.headline}</span>
          </>
        ) : (
          <span className="readout-headline dim">悬停任意一圈查看那一年的主流答案</span>
        )}
      </div>
    </div>
  );
}
