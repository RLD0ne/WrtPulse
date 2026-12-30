import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Download, Search } from 'lucide-react';
import { fetchUsageReport } from '../lib/api';
import { formatBytes } from '../shared/openwrtUtils';
import type {
  UsageDimension,
  UsageGranularity,
  UsageReportResponse,
} from '../shared/types';
import {
  buildUsageCsv,
  getGranularityLabel,
  getPeriodUnitLabel,
} from '../shared/usageUtils';
import { UsageHistoryChart } from './UsageHistoryChart';

const GRANULARITIES: Array<{ id: UsageGranularity; label: string }> = [
  { id: 'hourly', label: 'Per Jam' },
  { id: 'daily', label: 'Harian' },
  { id: 'monthly', label: 'Bulanan' },
];

const DIMENSIONS: Array<{ id: UsageDimension; label: string }> = [
  { id: 'port', label: 'Per Port' },
  { id: 'user', label: 'Per User' },
];

export function UsageTab() {
  const [granularity, setGranularity] = useState<UsageGranularity>('daily');
  const [dimension, setDimension] = useState<UsageDimension>('port');
  const [target, setTarget] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [report, setReport] = useState<UsageReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async (g: UsageGranularity, d: UsageDimension, t: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchUsageReport(g, d, t);
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat riwayat pemakaian.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReport(granularity, dimension, target);
  }, [granularity, dimension, target, loadReport]);

  function handleDimensionChange(next: UsageDimension): void {
    setDimension(next);
    setTarget('all');
    setSearchQuery('');
  }

  function handleExportCsv(): void {
    if (!report) return;
    const csv = buildUsageCsv(report);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `riwayat-pemakaian-${report.dimension}-${report.granularity}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const filteredSummaries = useMemo(() => {
    if (!report) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return report.summaries;
    return report.summaries.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.subtitle.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q),
    );
  }, [report, searchQuery]);

  const activeTargetName = useMemo(() => {
    if (!report || target === 'all') {
      return dimension === 'port' ? 'Semua Port' : 'Semua User';
    }
    return report.availableTargets.find((t) => t.id === target)?.name ?? target;
  }, [report, target, dimension]);

  const periodUnit = getPeriodUnitLabel(granularity);
  const chronologicalDesc = useMemo(
    () => (report ? [...report.series].reverse() : []),
    [report],
  );

  return (
    <div className="space-y-6">
      {/* Filter & Export Controls Bar */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Pilih rentang waktu pemakaian"
              className="grid grid-cols-3 sm:flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1"
            >
              {GRANULARITIES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setGranularity(item.id)}
                  aria-pressed={granularity === item.id}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium text-center transition-colors whitespace-nowrap shrink-0 ${
                    granularity === item.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div
              role="group"
              aria-label="Pilih pengelompokan port atau user"
              className="grid grid-cols-2 sm:flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1"
            >
              {DIMENSIONS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleDimensionChange(item.id)}
                  aria-pressed={dimension === item.id}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium text-center transition-colors whitespace-nowrap shrink-0 ${
                    dimension === item.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <select
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              aria-label={dimension === 'port' ? 'Pilih port spesifik' : 'Pilih user spesifik'}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 max-w-[260px]"
            >
              <option value="all">
                {dimension === 'port' ? 'Semua Port' : 'Semua User'}
              </option>
              {(report?.availableTargets ?? []).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!report || report.series.length === 0}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Ekspor CSV</span>
          </button>
        </div>

        {report?.note && (
          <p className="mt-3 border-t border-slate-100 dark:border-slate-800 pt-3 text-xs text-slate-500 dark:text-slate-400">
            {report.note}
          </p>
        )}
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {loading && !report ? (
        <div className="space-y-6 animate-pulse">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
            ))}
          </div>
          <div className="h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
        </div>
      ) : report ? (
        <>
          {/* 4-column Summary KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Total Pemakaian ({activeTargetName})
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatBytes(report.totalBytes)}
              </div>
              <div className="mt-2 flex items-center gap-3 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <ArrowDownRight className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                  {formatBytes(report.totalRxBytes)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <ArrowUpRight className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                  {formatBytes(report.totalTxBytes)}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Rata-rata per {periodUnit}
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatBytes(report.averagePerBucketBytes)}
              </div>
              <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                {getGranularityLabel(granularity)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Puncak Tertinggi
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatBytes(report.peakBytes)}
              </div>
              <div className="mt-2 font-mono text-xs text-slate-500 dark:text-slate-400">
                Periode: {report.peakLabel}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Proyeksi Kebutuhan Bulanan
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatBytes(report.projectedMonthlyBytes)}
              </div>
              <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                {granularity === 'monthly'
                  ? 'Rata-rata konsumsi bulanan'
                  : `Estimasi dari laju rata-rata per ${periodUnit}`}
              </div>
            </div>
          </div>

          {/* Interactive Bar Chart */}
          <UsageHistoryChart
            points={report.series}
            title={`Grafik Pemakaian ${getGranularityLabel(granularity)} · ${activeTargetName}`}
            subtitle="Perbandingan volume Unduh (Rx) dan Unggah (Tx) untuk evaluasi kapasitas"
          />

          {/* Ranked Summary Table per Port / User */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="flex flex-col gap-3 border-b border-slate-200 dark:border-slate-800 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {dimension === 'port' ? 'Rekap Pemakaian per Port' : 'Rekap Pemakaian per User'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {filteredSummaries.length} {dimension === 'port' ? 'port' : 'perangkat'} · klik baris untuk memfilter grafik
                </p>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label={dimension === 'port' ? 'Cari port jaringan' : 'Cari user atau perangkat'}
                  placeholder={dimension === 'port' ? 'Cari port...' : 'Cari nama, IP, MAC...'}
                  className="w-full sm:w-60 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 py-2 pl-9 pr-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-sky-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="px-5 py-3 font-medium">{dimension === 'port' ? 'Port' : 'User / Perangkat'}</th>
                    <th className="px-3 py-3 text-right font-medium">Unduh (Rx)</th>
                    <th className="px-3 py-3 text-right font-medium">Unggah (Tx)</th>
                    <th className="px-3 py-3 text-right font-medium">Total</th>
                    <th className="px-3 py-3 text-right font-medium">Rata-rata/{periodUnit}</th>
                    <th className="px-3 py-3 text-right font-medium">Puncak</th>
                    <th className="px-5 py-3 text-right font-medium">Kontribusi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredSummaries.map((row) => {
                    const isSelected = target === row.id;
                    return (
                      <tr
                        key={row.id}
                        className={`transition-colors ${
                          isSelected
                            ? 'bg-sky-50/70 dark:bg-sky-950/30'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="px-5 py-3.5">
                          <button
                            type="button"
                            onClick={() => setTarget(isSelected ? 'all' : row.id)}
                            className="text-left group"
                          >
                            <div className="font-medium text-slate-900 dark:text-slate-100 group-hover:text-sky-700 dark:group-hover:text-sky-400 transition-colors">
                              {row.name}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {row.subtitle}
                            </div>
                          </button>
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono tabular-nums text-sky-700 dark:text-sky-400 whitespace-nowrap">
                          {formatBytes(row.rxBytes)}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          {formatBytes(row.txBytes)}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatBytes(row.totalBytes)}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {formatBytes(row.averagePerBucketBytes)}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="text-slate-900 dark:text-slate-100">{formatBytes(row.peakBytes)}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{row.peakLabel}</div>
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-2.5">
                            <div className="hidden sm:block h-1.5 w-16 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                              <div
                                className="h-full rounded-full bg-sky-600 dark:bg-sky-400"
                                style={{ width: `${Math.min(100, row.sharePercent)}%` }}
                              />
                            </div>
                            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300 w-11 text-right">
                              {row.sharePercent.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredSummaries.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-5 py-8 text-center text-slate-500 dark:text-slate-400">
                        Tidak ada {dimension === 'port' ? 'port' : 'user'} yang sesuai dengan pencarian.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Complete Chronological Breakdown Table */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-4">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Rincian Deret Waktu ({activeTargetName})
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Diurutkan dari periode terbaru untuk audit dan perencanaan kuota bulanan
              </p>
            </div>

            <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-white dark:bg-slate-900 z-10">
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="px-5 py-3 font-medium">Periode</th>
                    <th className="px-3 py-3 text-right font-medium">Unduh (Rx)</th>
                    <th className="px-3 py-3 text-right font-medium">Unggah (Tx)</th>
                    <th className="px-3 py-3 text-right font-medium">Total</th>
                    <th className="px-3 py-3 text-right font-medium">Perubahan</th>
                    <th className="px-5 py-3 text-right font-medium">Porsi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {chronologicalDesc.map((pt) => (
                    <tr
                      key={pt.bucketKey}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-5 py-3 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {pt.label}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-sky-700 dark:text-sky-400 whitespace-nowrap">
                        {formatBytes(pt.rxBytes)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        {formatBytes(pt.txBytes)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatBytes(pt.totalBytes)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap ${
                          pt.deltaPercent === null
                            ? 'text-slate-400 dark:text-slate-500'
                            : pt.deltaPercent > 0
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {pt.deltaPercent === null
                          ? '-'
                          : `${pt.deltaPercent > 0 ? '+' : ''}${pt.deltaPercent.toFixed(1)}%`}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {pt.sharePercent.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
