'use client';

import { useEffect, useRef, useState } from 'react';

export interface BarDatum {
  key: string;
  /** Axis label (short). */
  label: string;
  /** null = no data for this bucket (drawn as a gap, never as zero). */
  value: number | null;
  /** Extra line in the tooltip, e.g. "24 marks". */
  detail?: string;
}

/**
 * Single-series vertical bar chart in plain SVG. One hue (the series is named by the card title,
 * so no legend), recessive grid, hover tooltip, and a table view for screen readers and exact values.
 */
export function BarChart({
  data,
  format,
  axisFormat = format,
  max,
  height = 180,
  label,
}: {
  data: BarDatum[];
  format: (v: number) => string;
  /** Shorter format for the axis ticks (e.g. ₹1.2L); defaults to `format`. */
  axisFormat?: (v: number) => string;
  /** Fixed top of the scale (e.g. 100 for percentages); otherwise the data maximum. */
  max?: number;
  height?: number;
  /** Accessible name of the chart. */
  label: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  // Drawn at the container's real pixel width so text stays 11px instead of scaling with the SVG.
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const values = data.map((d) => d.value ?? 0);
  const top = max ?? Math.max(1, ...values) * 1.15;
  const ticks = [0.5, 1].map((f) => ({ f, text: axisFormat(top * f) }));
  const padL = Math.max(28, Math.max(...ticks.map((t) => t.text.length)) * 6.5 + 14);
  const padT = 18;
  const padB = 24;
  const plotH = height - padB - padT;
  const slot = (W - padL) / Math.max(1, data.length);
  const barW = Math.max(2, Math.min(40, slot * 0.62));
  const y = (v: number) => padT + plotH - (v / top) * plotH;
  // Roughly one label per 64px so they never collide.
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor((W - padL) / 64))));
  const peak = values.indexOf(Math.max(...values));
  const h = hover !== null ? data[hover] : null;

  return (
    <div className="relative" ref={box}>
      <svg
        width={W}
        height={height}
        viewBox={`0 0 ${W} ${height}`}
        className="block max-w-full"
        role="img"
        aria-label={label}
        onMouseLeave={() => setHover(null)}
      >
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line
              x1={padL}
              x2={W}
              y1={y(top * f)}
              y2={y(top * f)}
              stroke="var(--chart-grid)"
              strokeWidth={1}
            />
            {(f === 0.5 || f === 1) && (
              <text
                x={padL - 8}
                y={y(top * f) + 4}
                textAnchor="end"
                fontSize={11}
                fill="var(--muted)"
              >
                {ticks.find((t) => t.f === f)!.text}
              </text>
            )}
          </g>
        ))}
        <line x1={padL} x2={W} y1={y(0)} y2={y(0)} stroke="var(--border)" strokeWidth={1} />
        {data.map((d, i) => {
          const x = padL + i * slot + (slot - barW) / 2;
          const v = d.value;
          const barH = v ? Math.max(1, y(0) - y(v)) : 0;
          const r = Math.min(4, barW / 2, barH);
          return (
            <g key={d.key} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)}>
              {/* Hit target: the whole column, larger than the mark. */}
              <rect x={padL + i * slot} y={0} width={slot} height={height} fill="transparent" />
              {v !== null && barH > 0 && (
                <path
                  d={`M${x},${y(0)} V${y(v) + r} Q${x},${y(v)} ${x + r},${y(v)} H${x + barW - r} Q${x + barW},${y(v)} ${x + barW},${y(v) + r} V${y(0)} Z`}
                  fill="var(--chart-bar)"
                  opacity={hover === null || hover === i ? 1 : 0.55}
                />
              )}
              {i % labelEvery === 0 && (
                <text
                  x={padL + i * slot + slot / 2}
                  y={height - 7}
                  textAnchor="middle"
                  fontSize={11}
                  fill="var(--muted)"
                >
                  {d.label}
                </text>
              )}
              {i === peak &&
                max === undefined &&
                v !== null &&
                data.length <= 31 &&
                hover === null && (
                  <text
                    x={x + barW / 2}
                    y={y(v) - 4}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={600}
                    fill="var(--text)"
                  >
                    {format(v)}
                  </text>
                )}
            </g>
          );
        })}
      </svg>
      {h && hover !== null && (
        <div
          className="surface shadow-pop pointer-events-none absolute -top-2 z-10 rounded-lg border px-2.5 py-1.5 text-xs"
          style={{
            left: `${((padL + hover * slot + slot / 2) / W) * 100}%`,
            transform: 'translateX(-50%)',
          }}
        >
          <div className="font-medium">{h.label}</div>
          <div className="tabular-nums">{h.value === null ? 'No data' : format(h.value)}</div>
          {h.detail && <div className="muted">{h.detail}</div>}
        </div>
      )}
      <details className="mt-2 text-xs">
        <summary className="muted cursor-pointer">Show as table</summary>
        <table className="mt-2 w-full text-left">
          <tbody>
            {data.map((d) => (
              <tr key={d.key} className="border-theme border-t">
                <td className="py-1">{d.label}</td>
                <td className="py-1 text-right tabular-nums">
                  {d.value === null ? '—' : format(d.value)}
                </td>
                <td className="muted py-1 pl-3">{d.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
