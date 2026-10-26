"use client";

import { useId, useMemo } from "react";

/**
 * Lightweight, dependency-free SVG charts for the Reports section.
 * Colourful, responsive and print/tooltip friendly — no extra chart library.
 */

export const CHART_PALETTE = [
  "#a8823b",
  "#c2660a",
  "#15803d",
  "#1d4ed8",
  "#7e22ce",
  "#d1342e",
  "#0e7490",
  "#b45309",
] as const;

export type ChartDatum = { label: string; value: number; color?: string };

function colorFor(index: number, explicit?: string) {
  return explicit ?? CHART_PALETTE[index % CHART_PALETTE.length];
}

function niceMax(value: number) {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const scaled = value / magnitude;
  const step = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10;
  return step * magnitude;
}

/* ------------------------------------------------------------------ */
/* Area / line trend                                                    */
/* ------------------------------------------------------------------ */

export function AreaTrendChart({
  data,
  height = 220,
  color = "#a8823b",
  formatValue = (v) => String(v),
  xLabelEvery = 1,
}: {
  data: ChartDatum[];
  height?: number;
  color?: string;
  formatValue?: (value: number) => string;
  xLabelEvery?: number;
}) {
  const gradientId = useId();
  const width = 720;
  const padX = 16;
  const padTop = 18;
  const padBottom = 26;

  const points = useMemo(() => {
    if (data.length === 0) return [];
    const max = niceMax(Math.max(...data.map((d) => d.value)));
    const innerW = width - padX * 2;
    const innerH = height - padTop - padBottom;
    const stepX = data.length > 1 ? innerW / (data.length - 1) : 0;
    return data.map((d, i) => {
      const x = padX + i * stepX;
      const ratio = max > 0 ? d.value / max : 0;
      const y = padTop + innerH - ratio * innerH;
      return { x, y, ...d };
    });
  }, [data, height]);

  const linePath = useMemo(() => {
    if (points.length === 0) return "";
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
    return points
      .map((p, i) => {
        if (i === 0) return `M ${p.x} ${p.y}`;
        const prev = points[i - 1];
        const cx = (prev.x + p.x) / 2;
        return `C ${cx} ${prev.y} ${cx} ${p.y} ${p.x} ${p.y}`;
      })
      .join(" ");
  }, [points]);

  const areaPath = useMemo(() => {
    if (points.length === 0) return "";
    const baseY = height - padBottom;
    return `${linePath} L ${points[points.length - 1].x} ${baseY} L ${points[0].x} ${baseY} Z`;
  }, [linePath, points, height]);

  if (data.length === 0) {
    return <EmptyChart label="No trend data for this period." />;
  }

  const max = niceMax(Math.max(...data.map((d) => d.value)));

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full"
        style={{ height }}
        role="img"
        aria-label="Trend chart"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => {
          const y = padTop + (height - padTop - padBottom) * f;
          return (
            <line
              key={f}
              x1={padX}
              x2={width - padX}
              y1={y}
              y2={y}
              stroke="var(--border)"
              strokeWidth="1"
              strokeDasharray="3 4"
            />
          );
        })}
        <path d={areaPath} fill={`url(#${gradientId})`} />
        <path
          d={linePath}
          fill="none"
          stroke={color}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {points.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r="3" fill="var(--bg-card)" stroke={color} strokeWidth="2">
            <title>{`${p.label} — ${formatValue(p.value)}`}</title>
          </circle>
        ))}
      </svg>
      <div className="mt-1 flex justify-between text-[10px] text-[var(--text-dim)]">
        {data.map((d, i) =>
          i % xLabelEvery === 0 || i === data.length - 1 ? (
            <span key={i} className="min-w-0 truncate px-0.5">
              {d.label}
            </span>
          ) : (
            <span key={i} className="w-0 overflow-hidden" />
          )
        )}
      </div>
      <div className="mt-1 text-right text-[10px] text-[var(--text-dim)]">Peak {formatValue(max)}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Vertical bar chart                                                   */
/* ------------------------------------------------------------------ */

export function BarChart({
  data,
  height = 220,
  formatValue = (v) => String(v),
  showValues = true,
}: {
  data: ChartDatum[];
  height?: number;
  formatValue?: (value: number) => string;
  showValues?: boolean;
}) {
  const max = data.length ? Math.max(...data.map((d) => d.value)) : 0;
  if (data.length === 0) return <EmptyChart label="No data for this period." />;

  return (
    <div className="w-full">
      <div className="flex items-end gap-2" style={{ height }}>
        {data.map((d, i) => {
          const pct = max > 0 ? Math.max(2, (d.value / max) * 100) : 0;
          const color = colorFor(i, d.color);
          return (
            <div key={i} className="group flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
              {showValues && (
                <span className="text-[10px] font-semibold tabular-nums text-[var(--text-muted)] opacity-0 transition group-hover:opacity-100">
                  {formatValue(d.value)}
                </span>
              )}
              <div
                className="w-full rounded-t-lg transition-all duration-300 group-hover:brightness-110"
                style={{
                  height: `${pct}%`,
                  background: `linear-gradient(180deg, ${color}, ${color}cc)`,
                  boxShadow: `0 2px 8px ${color}33`,
                }}
                title={`${d.label} — ${formatValue(d.value)}`}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex gap-2 border-t border-[var(--border)] pt-2">
        {data.map((d, i) => (
          <span key={i} className="min-w-0 flex-1 truncate text-center text-[10px] text-[var(--text-dim)]">
            {d.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Donut / pie chart                                                    */
/* ------------------------------------------------------------------ */

export function DonutChart({
  data,
  size = 190,
  thickness = 26,
  centerLabel,
  centerValue,
  formatValue = (v) => String(v),
}: {
  data: ChartDatum[];
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerValue?: string;
  formatValue?: (value: number) => string;
}) {
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  const total = data.reduce((s, d) => s + d.value, 0);

  const segments = useMemo(() => {
    const positive = data.filter((d) => d.value > 0);
    const offsets: number[] = [];
    let acc = 0;
    for (const d of positive) {
      offsets.push(acc);
      acc += total > 0 ? (d.value / total) * circumference : 0;
    }
    return positive.map((d, i) => ({
      d,
      i,
      offset: offsets[i],
      length: total > 0 ? (d.value / total) * circumference : 0,
      color: colorFor(i, d.color),
    }));
  }, [data, total, circumference]);

  if (data.length === 0 || total === 0) return <EmptyChart label="No breakdown to display." />;

  return (
    <div className="flex flex-wrap items-center gap-6">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Distribution chart">
          <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="var(--bg-soft)"
              strokeWidth={thickness}
            />
            {segments.map((seg) => (
              <circle
                key={seg.i}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={thickness}
                strokeDasharray={`${seg.length} ${circumference - seg.length}`}
                strokeDashoffset={-seg.offset}
                strokeLinecap="butt"
                className="transition-all duration-500"
              >
                <title>{`${seg.d.label} — ${formatValue(seg.d.value)}`}</title>
              </circle>
            ))}
          </g>
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-display text-2xl font-bold tabular-nums text-[var(--text)]">
            {centerValue ?? formatValue(total)}
          </span>
          {centerLabel && (
            <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">{centerLabel}</span>
          )}
        </div>
      </div>
      <ul className="min-w-0 flex-1 space-y-2">
        {segments.map((seg) => {
          const pct = total > 0 ? (seg.d.value / total) * 100 : 0;
          return (
            <li key={seg.i} className="flex items-center gap-2 text-sm">
              <span
                className="h-3 w-3 shrink-0 rounded-full"
                style={{ background: seg.color }}
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate text-[var(--text-muted)]">{seg.d.label}</span>
              <span className="shrink-0 font-semibold tabular-nums text-[var(--text)]">
                {formatValue(seg.d.value)}
              </span>
              <span className="w-12 shrink-0 text-right text-xs tabular-nums text-[var(--text-dim)]">
                {pct.toFixed(1)}%
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Horizontal bars                                                      */
/* ------------------------------------------------------------------ */

export function HBarChart({
  data,
  formatValue = (v) => String(v),
  max: explicitMax,
}: {
  data: ChartDatum[];
  formatValue?: (value: number) => string;
  max?: number;
}) {
  const max = explicitMax ?? (data.length ? Math.max(...data.map((d) => d.value)) : 0);
  if (data.length === 0) return <EmptyChart label="No data for this period." />;
  return (
    <ul className="space-y-3">
      {data.map((d, i) => {
        const pct = max > 0 ? Math.max(2, (d.value / max) * 100) : 0;
        const color = colorFor(i, d.color);
        return (
          <li key={i}>
            <div className="mb-1 flex items-center justify-between gap-3 text-xs">
              <span className="min-w-0 truncate text-[var(--text-muted)]">
                {i + 1}. {d.label}
              </span>
              <span className="shrink-0 font-semibold tabular-nums text-[var(--text)]">
                {formatValue(d.value)}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-[var(--bg-soft)]">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${pct}%`,
                  background: `linear-gradient(90deg, ${color}, ${color}bb)`,
                }}
                title={`${d.label} — ${formatValue(d.value)}`}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function EmptyChart({ label }: { label: string }) {
  return (
    <p className="rounded-xl border border-dashed border-[var(--border)] px-3 py-10 text-center text-sm text-[var(--text-muted)]">
      {label}
    </p>
  );
}
