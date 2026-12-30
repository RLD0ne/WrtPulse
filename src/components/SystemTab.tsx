import { useMemo, useState } from 'react';
import { RotateCcw, Search } from 'lucide-react';
import {
  calculateMemoryPercent,
  filterLogs,
  formatBytes,
  formatUptime,
} from '../shared/openwrtUtils';
import type { LogSeverity, RouterSnapshot } from '../shared/types';
import { ConfirmDialog } from './ConfirmDialog';

interface SystemTabProps {
  snapshot: RouterSnapshot;
  onReboot: () => Promise<void>;
}

const SEVERITY_FILTERS: Array<{ id: 'all' | LogSeverity; label: string }> = [
  { id: 'all', label: 'Semua' },
  { id: 'info', label: 'Info' },
  { id: 'warn', label: 'Peringatan' },
  { id: 'err', label: 'Error' },
];

export function SystemTab({ snapshot, onReboot }: SystemTabProps) {
  const { overview, logs } = snapshot;
  const [query, setQuery] = useState('');
  const [severity, setSeverity] = useState<'all' | LogSeverity>('all');
  const [rebootDialogOpen, setRebootDialogOpen] = useState(false);
  const [rebootBusy, setRebootBusy] = useState(false);

  const filteredLogs = useMemo(
    () => filterLogs(logs, query, severity),
    [logs, query, severity],
  );

  const memPct = calculateMemoryPercent(overview.memoryUsedBytes, overview.memoryTotalBytes);
  const storagePct = calculateMemoryPercent(overview.storageUsedBytes, overview.storageTotalBytes);

  async function confirmReboot(): Promise<void> {
    setRebootBusy(true);
    try {
      await onReboot();
      setRebootDialogOpen(false);
    } finally {
      setRebootBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* System Hardware & Firmware Specs */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Informasi Perangkat & Firmware
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Spesifikasi runtime yang dibaca dari layanan system.board dan system.info
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRebootDialogOpen(true)}
            disabled={overview.rebooting}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/30 px-4 py-2 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{overview.rebooting ? 'Sedang Reboot...' : 'Reboot Router'}</span>
          </button>
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-x-8 gap-y-4 border-t border-slate-100 dark:border-slate-800 pt-5 text-xs sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Nama Host</dt>
            <dd className="mt-1 font-mono font-medium text-slate-900 dark:text-slate-100">
              {overview.hostname}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Model Perangkat</dt>
            <dd className="mt-1 font-medium text-slate-900 dark:text-slate-100">
              {overview.model}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Arsitektur</dt>
            <dd className="mt-1 font-mono text-slate-900 dark:text-slate-100">
              {overview.architecture}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Versi Firmware</dt>
            <dd className="mt-1 font-mono text-slate-900 dark:text-slate-100">
              {overview.firmware}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Versi Kernel</dt>
            <dd className="mt-1 font-mono text-slate-900 dark:text-slate-100">
              {overview.kernel}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Waktu Aktif</dt>
            <dd className="mt-1 font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatUptime(overview.uptimeSeconds)}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Load Average (1m / 5m / 15m)</dt>
            <dd className="mt-1 font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {overview.loadAverage.join(' · ')}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Penggunaan Memori</dt>
            <dd className="mt-1 font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatBytes(overview.memoryUsedBytes)} / {formatBytes(overview.memoryTotalBytes)} ({memPct}%)
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Ruang Overlay / Flash</dt>
            <dd className="mt-1 font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatBytes(overview.storageUsedBytes)} / {formatBytes(overview.storageTotalBytes)} ({storagePct}%)
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Lingkungan & Paket</dt>
            <dd className="mt-1 font-mono text-slate-900 dark:text-slate-100">
              {overview.isVirtualMachine ? 'Virtual Machine' : 'Perangkat Fisik'} · {overview.packageManager ?? 'apk'}
            </dd>
          </div>
        </dl>

        <div className="mt-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 text-xs">
          <div className="font-medium text-slate-800 dark:text-slate-200">
            Kompatibilitas OpenWrt 25.12.7 (Virtual Machine)
          </div>
          <p className="mt-1 text-slate-600 dark:text-slate-400 leading-relaxed">
            Pastikan paket RPC berikut terpasang agar data port virtual, IPv4/IPv6 lease, dan riwayat bandwidth terbaca penuh (OpenWrt 25.12 menggunakan <span className="font-mono">apk</span>):
          </p>
          <pre className="mt-2 overflow-x-auto rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-[11px] text-slate-800 dark:text-slate-200">
            apk update && apk add uhttpd uhttpd-mod-ubus rpcd rpcd-mod-luci nlbwmon
          </pre>
        </div>
      </section>

      {/* Log Viewer */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex flex-col gap-4 border-b border-slate-200 dark:border-slate-800 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Log Sistem & Kernel
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {filteredLogs.length} entri ditampilkan
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Cari isi log sistem"
                placeholder="Cari pesan atau layanan..."
                className="w-full sm:w-56 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 py-2 pl-9 pr-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-sky-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
              />
            </div>

            <div
              role="group"
              aria-label="Filter tingkat keparahan log"
              className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 overflow-x-auto"
            >
              {SEVERITY_FILTERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSeverity(item.id)}
                  aria-pressed={severity === item.id}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    severity === item.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[420px] overflow-y-auto">
          {filteredLogs.map((entry) => (
            <div
              key={entry.id}
              className="flex flex-col gap-1 px-5 py-3 text-xs sm:flex-row sm:items-baseline sm:gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
            >
              <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                {entry.timestamp}
              </span>
              <span
                className={`w-20 font-medium shrink-0 ${
                  entry.severity === 'err'
                    ? 'text-red-600 dark:text-red-400'
                    : entry.severity === 'warn'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-sky-700 dark:text-sky-400'
                }`}
              >
                {entry.severity === 'err'
                  ? 'Error'
                  : entry.severity === 'warn'
                    ? 'Peringatan'
                    : 'Info'}
              </span>
              <span className="w-28 font-mono text-slate-500 dark:text-slate-400 shrink-0 truncate">
                {entry.facility}
              </span>
              <span className="font-mono text-slate-800 dark:text-slate-200 break-words min-w-0 flex-1">
                {entry.message}
              </span>
            </div>
          ))}
          {filteredLogs.length === 0 && (
            <div className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Tidak ada entri log yang sesuai dengan filter saat ini.
            </div>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={rebootDialogOpen}
        title="Mulai Ulang Router OpenWrt?"
        description={`Router ${overview.hostname} (${snapshot.host}) akan dimatikan sementara dan dimulai ulang. Seluruh koneksi Wi-Fi dan LAN akan terputus selama proses booting berlangsung.`}
        confirmLabel="Ya, Reboot Sekarang"
        destructive
        busy={rebootBusy}
        onConfirm={() => void confirmReboot()}
        onCancel={() => setRebootDialogOpen(false)}
      />
    </div>
  );
}
