import { useMemo, useState } from 'react';
import { Search, UserX } from 'lucide-react';
import {
  filterClients,
  formatBytes,
  formatLeaseRemaining,
  getBandLabel,
  getSignalQuality,
} from '../shared/openwrtUtils';
import type { ClientBand, ConnectedClient, RouterSnapshot } from '../shared/types';
import { ConfirmDialog } from './ConfirmDialog';

interface ClientsTabProps {
  snapshot: RouterSnapshot;
  onDisconnectClient: (client: ConnectedClient) => Promise<void>;
}

const BAND_FILTERS: Array<{ id: 'all' | ClientBand; label: string }> = [
  { id: 'all', label: 'Semua' },
  { id: '5ghz', label: '5 GHz' },
  { id: '2.4ghz', label: '2.4 GHz' },
  { id: 'lan', label: 'LAN' },
];

function SignalBars({ dbm }: { dbm: number | null }) {
  const { label, level } = getSignalQuality(dbm);
  return (
    <div className="flex items-center gap-2">
      <div className="flex items-end gap-0.5 h-3.5" aria-hidden="true">
        {[1, 2, 3, 4].map((bar) => (
          <span
            key={bar}
            className={`w-1 rounded-xs ${
              bar <= level
                ? level >= 3
                  ? 'bg-emerald-600 dark:bg-emerald-400'
                  : level === 2
                    ? 'bg-amber-500'
                    : 'bg-red-500'
                : 'bg-slate-200 dark:bg-slate-700'
            }`}
            style={{ height: `${bar * 3 + 2}px` }}
          />
        ))}
      </div>
      <span className="font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
        {dbm !== null ? `${dbm} dBm` : label}
      </span>
    </div>
  );
}

export function ClientsTab({ snapshot, onDisconnectClient }: ClientsTabProps) {
  const [query, setQuery] = useState('');
  const [band, setBand] = useState<'all' | ClientBand>('all');
  const [pendingClient, setPendingClient] = useState<ConnectedClient | null>(null);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(
    () => filterClients(snapshot.clients, query, band),
    [snapshot.clients, query, band],
  );

  async function confirmDisconnect(): Promise<void> {
    if (!pendingClient) return;
    setBusy(true);
    try {
      await onDisconnectClient(pendingClient);
      setPendingClient(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex flex-col gap-4 border-b border-slate-200 dark:border-slate-800 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Daftar Perangkat Terhubung
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Menampilkan {filtered.length} dari {snapshot.clients.length} perangkat aktif
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Cari perangkat berdasarkan nama, IP, atau MAC"
                placeholder="Cari nama, IP, atau MAC..."
                className="w-full sm:w-64 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 py-2 pl-9 pr-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-sky-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
              />
            </div>

            <div
              role="group"
              aria-label="Filter jenis koneksi perangkat"
              className="grid grid-cols-4 sm:flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1"
            >
              {BAND_FILTERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setBand(item.id)}
                  aria-pressed={band === item.id}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium text-center transition-colors whitespace-nowrap shrink-0 ${
                    band === item.id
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

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="px-5 py-3 font-medium">Nama Perangkat</th>
                <th className="px-3 py-3 font-medium">IP & Antarmuka</th>
                <th className="px-3 py-3 font-medium">Sinyal</th>
                <th className="px-3 py-3 text-right font-medium">Link Rate</th>
                <th className="px-3 py-3 text-right font-medium">Total Data</th>
                <th className="px-3 py-3 text-right font-medium">Masa Lease</th>
                <th className="px-5 py-3 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filtered.map((client) => (
                <tr
                  key={client.mac}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {client.hostname}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {client.mac}
                    </div>
                  </td>
                  <td className="px-3 py-3.5">
                    <div className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {client.ipAddress}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {getBandLabel(client.band)} · {client.interfaceName}
                    </div>
                  </td>
                  <td className="px-3 py-3.5 whitespace-nowrap">
                    <SignalBars dbm={client.signalDbm} />
                  </td>
                  <td className="px-3 py-3.5 text-right font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                    {client.rxRateMbps} / {client.txRateMbps} Mbps
                  </td>
                  <td className="px-3 py-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                    <div className="text-slate-900 dark:text-slate-100">
                      {formatBytes(client.rxBytes + client.txBytes)}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Rx {formatBytes(client.rxBytes)}
                    </div>
                  </td>
                  <td className="px-3 py-3.5 text-right font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-400">
                    {formatLeaseRemaining(client.leaseRemainingSeconds)}
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    {client.canDisconnect ? (
                      <button
                        type="button"
                        onClick={() => setPendingClient(client)}
                        aria-label={`Putuskan ${client.hostname}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-red-300 hover:text-red-600 dark:hover:border-red-800 dark:hover:text-red-400 transition-colors"
                      >
                        <UserX className="h-3.5 w-3.5" />
                        <span>Putuskan</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">LAN</span>
                    )}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      Tidak ada perangkat yang cocok
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Coba ubah kata kunci pencarian atau pilih filter koneksi lainnya.
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmDialog
        open={pendingClient !== null}
        title="Putuskan Perangkat Wi-Fi?"
        description={
          pendingClient
            ? `Perangkat ${pendingClient.hostname} (${pendingClient.mac}) akan dikeluarkan dari antarmuka ${pendingClient.interfaceName}. Perangkat dapat mencoba terhubung kembali setelah masa jeda berakhir.`
            : ''
        }
        confirmLabel="Putuskan"
        destructive
        busy={busy}
        onConfirm={() => void confirmDisconnect()}
        onCancel={() => setPendingClient(null)}
      />
    </div>
  );
}
