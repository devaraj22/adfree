import { useId } from 'react';
import { buildSmoothChartPath } from '../core/stats';

interface StatsPoint {
  dateKey: string;
  label: string;
  value: number;
}

interface StatsChartProps {
  points: StatsPoint[];
}

const VIEW_W = 280;
const VIEW_H = 80;

export function StatsChart({ points }: StatsChartProps) {
  const gradientId = useId();
  const values = points.map((p) => p.value);
  const { linePath, areaPath, maxVal, peakIndex } = buildSmoothChartPath(
    values,
    VIEW_W,
    VIEW_H,
    10,
    4
  );

  const total = values.reduce((sum, v) => sum + v, 0);
  const summary =
    total === 0
      ? 'No blocked requests recorded in the last 7 days.'
      : `Blocked requests over the last 7 days: ${total.toLocaleString()} total.`;

  const stepX = points.length > 1 ? VIEW_W / (points.length - 1) : VIEW_W;
  const peakY =
    maxVal > 0 && peakIndex >= 0
      ? VIEW_H - 4 - (values[peakIndex]! / maxVal) * (VIEW_H - 14)
      : VIEW_H - 4;

  return (
    <figure className="m-0 space-y-1">
      <div className="relative">
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          className="w-full h-[80px] overflow-visible block"
          role="img"
          aria-label={summary}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--status-ok)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--status-ok)" stopOpacity="0" />
            </linearGradient>
          </defs>

          {points.map((p, i) => {
            const x = i * stepX;
            return (
              <line
                key={p.dateKey}
                x1={x}
                y1={4}
                x2={x}
                y2={VIEW_H - 4}
                stroke="var(--border-subtle)"
                strokeWidth="1"
              />
            );
          })}

          {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke={maxVal > 0 ? 'var(--status-ok)' : 'var(--border-strong)'}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {maxVal > 0 && peakIndex >= 0 && (
            <circle
              cx={peakIndex * stepX}
              cy={peakY}
              r="3"
              fill="var(--status-ok)"
              stroke="var(--bg-surface)"
              strokeWidth="1.5"
            />
          )}
        </svg>
      </div>

      <div className="flex justify-between text-[10.5px] text-[var(--text-muted)] tabular-nums select-none">
        {points.map((p) => (
          <span key={p.dateKey} className="text-center">
            {p.label}
          </span>
        ))}
      </div>
    </figure>
  );
}
