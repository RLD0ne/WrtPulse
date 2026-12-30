import { ArrowDownRight, ArrowUpRight, CheckCircle2, XCircle } from 'lucide-react';
import {
  calculateMemoryPercent,
  formatBytes,
  formatRateMbps,
  formatUptime,
  getBandLabel,
} from '../shared/openwrtUtils';
import type { RouterSnapshot } from '../shared/types';
import { TrafficChart } from './TrafficChart';

interface OverviewTabProps {
  snapshot: RouterSnapshot;
  onNavigate: (tab: 'network' | 'clients' | 'system') => void;
}

export function OverviewTab({ snapshot, onNavigate }: OverviewTabProps) {
  const { overview, interfaces, clients, trafficHistory, radios } = snapshot;
  const memPct = calculateMemoryPercent(overview.memoryUsedBytes, overview.memoryTotalBytes);
  const storagePct = calculateMemoryPercent(overview.storageUsedBytes, overview.storageTotalBytes);
  const wan = interfaces.find((i) => i.name === 'wan') ?? interfaces[0];
  const topClients = [...clients]
    .sort((a, b) => b.rxBytes + b.txBytes - (a.rxBytes + a.txBytes))
    .slice(0, 5);

  return (
    <div className="space-y-6">
      {/* Router identity metadata line */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
        <span className="font-medium text-slate-900 dark:text-slate-100">{overview.hostname}</span>
        <span aria-hidden="true">·</span>
        <span>{overview.model}</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono">{overview.firmware}</span>
        {overview.temperatureCelsius !== null && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Suhu {overview.temperatureCelsius}°C</span>
          </>
        )}
      </div>

      {/* 4-column flat KPI strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Beban CPU</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
              {overview.cpuUsagePercent}%
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {overview.loadAverage.join(' / ')}
            </span>
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                overview.cpuUsagePercent >= 80
                  ? 'bg-red-600'
                  : overview.cpuUsagePercent >= 55
                    ? 'bg-amber-500'
                    : 'bg-sky-600'
              }`}
              style={{ width: `${overview.cpuUsagePercent}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Memori RAM</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
              {memPct}%
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {formatBytes(overview.memoryUsedBytes)} / {formatBytes(overview.memoryTotalBytes)}
            </span>
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                memPct >= 85 ? 'bg-amber-500' : 'bg-emerald-600'
              }`}
              style={{ width: `${memPct}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Perangkat Aktif</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
              {clients.length}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {radios.filter((r) => r.status === 'up').length} radio Wi-Fi aktif
            </span>
          </div>
          <div className="mt-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Penyimpanan overlay {storagePct}% ({formatBytes(overview.storageUsedBytes)})
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Waktu Aktif</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {formatUptime(overview.uptimeSeconds)}
          </div>
          <div className="mt-3 text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
            Kernel {overview.kernel}
          </div>
        </div>
      </div>

      {/* Live WAN Traffic Chart */}
      <TrafficChart samples={trafficHistory} />

      {/* Bottom 2-column summary: Interfaces & Top Clients */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 xl:col-span-6">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Status Antarmuka
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {wan ? `IP WAN: ${wan.ipAddress}` : 'Ringkasan antarmuka jaringan'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('network')}
              className="text-xs font-medium text-sky-700 hover:text-sky-800 dark:text-sky-400 dark:hover:text-sky-300 transition-colors whitespace-nowrap shrink-0"
            >
              Lihat semua
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-3 font-medium">Antarmuka</th>
                  <th className="px-3 py-3 font-medium">Alamat IP</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 text-right font-medium">Trafik (Rx / Tx)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {interfaces.slice(0, 5).map((iface) => (
                  <tr
                    key={iface.name}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="px-5 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{iface.label}</div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {iface.device}
                      </div>
                    </td>
                    <td className="px-3 py-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {iface.ipAddress}
                    </td>
                    <td className="px-3 py-3">
                      {iface.status === 'up' ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Aktif
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-medium">
                          <XCircle className="h-3.5 w-3.5" />
                          Mati
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums">
                      <div className="inline-flex items-center justify-end gap-1 text-slate-900 dark:text-slate-100">
                        <ArrowDownRight className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                        {formatRateMbps(iface.rxRateBps)}
                      </div>
                      <div className="flex items-center justify-end gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <ArrowUpRight className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                        {formatRateMbps(iface.txRateBps)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 xl:col-span-6">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Perangkat Penggunaan Tertinggi
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Diurutkan berdasarkan total data Rx + Tx
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('clients')}
              className="text-xs font-medium text-sky-700 hover:text-sky-800 dark:text-sky-400 dark:hover:text-sky-300 transition-colors whitespace-nowrap shrink-0"
            >
              Kelola perangkat
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-3 font-medium">Perangkat</th>
                  <th className="px-3 py-3 font-medium">Koneksi</th>
                  <th className="px-3 py-3 font-medium">IP</th>
                  <th className="px-5 py-3 text-right font-medium">Total Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {topClients.map((client) => (
                  <tr
                    key={client.mac}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="px-5 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[180px]">
                        {client.hostname}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {client.mac}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {getBandLabel(client.band)}
                    </td>
                    <td className="px-3 py-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {client.ipAddress}
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatBytes(client.rxBytes + client.txBytes)}
                    </td>
                  </tr>
                ))}
                {topClients.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-slate-500 dark:text-slate-400">
                      Belum ada perangkat terhubung ke router saat ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
