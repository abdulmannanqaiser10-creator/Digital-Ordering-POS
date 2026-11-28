"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

/**
 * Lightweight, dependency-free SVG charts for the Reports section.
 * Every chart measures its own container, so bars, arcs and labels stay
 * readable from a phone up to a wide desktop, and every value is reachable
 * by hover, tap or keyboard.
 */

export const CHART_PALETTE = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
  "var(--gold-dim)",
  "var(--champagne)",
] as const;

export type ChartDatum = { label: string; value: number; color?: string; compareValue?: number };

type TipContent = {
  title: string;
  value: string;
  note?: string;
  /** Extra labelled rows, used by the grouped (two-series) bar chart. */
  rows?: { label: string; value: string; color?: string }[];
};
type TipState = TipContent & { x: number; y: number };

/* ------------------------------------------------------------------ */
/* Shared helpers                                                       */
/* ------------------------------------------------------------------ */

function colorFor(index: number, explicit?: string) {
  return explicit ?? CHART_PALETTE[index % CHART_PALETTE.length];
}

function trim(n: number) {
  return Math.round(n * 1e6) / 1e6;
}

/** Compact axis text — keeps four-figure rupee amounts from colliding. */
function shortNumber(value: number) {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${trim(value / 1_000_000)}M`;
  if (abs >= 1000) return `${trim(value / 1000)}k`;
  if (abs > 0 && abs < 1) return trim(value).toString();
  return String(Math.round(value));
}

/** Round axis bounds to a human step so gridlines land on clean numbers. */
function niceScale(max: number, min = 0, count = 4) {
  const span = Math.max(max - min, 1);
  const raw = span / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw || 1));
  const scaled = raw / magnitude;
  const step = (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 2.5 ? 2.5 : scaled <= 5 ? 5 : 10) * magnitude;
  let top = Math.ceil(max / step) * step;
  const bottom = Math.min(0, Math.floor(Math.min(min, 0) / step) * step);
  if (top === bottom) top = bottom + step;
  const ticks: number[] = [];
  for (let v = bottom; v <= top + step / 2; v += step) ticks.push(trim(v));
  return { top, bottom, ticks };
}

function truncate(label: string, bandWidth: number) {
  const room = Math.max(4, Math.floor(bandWidth / 5.6));
  return label.length > room ? `${label.slice(0, Math.max(2, room - 1))}…` : label;
}

/** Share of the series total, phrased identically in every tooltip. */
function shareNote(value: number, total: number, formatValue: (v: number) => string) {
  if (!total) return undefined;
  return `${((value / total) * 100).toFixed(1)}% · ${formatValue(total)} total`;
}

/**
 * Chart shell: container width in real pixels plus a tooltip anchored to the
 * pointer (hover, touch) or to a data point (keyboard).
 */
function useChartBox() {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const [tip, setTip] = useState<TipState | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    let frame = 0;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(() => {
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(measure);
        });
    if (observer) observer.observe(el);
    else window.addEventListener("resize", measure);
    return () => {
      if (observer) observer.disconnect();
      else window.removeEventListener("resize", measure);
      cancelAnimationFrame(frame);
    };
  }, []);

  const showAtEvent = useCallback((event: { clientX: number; clientY: number }, content: TipContent) => {
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect) return;
    setTip({ ...content, x: event.clientX - rect.left, y: event.clientY - rect.top });
  }, []);

  /** `x`/`y` are chart-local pixel coordinates, used when there is no pointer. */
  const showAtPoint = useCallback((x: number, y: number, content: TipContent) => {
    setTip({ ...content, x, y });
  }, []);

  const hide = useCallback(() => setTip(null), []);

  return { boxRef, width, tip, showAtEvent, showAtPoint, hide };
}

function ChartTooltip({ tip, width }: { tip: TipState | null; width: number }) {
  if (!tip) return null;
  const half = Math.min(78, width / 2);
  const left = Math.min(Math.max(tip.x, half), Math.max(half, width - half));
  const flipDown = tip.y < 62;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute z-20 transition-[left,top] duration-75 ease-out print:hidden"
      style={{
        left,
        top: flipDown ? tip.y + 14 : tip.y - 12,
        transform: `translate(-50%, ${flipDown ? "0" : "-100%"})`,
        maxWidth: Math.max(120, width - 8),
      }}
    >
      <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-card)]/95 px-2.5 py-1.5 text-[11px] leading-snug shadow-[0_10px_28px_rgba(0,0,0,0.18)] backdrop-blur-sm">
        <p className="max-w-[220px] truncate font-semibold text-[var(--text)]">{tip.title}</p>
        {tip.rows ? (
          <span className="mt-0.5 block space-y-0.5">
            {tip.rows.map((row) => (
              <span key={row.label} className="flex items-center justify-between gap-3 tabular-nums">
                <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
                  <i className="h-2 w-2 rounded-sm" style={{ background: row.color }} />
                  {row.label}
                </span>
                <b className="text-[var(--gold-bright)]">{row.value}</b>
              </span>
            ))}
          </span>
        ) : (
          <p className="font-semibold tabular-nums text-[var(--gold-bright)]">{tip.value}</p>
        )}
        {tip.note && <p className="tabular-nums text-[var(--text-dim)]">{tip.note}</p>}
      </div>
    </div>
  );
}

function EmptyChart({ label }: { label: string }) {
  return (
    <p className="rounded-xl border border-dashed border-[var(--border)] px-3 py-10 text-center text-sm text-[var(--text-muted)]">
      {label}
    </p>
  );
}

/* ------------------------------------------------------------------ */
/* Area / line trend                                                    */
/* ------------------------------------------------------------------ */

export function AreaTrendChart({
  data,
  height = 240,
  color = "var(--chart-1)",
  formatValue = (v) => String(v),
  xLabelEvery = 1,
}: {
  data: ChartDatum[];
  height?: number;
  color?: string;
  formatValue?: (value: number) => string;
  xLabelEvery?: number;
}) {
  const chart = useChartBox();
  const { boxRef, tip } = chart;
  const gradientId = useId();
  const [active, setActive] = useState<number | null>(null);

  const width = chart.width || 680;
  const padLeft = 46;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 30;

  const total = useMemo(() => data.reduce((sum, d) => sum + d.value, 0), [data]);
  const peak = data.length ? Math.max(...data.map((d) => d.value)) : 0;

  const geo = useMemo(() => {
    if (data.length === 0) return null;
    const innerW = Math.max(1, width - padLeft - padRight);
    const innerH = Math.max(1, height - padTop - padBottom);
    const { top, bottom, ticks } = niceScale(Math.max(0, ...data.map((d) => d.value)), Math.min(0, ...data.map((d) => d.value)));
    const span = top - bottom || 1;
    const yOf = (v: number) => padTop + innerH - ((v - bottom) / span) * innerH;
    const stepX = data.length > 1 ? innerW / (data.length - 1) : 0;
    const points = data.map((d, i) => ({ ...d, i, x: padLeft + i * stepX, y: yOf(d.value) }));
    const line = points.length === 1
      ? `M ${points[0].x} ${points[0].y}`
      : points
          .map((p, i) => {
            if (i === 0) return `M ${p.x} ${p.y}`;
            const prev = points[i - 1];
            const cx = (prev.x + p.x) / 2;
            return `C ${cx} ${prev.y} ${cx} ${p.y} ${p.x} ${p.y}`;
          })
          .join(" ");
    const baseY = yOf(Math.min(0, bottom));
    const area = points.length === 1 ? "" : `${line} L ${points[points.length - 1].x} ${baseY} L ${points[0].x} ${baseY} Z`;
    const labelEvery = Math.max(xLabelEvery || 1, Math.ceil(58 / (stepX || 58)));
    return { points, line, area, ticks, yOf, stepX, baseY, labelEvery };
  }, [data, width, height, xLabelEvery]);

  if (data.length === 0 || !geo) return <EmptyChart label="No trend data for this period." />;

  const content = (d: ChartDatum): TipContent => ({
    title: d.label,
    value: formatValue(d.value),
    note: shareNote(d.value, total, formatValue),
  });

  const hover = (index: number, event: { clientX: number; clientY: number }) => {
    setActive(index);
    chart.showAtEvent(event, content(data[index]));
  };

  /** Arrow keys walk the series and anchor the tooltip to the point itself. */
  const step = (delta: number) => {
    const next = active === null
      ? 0
      : Math.min(data.length - 1, Math.max(0, active + delta));
    setActive(next);
    const p = geo.points[next];
    chart.showAtPoint(p.x, p.y, content(data[next]));
  };

  const activePoint = active === null ? null : geo.points[active];

  return (
    <div ref={boxRef} className="relative w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        style={{ height }}
        role="img"
        tabIndex={0}
        aria-label={`Trend chart, ${data.length} points, peak ${formatValue(peak)}. Use the left and right arrow keys to read each value.`}
        className="w-full rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-[var(--gold)]"
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") {
            event.preventDefault();
            step(1);
          } else if (event.key === "ArrowLeft") {
            event.preventDefault();
            step(-1);
          } else if (event.key === "Escape") {
            setActive(null);
            chart.hide();
          }
        }}
        onPointerLeave={() => {
          setActive(null);
          chart.hide();
        }}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.38" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {geo.ticks.map((t) => (
          <g key={t}>
            <line
              x1={padLeft}
              x2={width - padRight}
              y1={geo.yOf(t)}
              y2={geo.yOf(t)}
              stroke="var(--border)"
              strokeWidth="1"
              strokeDasharray={t === 0 ? undefined : "3 4"}
              opacity={t === 0 ? 0.9 : 0.55}
            />
            <text x={padLeft - 8} y={geo.yOf(t) + 3.5} textAnchor="end" className="fill-[var(--text-dim)]" style={{ fontSize: 10 }}>
              {shortNumber(t)}
            </text>
          </g>
        ))}

        <path d={geo.area} fill={`url(#${gradientId})`} />
        <path
          d={geo.line}
          fill="none"
          stroke={color}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {activePoint && (
          <line
            x1={activePoint.x}
            x2={activePoint.x}
            y1={padTop}
            y2={height - padBottom}
            stroke={color}
            strokeWidth="1"
            opacity="0.45"
          />
        )}

        {geo.points.map((p) => {
          const isActive = active === p.i;
          return (
            <g key={p.i}>
              <circle
                cx={p.x}
                cy={p.y}
                r={isActive ? 6 : geo.stepX > 26 ? 3.5 : 2.5}
                fill={isActive ? color : "var(--bg-card)"}
                stroke={color}
                strokeWidth="2"
                className="transition-all duration-150"
                style={{ opacity: active !== null && !isActive ? 0.45 : 1 }}
              />
              {p.i % geo.labelEvery === 0 || p.i === data.length - 1 ? (
                <text
                  x={p.x}
                  y={height - 10}
                  textAnchor={p.i === 0 ? "start" : p.i === data.length - 1 ? "end" : "middle"}
                  className="fill-[var(--text-dim)]"
                  style={{ fontSize: 10 }}
                >
                  {p.label}
                </text>
              ) : null}
              {geo.stepX > 0 && (
                <rect
                  x={p.x - geo.stepX / 2}
                  y={padTop}
                  width={geo.stepX}
                  height={height - padTop - padBottom}
                  fill="transparent"
                  onPointerMove={(event) => hover(p.i, event)}
                  onPointerDown={(event) => hover(p.i, event)}
                />
              )}
            </g>
          );
        })}
      </svg>
      <ChartTooltip tip={tip} width={width} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Vertical bar chart                                                   */
/* ------------------------------------------------------------------ */

export function BarChart({
  data,
  height = 240,
  formatValue = (v) => String(v),
  showValues = true,
  series,
}: {
  data: ChartDatum[];
  height?: number;
  formatValue?: (value: number) => string;
  showValues?: boolean;
  /** Draws a second bar per category (e.g. revenue vs cost) and a legend. */
  series?: { primary: string; compare: string; compareColor?: string };
}) {
  const chart = useChartBox();
  const { boxRef, tip } = chart;
  const [active, setActive] = useState<number | null>(null);

  const grouped = Boolean(series) && data.some((d) => typeof d.compareValue === "number");
  const width = chart.width || 680;
  const padLeft = 46;
  const padRight = 12;
  const bandWidth = data.length > 0 ? Math.max(1, (width - padLeft - padRight) / data.length) : 1;
  const rotateLabels = bandWidth < 46;
  const padTop = series && grouped ? 30 : 18;
  const padBottom = rotateLabels ? 48 : 30;
  const innerH = Math.max(1, height - padTop - padBottom);

  if (data.length === 0) return <EmptyChart label="No data for this period." />;

  const values = grouped ? data.flatMap((d) => [d.value, d.compareValue ?? 0]) : data.map((d) => d.value);
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const { top, bottom, ticks } = niceScale(max, min);
  const span = top - bottom || 1;
  const yOf = (v: number) => padTop + innerH - ((v - bottom) / span) * innerH;
  const zeroY = yOf(0);
  const total = data.reduce((sum, d) => sum + Math.abs(d.value), 0);
  const alwaysShowValues = data.length <= 12 && bandWidth >= (grouped ? 62 : 42);
  const labelEvery = Math.max(1, Math.ceil(46 / bandWidth));

  const content = (d: ChartDatum): TipContent => {
    if (!grouped || !series) {
      return { title: d.label, value: formatValue(d.value), note: shareNote(d.value, total, formatValue) };
    }
    const compare = d.compareValue ?? 0;
    return {
      title: d.label,
      value: formatValue(d.value),
      rows: [
        { label: series.primary, value: formatValue(d.value), color: d.color ?? CHART_PALETTE[0] },
        { label: series.compare, value: formatValue(compare), color: series.compareColor ?? CHART_PALETTE[5] },
      ],
      note: `${d.value > 0 ? Math.round((compare / d.value) * 100) : 0}% of ${series.primary} · margin ${formatValue(d.value - compare)}`,
    };
  };

  const step = (delta: number) => {
    const next = active === null
      ? 0
      : Math.min(data.length - 1, Math.max(0, active + delta));
    setActive(next);
    const d = data[next];
    chart.showAtPoint(padLeft + next * bandWidth + bandWidth / 2, yOf(d.value), content(d));
  };

  return (
    <div ref={boxRef} className="relative w-full">
      {grouped && series && (
        <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <i className="h-2.5 w-2.5 rounded-sm" style={{ background: colorFor(0, data[0]?.color) }} />
            {series.primary}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="h-2.5 w-2.5 rounded-sm" style={{ background: series.compareColor ?? CHART_PALETTE[5] }} />
            {series.compare}
          </span>
        </div>
      )}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        style={{ height }}
        role="img"
        tabIndex={0}
        aria-label={`Bar chart of ${data.length} values, highest ${formatValue(Math.max(...values))}.${grouped && series ? ` Each category compares ${series.primary} with ${series.compare}.` : ""} Use the left and right arrow keys to read each value.`}
        className="w-full rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-[var(--gold)]"
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") {
            event.preventDefault();
            step(1);
          } else if (event.key === "ArrowLeft") {
            event.preventDefault();
            step(-1);
          } else if (event.key === "Escape") {
            setActive(null);
            chart.hide();
          }
        }}
        onPointerLeave={() => {
          setActive(null);
          chart.hide();
        }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={padLeft}
              x2={width - padRight}
              y1={yOf(t)}
              y2={yOf(t)}
              stroke="var(--border)"
              strokeWidth="1"
              strokeDasharray={t === 0 ? undefined : "3 4"}
              opacity={t === 0 ? 0.9 : 0.55}
            />
            <text x={padLeft - 8} y={yOf(t) + 3.5} textAnchor="end" className="fill-[var(--text-dim)]" style={{ fontSize: 10 }}>
              {shortNumber(t)}
            </text>
          </g>
        ))}

        {data.map((d, i) => {
          const primaryColor = grouped ? colorFor(0, data[0]?.color ?? d.color) : colorFor(i, d.color);
          const pairW = Math.max(3, Math.min(grouped ? 34 : 40, bandWidth * (grouped ? 0.7 : 0.6)));
          const barW = grouped ? Math.max(2, (pairW - 5) / 2) : pairW;
          const groupLeft = padLeft + i * bandWidth + (bandWidth - pairW) / 2;
          const bars = grouped
            ? [
                { value: d.value, fill: primaryColor, x: groupLeft },
                { value: d.compareValue ?? 0, fill: series?.compareColor ?? CHART_PALETTE[5], x: groupLeft + barW + 5 },
              ]
            : [{ value: d.value, fill: d.value < 0 ? "var(--danger)" : primaryColor, x: groupLeft }];
          const isActive = active === i;
          const midX = padLeft + i * bandWidth + bandWidth / 2;
          const labelY = height - padBottom + 16;
          const labelTop = Math.min(
            ...bars.map((b) => (b.value < 0 ? zeroY + Math.max(2, Math.abs(yOf(b.value) - zeroY)) : yOf(b.value)))
          );
          return (
            <g key={`${d.label}-${i}`}>
              {bars.map((b, bi) => (
                <rect
                  key={bi}
                  x={b.x}
                  y={b.value < 0 ? zeroY : yOf(b.value)}
                  width={barW}
                  height={Math.max(2, Math.abs(yOf(b.value) - zeroY))}
                  rx={Math.min(5, barW / 2)}
                  fill={b.fill}
                  className="transition-all duration-300"
                  style={{
                    opacity: active !== null && !isActive ? 0.4 : 1,
                    filter: isActive ? "brightness(1.1) saturate(1.1)" : undefined,
                  }}
                />
              ))}
              {showValues && (alwaysShowValues || isActive) && (
                <text
                  x={midX}
                  y={labelTop - 6}
                  textAnchor="middle"
                  className="fill-[var(--text-muted)] font-semibold"
                  style={{ fontSize: 10 }}
                >
                  {grouped ? `${shortNumber(d.value)} / ${shortNumber(d.compareValue ?? 0)}` : shortNumber(d.value)}
                </text>
              )}
              {rotateLabels
                ? i % labelEvery === 0 && (
                    <text
                      x={midX}
                      y={labelY}
                      transform={`rotate(-40 ${midX} ${labelY})`}
                      textAnchor="end"
                      className="fill-[var(--text-dim)]"
                      style={{ fontSize: 10 }}
                    >
                      {d.label}
                    </text>
                  )
                : (
                    <text x={midX} y={labelY} textAnchor="middle" className="fill-[var(--text-dim)]" style={{ fontSize: 10 }}>
                      {truncate(d.label, bandWidth)}
                    </text>
                  )}
              <rect
                x={padLeft + i * bandWidth}
                y={padTop}
                width={bandWidth}
                height={innerH}
                fill="transparent"
                onPointerMove={(event) => {
                  setActive(i);
                  chart.showAtEvent(event, content(d));
                }}
                onPointerDown={(event) => {
                  setActive(i);
                  chart.showAtEvent(event, content(d));
                }}
              />
            </g>
          );
        })}
      </svg>
      <ChartTooltip tip={tip} width={width} />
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
  const chart = useChartBox();
  const { boxRef, tip, width: measuredWidth } = chart;
  const [active, setActive] = useState<number | null>(null);

  /** Colours follow the caller's order, so filtering zeroes never shifts a hue. */
  const segments = useMemo(
    () => data.map((d, i) => ({ ...d, key: i, color: colorFor(i, d.color) })).filter((d) => d.value > 0),
    [data]
  );
  const total = segments.reduce((sum, d) => sum + d.value, 0);

  if (segments.length === 0 || total === 0) return <EmptyChart label="No breakdown to display." />;

  const measured = measuredWidth || size * 2;
  const dim = Math.round(Math.max(160, Math.min(size * 1.25, measured * 0.5)));
  const stroke = Math.max(14, Math.min(thickness, dim * 0.15));
  const radius = (dim - stroke - 8) / 2;
  const circumference = 2 * Math.PI * radius;
  const cx = dim / 2;
  const cy = dim / 2;

  const lengths = segments.map((d) => (d.value / total) * circumference);
  const arcs = segments.map((d, i) => ({
    ...d,
    offset: lengths.slice(0, i).reduce((sum, length) => sum + length, 0),
    length: lengths[i],
  }));
  const activeArc = active === null ? null : arcs.find((a) => a.key === active) ?? null;

  return (
    <div ref={boxRef} className="relative flex flex-wrap items-center gap-5">
      <div className="relative shrink-0 self-center" style={{ width: dim, height: dim }}>
        <svg
          width={dim}
          height={dim}
          viewBox={`0 0 ${dim} ${dim}`}
          role="img"
          aria-label={`Distribution of ${segments.length} categories, total ${formatValue(total)}`}
        >
          <g transform={`rotate(-90 ${cx} ${cy})`}>
            <circle cx={cx} cy={cy} r={radius} fill="none" stroke="var(--bg-soft)" strokeWidth={stroke} />
            {arcs.map((arc) => {
              const isActive = activeArc?.key === arc.key;
              return (
                <circle
                  key={arc.key}
                  cx={cx}
                  cy={cy}
                  r={radius}
                  fill="none"
                  stroke={arc.color}
                  strokeWidth={isActive ? stroke + 7 : stroke}
                  strokeDasharray={`${arc.length} ${circumference - arc.length}`}
                  strokeDashoffset={-arc.offset}
                  strokeLinecap="butt"
                  className="cursor-pointer transition-all duration-200"
                  style={{ opacity: activeArc && !isActive ? 0.4 : 1 }}
                  onPointerMove={(event) => {
                    setActive(arc.key);
                    chart.showAtEvent(event, {
                      title: arc.label,
                      value: formatValue(arc.value),
                      note: shareNote(arc.value, total, formatValue),
                    });
                  }}
                  onPointerLeave={() => {
                    setActive(null);
                    chart.hide();
                  }}
                />
              );
            })}
          </g>
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
          <span className="font-display text-lg font-bold tabular-nums text-[var(--text)] sm:text-2xl">
            {activeArc ? formatValue(activeArc.value) : centerValue ?? formatValue(total)}
          </span>
          <span className="mt-0.5 line-clamp-2 text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
            {activeArc ? activeArc.label : centerLabel ?? "Total"}
          </span>
        </div>
      </div>
      <ul className="min-w-0 flex-1 space-y-1">
        {arcs.map((arc) => {
          const pct = (arc.value / total) * 100;
          const isActive = activeArc?.key === arc.key;
          return (
            <li key={arc.key}>
              <button
                type="button"
                aria-label={`${arc.label}: ${formatValue(arc.value)}, ${pct.toFixed(1)} percent`}
                onPointerEnter={() => setActive(arc.key)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(arc.key)}
                onBlur={() => setActive(null)}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition focus-visible:outline-none ${
                  isActive ? "bg-[var(--bg-soft)]" : "hover:bg-[var(--bg-soft)]/70"
                }`}
              >
                <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: arc.color }} aria-hidden />
                <span className="min-w-0 flex-1 truncate text-[var(--text-muted)]">{arc.label}</span>
                <span className="shrink-0 font-semibold tabular-nums text-[var(--text)]">{formatValue(arc.value)}</span>
                <span className="w-12 shrink-0 text-right text-xs tabular-nums text-[var(--text-dim)]">
                  {pct.toFixed(1)}%
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <ChartTooltip tip={tip} width={Math.max(measured, dim)} />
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
  const [active, setActive] = useState<number | null>(null);
  const chart = useChartBox();
  const { boxRef, tip, width: chartWidth } = chart;
  const max = explicitMax ?? (data.length ? Math.max(...data.map((d) => d.value)) : 0);
  const total = data.reduce((sum, d) => sum + Math.max(0, d.value), 0);
  if (data.length === 0) return <EmptyChart label="No data for this period." />;

  const tipFor = (d: ChartDatum, i: number) => {
    const share = total > 0 ? (Math.max(0, d.value) / total) * 100 : 0;
    return {
      title: d.label,
      value: formatValue(d.value),
      note: `${share.toFixed(1)}% of ${formatValue(total)} · rank ${i + 1} of ${data.length}`,
    };
  };

  return (
    <div ref={boxRef} className="relative">
      <ul className="space-y-2">
        {data.map((d, i) => {
        const color = colorFor(i, d.color);
        const pct = max > 0 ? Math.max(d.value > 0 ? 3 : 0, (d.value / max) * 100) : 0;
        const share = total > 0 ? (Math.max(0, d.value) / total) * 100 : 0;
        const isActive = active === i;
        return (
          <li
            key={`${d.label}-${i}`}
            tabIndex={0}
            onPointerEnter={(event) => {
              setActive(i);
              chart.showAtEvent(event, tipFor(d, i));
            }}
            onPointerMove={(event) => chart.showAtEvent(event, tipFor(d, i))}
            onPointerLeave={() => {
              setActive(null);
              chart.hide();
            }}
            onFocus={(event) => {
              setActive(i);
              const r = event.currentTarget.getBoundingClientRect();
              chart.showAtEvent({ clientX: r.right - 48, clientY: r.top + r.height / 2 }, tipFor(d, i));
            }}
            onBlur={() => {
              setActive(null);
              chart.hide();
            }}
            className="cursor-help rounded-lg px-1 outline-none transition-colors focus-visible:bg-[var(--bg-soft)]"
          >
            <div className="mb-1 flex items-center justify-between gap-3 text-xs">
              <span className="min-w-0 truncate text-[var(--text-muted)]">
                <span className="mr-1 tabular-nums text-[var(--text-dim)]">{i + 1}.</span>
                {d.label}
              </span>
              <span className="flex shrink-0 items-baseline gap-2">
                <span className="font-semibold tabular-nums text-[var(--text)]">{formatValue(d.value)}</span>
                <span
                  className={`w-11 text-right text-[10px] tabular-nums text-[var(--text-dim)] transition-opacity duration-200 ${
                    isActive ? "opacity-100" : "opacity-0"
                  }`}
                >
                  {share.toFixed(1)}%
                </span>
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-[var(--bg-soft)]">
              <div
                className="h-full rounded-full transition-all duration-500 ease-out"
                style={{
                  width: `${pct}%`,
                  background: `linear-gradient(90deg, ${color}, ${color}bb)`,
                  filter: isActive ? "brightness(1.12) saturate(1.15)" : undefined,
                  opacity: active !== null && !isActive ? 0.5 : 1,
                }}
              />
            </div>
          </li>
        );
      })}
      </ul>
      <ChartTooltip tip={tip} width={chartWidth || 320} />
    </div>
  );
}
