import { useMemo, useState } from 'react';
import { formatBytes } from '../shared/openwrtUtils';
import type { UsageSeriesPoint } from '../shared/types';

interface UsageHistoryChartProps {
  points: UsageSeriesPoint[];
  title: string;
  subtitle: string;
}

export function UsageHistoryChart({ points, title, subtitle }: UsageHistoryChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [chartMode, setChartMode] = useState<'stacked' | 'grouped'>('stacked');

  const width = 820;
  const height = 250;
  const padLeft = 64;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 34;
  const innerWidth = width - padLeft - padRight;
  const innerHeight = height - padTop - padBottom;

  const maxVal = useMemo(() => {
    const rawMax = points.reduce((acc, p) => {
      const candidate = chartMode === 'stacked' ? p.totalBytes : Math.max(p.rxBytes, p.txBytes);
      return Math.max(acc, candidate);
    }, 1024);
    return rawMax * 1.15;
  }, [points, chartMode]);

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    y: padTop + innerHeight - ratio * innerHeight,
    label: formatBytes(maxVal * ratio).replace(' GB', 'G').replace(' MB', 'M').replace(' TB', 'T').replace(' KB', 'K'),
  }));

  const step = points.length > 0 ? innerWidth / points.length : innerWidth;
  const maxBarWidth = chartMode === 'stacked' ? 28 : 14;
  const gapRatio = points.length > 20 ? 0.28 : 0.34;
  const slotWidth = Math.max(4, step * (1 - gapRatio));

  const xLabelStep =
    points.length <= 12 ? 1 : points.length <= 24 ? 4 : 5;

  const activePoint =
    hoveredIdx !== null && points[hoveredIdx]
      ? points[hoveredIdx]
      : points[points.length - 1] ?? null;

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {title}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm bg-sky-600 dark:bg-sky-500" aria-hidden="true" />
            <span className="text-slate-500 dark:text-slate-400">Unduh</span>
            <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
              {activePoint ? formatBytes(activePoint.rxBytes) : '0 B'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600 dark:bg-emerald-500" aria-hidden="true" />
            <span className="text-slate-500 dark:text-slate-400">Unggah</span>
            <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
              {activePoint ? formatBytes(activePoint.txBytes) : '0 B'}
            </span>
          </div>
          <div
            role="group"
            aria-label="Pilih tampilan grafik batang"
            className="flex items-center gap-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5"
          >
            <button
              type="button"
              onClick={() => setChartMode('stacked')}
              aria-pressed={chartMode === 'stacked'}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'stacked'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Bertumpuk
            </button>
            <button
              type="button"
              onClick={() => setChartMode('grouped')}
              aria-pressed={chartMode === 'grouped'}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'grouped'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Bersebelahan
            </button>
          </div>
        </div>
      </div>

      {points.length === 0 ? (
        <div className="mt-6 flex h-44 items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
          Belum ada data pemakaian yang terkumpul untuk filter ini.
        </div>
      ) : (
        <>
          <div className="mt-5 w-full overflow-hidden">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="h-auto w-full select-none"
              role="img"
              aria-label={`Grafik riwayat pemakaian data puncak ${formatBytes(maxVal)}`}
              onMouseLeave={() => setHoveredIdx(null)}
            >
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

              {points.map((point, idx) => {
                const centerX = padLeft + idx * step + step / 2;
                const isHovered = hoveredIdx === idx;
                const baseY = padTop + innerHeight;

                const isFirst = idx === 0;
                const isLast = idx === points.length - 1;
                const isRegularTick =
                  idx % xLabelStep === 0 &&
                  points.length - 1 - idx >= Math.max(2, Math.ceil(xLabelStep * 0.7));
                const showLabel = xLabelStep === 1 || isFirst || isLast || isRegularTick;

                if (chartMode === 'stacked') {
                  const barW = Math.min(maxBarWidth, slotWidth);
                  const rxH = Math.max(0, (point.rxBytes / maxVal) * innerHeight);
                  const txH = Math.max(0, (point.txBytes / maxVal) * innerHeight);
                  return (
                    <g key={point.bucketKey} onMouseEnter={() => setHoveredIdx(idx)}>
                      {isHovered && (
                        <rect
                          x={padLeft + idx * step + 1}
                          y={padTop}
                          width={Math.max(4, step - 2)}
                          height={innerHeight}
                          className="fill-slate-100/80 dark:fill-slate-800/50"
                        />
                      )}
                      <rect
                        x={centerX - barW / 2}
                        y={baseY - rxH}
                        width={barW}
                        height={rxH}
                        rx="1.5"
                        className={`transition-opacity ${
                          isHovered ? 'fill-sky-500' : 'fill-sky-600/90 dark:fill-sky-500/85'
                        }`}
                      />
                      <rect
                        x={centerX - barW / 2}
                        y={baseY - rxH - txH}
                        width={barW}
                        height={txH}
                        rx="1.5"
                        className={`transition-opacity ${
                          isHovered ? 'fill-emerald-500' : 'fill-emerald-600/90 dark:fill-emerald-500/85'
                        }`}
                      />
                      <rect
                        x={padLeft + idx * step}
                        y={padTop}
                        width={step}
                        height={innerHeight}
                        fill="transparent"
                      >
                        <title>
                          {`${point.label} — Total: ${formatBytes(point.totalBytes)} (Unduh: ${formatBytes(point.rxBytes)}, Unggah: ${formatBytes(point.txBytes)})`}
                        </title>
                      </rect>
                      {showLabel && (
                        <text
                          x={centerX}
                          y={height - 10}
                          textAnchor={isLast && points.length > 12 ? 'end' : isFirst && points.length > 12 ? 'start' : 'middle'}
                          className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
                        >
                          {point.label}
                        </text>
                      )}
                    </g>
                  );
                }

                const singleW = Math.min(maxBarWidth, Math.max(2, (slotWidth - 2) / 2));
                const rxH = Math.max(0, (point.rxBytes / maxVal) * innerHeight);
                const txH = Math.max(0, (point.txBytes / maxVal) * innerHeight);
                return (
                  <g key={point.bucketKey} onMouseEnter={() => setHoveredIdx(idx)}>
                    {isHovered && (
                      <rect
                        x={padLeft + idx * step + 1}
                        y={padTop}
                        width={Math.max(4, step - 2)}
                        height={innerHeight}
                        className="fill-slate-100/80 dark:fill-slate-800/50"
                      />
                    )}
                    <rect
                      x={centerX - singleW - 1}
                      y={baseY - rxH}
                      width={singleW}
                      height={rxH}
                      rx="1.5"
                      className={isHovered ? 'fill-sky-500' : 'fill-sky-600/90 dark:fill-sky-500/85'}
                    />
                    <rect
                      x={centerX + 1}
                      y={baseY - txH}
                      width={singleW}
                      height={txH}
                      rx="1.5"
                      className={isHovered ? 'fill-emerald-500' : 'fill-emerald-600/90 dark:fill-emerald-500/85'}
                    />
                    <rect
                      x={padLeft + idx * step}
                      y={padTop}
                      width={step}
                      height={innerHeight}
                      fill="transparent"
                    >
                      <title>
                        {`${point.label} — Total: ${formatBytes(point.totalBytes)} (Unduh: ${formatBytes(point.rxBytes)}, Unggah: ${formatBytes(point.txBytes)})`}
                      </title>
                    </rect>
                    {showLabel && (
                      <text
                        x={centerX}
                        y={height - 10}
                        textAnchor={isLast && points.length > 12 ? 'end' : isFirst && points.length > 12 ? 'start' : 'middle'}
                        className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
                      >
                        {point.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>
              {activePoint
                ? `Periode: ${activePoint.label} · Total ${formatBytes(activePoint.totalBytes)}`
                : `${points.length} periode`}
            </span>
            <span className="font-mono tabular-nums">
              {points.length} periode tercatat
            </span>
          </div>
        </>
      )}
    </section>
  );
}
