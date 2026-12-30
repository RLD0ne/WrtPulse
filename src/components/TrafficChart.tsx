import { useMemo, useState } from 'react';
import { formatRateMbps } from '../shared/openwrtUtils';
import type { TrafficSample } from '../shared/types';

interface TrafficChartProps {
  samples: TrafficSample[];
  height?: number;
  title?: string;
  subtitle?: string;
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let path = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const curr = points[i];
    const midX = (prev.x + curr.x) / 2;
    path += ` C ${midX.toFixed(1)} ${prev.y.toFixed(1)}, ${midX.toFixed(1)} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }
  return path;
}

export function TrafficChart({
  samples,
  height = 200,
  title = 'Trafik Bandwidth WAN',
  subtitle = 'Kecepatan unduh (Rx) dan unggah (Tx) real-time',
}: TrafficChartProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const width = 760;
  const padLeft = 56;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 30;
  const innerWidth = width - padLeft - padRight;
  const innerHeight = height - padTop - padBottom;

  const { maxBytesPerSec, rxPoints, txPoints, yTicks } = useMemo(() => {
    const peak = samples.reduce(
      (acc, s) => Math.max(acc, s.rxBytesPerSec, s.txBytesPerSec),
      500_000,
    );
    const niceMax = Math.ceil((peak * 1.15) / 500_000) * 500_000;
    const count = Math.max(1, samples.length - 1);

    const rx = samples.map((s, i) => ({
      x: padLeft + (samples.length === 1 ? innerWidth : (i / count) * innerWidth),
      y: padTop + innerHeight - (s.rxBytesPerSec / niceMax) * innerHeight,
    }));

    const tx = samples.map((s, i) => ({
      x: padLeft + (samples.length === 1 ? innerWidth : (i / count) * innerWidth),
      y: padTop + innerHeight - (s.txBytesPerSec / niceMax) * innerHeight,
    }));

    const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
      y: padTop + innerHeight - ratio * innerHeight,
      label: formatRateMbps(niceMax * ratio).replace(' Mbps', 'M').replace(' Kbps', 'K'),
    }));

    return {
      maxBytesPerSec: niceMax,
      rxPoints: rx,
      txPoints: tx,
      yTicks: ticks,
    };
  }, [samples, innerWidth, innerHeight]);

  const rxLine = buildSmoothPath(rxPoints);
  const txLine = buildSmoothPath(txPoints);
  const rxArea =
    rxPoints.length > 1
      ? `${rxLine} L ${rxPoints[rxPoints.length - 1].x.toFixed(1)} ${(padTop + innerHeight).toFixed(1)} L ${rxPoints[0].x.toFixed(1)} ${(padTop + innerHeight).toFixed(1)} Z`
      : '';

  const activeSample =
    hoveredIndex !== null && samples[hoveredIndex]
      ? samples[hoveredIndex]
      : samples[samples.length - 1] ?? null;

  const hoveredX =
    hoveredIndex !== null && rxPoints[hoveredIndex] ? rxPoints[hoveredIndex].x : null;

  const xLabelStep = Math.max(1, Math.floor(samples.length / 5));

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {title}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs tabular-nums">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm bg-sky-600 dark:bg-sky-400" aria-hidden="true" />
            <span className="text-slate-500 dark:text-slate-400">Unduh (Rx)</span>
            <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
              {activeSample ? formatRateMbps(activeSample.rxBytesPerSec) : '0.00 Mbps'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600 dark:bg-emerald-400" aria-hidden="true" />
            <span className="text-slate-500 dark:text-slate-400">Unggah (Tx)</span>
            <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
              {activeSample ? formatRateMbps(activeSample.txBytesPerSec) : '0.00 Mbps'}
            </span>
          </div>
        </div>
      </div>

      <div className="mt-5 w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full select-none"
          role="img"
          aria-label={`Grafik bandwidth WAN puncak ${formatRateMbps(maxBytesPerSec)}`}
          onMouseLeave={() => setHoveredIndex(null)}
        >
          <defs>
            <linearGradient id="wrtpulse-rx-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgb(2, 132, 199)" stopOpacity="0.18" />
              <stop offset="100%" stopColor="rgb(2, 132, 199)" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {yTicks.map((tick, idx) => (
            <g key={idx}>
              <line
                x1={padLeft}
                y1={tick.y}
                x2={width - padRight}
                y2={tick.y}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeWidth="1"
                strokeDasharray={idx === 0 ? undefined : '3 3'}
              />
              <text
                x={padLeft - 10}
                y={tick.y + 4}
                textAnchor="end"
                className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
              >
                {tick.label}
              </text>
            </g>
          ))}

          {rxArea && <path d={rxArea} fill="url(#wrtpulse-rx-grad)" />}
          {rxLine && (
            <path
              d={rxLine}
              fill="none"
              className="stroke-sky-600 dark:stroke-sky-400"
              strokeWidth="2.2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}
          {txLine && (
            <path
              d={txLine}
              fill="none"
              className="stroke-emerald-600 dark:stroke-emerald-400"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {samples.map((s, idx) => {
            const isFirst = idx === 0;
            const isLast = idx === samples.length - 1;
            const isRegularTick =
              idx % xLabelStep === 0 &&
              samples.length - 1 - idx >= Math.max(2, Math.ceil(xLabelStep * 0.7));
            if (!isFirst && !isLast && !isRegularTick) return null;
            const pt = rxPoints[idx];
            if (!pt) return null;
            return (
              <text
                key={`${s.timestamp}-${idx}`}
                x={pt.x}
                y={height - 8}
                textAnchor={isLast ? 'end' : isFirst ? 'start' : 'middle'}
                className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
              >
                {s.label}
              </text>
            );
          })}

          {hoveredX !== null && hoveredIndex !== null && rxPoints[hoveredIndex] && txPoints[hoveredIndex] && (
            <g>
              <line
                x1={hoveredX}
                y1={padTop}
                x2={hoveredX}
                y2={padTop + innerHeight}
                className="stroke-slate-300 dark:stroke-slate-700"
                strokeWidth="1"
              />
              <circle
                cx={rxPoints[hoveredIndex].x}
                cy={rxPoints[hoveredIndex].y}
                r="4"
                className="fill-sky-600 dark:fill-sky-400 stroke-white dark:stroke-slate-900"
                strokeWidth="2"
              />
              <circle
                cx={txPoints[hoveredIndex].x}
                cy={txPoints[hoveredIndex].y}
                r="3.5"
                className="fill-emerald-600 dark:fill-emerald-400 stroke-white dark:stroke-slate-900"
                strokeWidth="2"
              />
            </g>
          )}

          {samples.map((s, idx) => {
            const pt = rxPoints[idx];
            if (!pt) return null;
            const stepW = samples.length > 1 ? innerWidth / (samples.length - 1) : innerWidth;
            return (
              <rect
                key={`hit-${idx}`}
                x={pt.x - stepW / 2}
                y={padTop}
                width={stepW}
                height={innerHeight}
                fill="transparent"
                onMouseEnter={() => setHoveredIndex(idx)}
              >
                <title>
                  {`${s.label} — Unduh: ${formatRateMbps(s.rxBytesPerSec)}, Unggah: ${formatRateMbps(s.txBytesPerSec)}`}
                </title>
              </rect>
            );
          })}
        </svg>
      </div>

      <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span>
          {hoveredIndex !== null && activeSample
            ? `Waktu sampel: ${activeSample.label}`
            : `Pembaruan tiap 2 detik · ${samples.length} sampel`}
        </span>
        <span className="font-mono tabular-nums">
          Skala puncak {formatRateMbps(maxBytesPerSec)}
        </span>
      </div>
    </section>
  );
}
