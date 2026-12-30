import { useState } from 'react';
import { CheckCircle2, Power, Radio, XCircle } from 'lucide-react';
import { formatBytes, formatRateMbps, formatUptime } from '../shared/openwrtUtils';
import type { RouterInterface, RouterSnapshot } from '../shared/types';
import { TrafficChart } from './TrafficChart';

interface NetworkTabProps {
  snapshot: RouterSnapshot;
  onToggleInterface: (iface: RouterInterface) => Promise<void>;
}

export function NetworkTab({ snapshot, onToggleInterface }: NetworkTabProps) {
  const [busyName, setBusyName] = useState<string | null>(null);

  async function handleToggle(iface: RouterInterface): Promise<void> {
    setBusyName(iface.name);
    try {
      await onToggleInterface(iface);
    } finally {
      setBusyName(null);
    }
  }

  return (
    <div className="space-y-6">
      <TrafficChart
        samples={snapshot.trafficHistory}
        height={260}
        title="Throughput Real-Time"
        subtitle="Pantauan kecepatan Rx/Tx dan fluktuasi trafik antarmuka WAN"
      />

      {/* Interfaces detailed table */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Antarmuka Jaringan
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Konfigurasi alamat IP, gateway, volume data, dan kendali aktif/nonaktif
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="px-5 py-3 font-medium">Antarmuka</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-3 py-3 font-medium">IP / Gateway</th>
                <th className="px-3 py-3 font-medium">MAC</th>
                <th className="px-3 py-3 text-right font-medium">Kecepatan (Rx / Tx)</th>
                <th className="px-3 py-3 text-right font-medium">Total (Rx / Tx)</th>
                <th className="px-3 py-3 text-right font-medium">Uptime</th>
                <th className="px-5 py-3 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {snapshot.interfaces.map((iface) => {
                const isBusy = busyName === iface.name;
                return (
                  <tr
                    key={iface.name}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {iface.label}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {iface.device} · {iface.protocol}
                      </div>
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap">
                      {iface.status === 'up' ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Aktif
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-500 dark:text-slate-400">
                          <XCircle className="h-3.5 w-3.5" />
                          Nonaktif
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3.5 font-mono tabular-nums">
                      <div className="text-slate-900 dark:text-slate-100">{iface.ipAddress}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        GW: {iface.gateway}
                      </div>
                    </td>
                    <td className="px-3 py-3.5 font-mono text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {iface.macAddress}
                    </td>
                    <td className="px-3 py-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="text-sky-700 dark:text-sky-400">{formatRateMbps(iface.rxRateBps)}</div>
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                        {formatRateMbps(iface.txRateBps)}
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="text-slate-900 dark:text-slate-100">{formatBytes(iface.rxBytes)}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {formatBytes(iface.txBytes)}
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {iface.status === 'up' ? formatUptime(iface.uptimeSeconds) : '-'}
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      {iface.canToggle ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggle(iface)}
                          aria-label={
                            iface.status === 'up'
                              ? `Nonaktifkan antarmuka ${iface.label}`
                              : `Aktifkan antarmuka ${iface.label}`
                          }
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                            iface.status === 'up'
                              ? 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-red-300 hover:text-red-600 dark:hover:border-red-800 dark:hover:text-red-400'
                              : 'border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                          }`}
                        >
                          <Power className="h-3.5 w-3.5" />
                          <span>
                            {isBusy ? 'Memproses' : iface.status === 'up' ? 'Matikan' : 'Aktifkan'}
                          </span>
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400 dark:text-slate-500">
                          Terkunci
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Wireless Radios */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Radio Nirkabel (Wi-Fi)
        </h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Ringkasan SSID aktif, kanal frekuensi, daya pancar, dan jumlah klien terhubung
        </p>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {snapshot.radios.map((radio) => (
            <div
              key={radio.id}
              className="rounded-lg border border-slate-200 dark:border-slate-800 p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    <Radio className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                    <span>{radio.ssid}</span>
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {radio.band === '5ghz' ? '5 GHz' : '2.4 GHz'} · Kanal {radio.channel} ({radio.frequencyMhz} MHz) · {radio.encryption}
                  </div>
                </div>
                <span
                  className={`text-xs font-medium whitespace-nowrap ${
                    radio.status === 'up'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {radio.status === 'up' ? 'Aktif' : 'Nonaktif'}
                </span>
              </div>

              <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-slate-100 dark:border-slate-800 pt-3 text-xs tabular-nums">
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Klien</dt>
                  <dd className="mt-0.5 font-mono font-medium text-slate-900 dark:text-slate-100">
                    {radio.connectedCount} perangkat
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Daya Pancar</dt>
                  <dd className="mt-0.5 font-mono font-medium text-slate-900 dark:text-slate-100">
                    {radio.txPowerDbm} dBm
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Noise Floor</dt>
                  <dd className="mt-0.5 font-mono font-medium text-slate-900 dark:text-slate-100">
                    {radio.noiseDbm} dBm
                  </dd>
                </div>
              </dl>
            </div>
          ))}
          {snapshot.radios.length === 0 && (
            <div className="col-span-full py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Tidak ada radio nirkabel terdeteksi pada router ini.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
