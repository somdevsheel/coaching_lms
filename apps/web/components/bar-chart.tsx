'use client';

import { useState } from 'react';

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
  max,
  height = 180,
  label,
}: {
  data: BarDatum[];
  format: (v: number) => string;
  /** Fixed top of the scale (e.g. 100 for percentages); otherwise the data maximum. */
  max?: number;
  height?: number;
  /** Accessible name of the chart. */
  label: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const values = data.map((d) => d.value ?? 0);
  const top = max ?? Math.max(1, ...values) * 1.1;
  const W = 640;
  const padL = 8;
  const padB = 22;
  const plotH = height - padB - 8;
  const slot = (W - padL) / Math.max(1, data.length);
  const barW = Math.max(2, Math.min(36, slot - 2));
  const y = (v: number) => 8 + plotH - (v / top) * plotH;
  const labelEvery = Math.ceil(data.length / 8);
  const peak = values.indexOf(Math.max(...values));
  const h = hover !== null ? data[hover] : null;

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${height}`}
        className="h-auto w-full"
        role="img"
        aria-label={label}
        onMouseLeave={() => setHover(null)}
      >
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line
            key={f}
            x1={padL}
            x2={W}
            y1={y(top * f)}
            y2={y(top * f)}
            stroke="var(--chart-grid)"
            strokeWidth={1}
          />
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
                  y={height - 6}
                  textAnchor="middle"
                  fontSize={11}
                  fill="var(--muted)"
                >
                  {d.label}
                </text>
              )}
              {i === peak && v !== null && data.length <= 31 && hover === null && (
                <text
                  x={x + barW / 2}
                  y={y(v) - 4}
                  textAnchor="middle"
                  fontSize={11}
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
          className="surface pointer-events-none absolute top-0 z-10 rounded-md border px-2 py-1 text-xs shadow"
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
