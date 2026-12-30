import { useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, ArrowRight, Eye, EyeOff, Moon, ShieldCheck, Sun } from 'lucide-react';
import {
  DEFAULT_ROUTER_HOST,
  DEFAULT_ROUTER_USER,
  validateLoginInput,
} from '../shared/openwrtUtils';
import type { AuthSessionInfo, ConnectionMode, ServerConfigInfo } from '../shared/types';
import { ApiRequestError, isDirectNativeMode, loginRouter } from '../lib/api';

interface LoginViewProps {
  serverConfig: ServerConfigInfo | null;
  darkMode: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (session: AuthSessionInfo) => void;
}

export function LoginView({
  serverConfig,
  darkMode,
  onToggleTheme,
  onAuthenticated,
}: LoginViewProps) {
  const [mode, setMode] = useState<ConnectionMode>('live');
  const [host, setHost] = useState(serverConfig?.defaultHost ?? DEFAULT_ROUTER_HOST);
  const [protocol, setProtocol] = useState<'http' | 'https'>(serverConfig?.defaultProtocol ?? 'http');
  const [username, setUsername] = useState(serverConfig?.defaultUsername ?? DEFAULT_ROUTER_USER);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [bannerError, setBannerError] = useState<{
    message: string;
    suggestSimulation: boolean;
  } | null>(null);

  async function executeLogin(targetMode: ConnectionMode): Promise<void> {
    setBannerError(null);
    const check = validateLoginInput({ host, username, password, protocol, mode: targetMode });
    if (!check.valid) {
      setFieldErrors(check.fieldErrors as Record<string, string>);
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      const session = await loginRouter({
        host: host.trim(),
        protocol,
        username: username.trim(),
        password,
        mode: targetMode,
      });
      onAuthenticated(session);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.fieldErrors) {
          setFieldErrors(err.fieldErrors);
        }
        setBannerError({
          message: err.message,
          suggestSimulation: err.suggestSimulation,
        });
      } else {
        setBannerError({
          message: 'Terjadi gangguan jaringan saat menghubungi server aplikasi.',
          suggestSimulation: true,
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e: FormEvent): void {
    e.preventDefault();
    void executeLogin(mode);
  }

  function handleSwitchToSimulation(): void {
    setMode('simulation');
    setBannerError(null);
    setFieldErrors({});
    if (password.trim().length > 0) {
      void executeLogin('simulation');
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="w-full border-b border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-950/80 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
            WrtPulse
          </span>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={darkMode ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            <span>{darkMode ? 'Terang' : 'Gelap'}</span>
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-6 py-10 lg:py-14">
        <div className="w-full max-w-[460px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-7 sm:p-9">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
              Masuk ke Router
            </h1>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
              Masukkan alamat IP dan kredensial administrator OpenWrt Anda.
            </p>
          </div>

            {/* Segmented Mode Control */}
            <div
              role="group"
              aria-label="Pilih mode koneksi router"
              className="mt-6 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1"
            >
              <button
                type="button"
                onClick={() => {
                  setMode('live');
                  setBannerError(null);
                }}
                aria-pressed={mode === 'live'}
                className={`rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'live'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Koneksi Langsung
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('simulation');
                  setBannerError(null);
                }}
                aria-pressed={mode === 'simulation'}
                className={`rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'simulation'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Mode Simulasi
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="router-host"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Alamat IP Router
                  </label>
                  <input
                    id="router-host"
                    name="host"
                    type="text"
                    autoComplete="off"
                    value={host}
                    onChange={(e) => {
                      setHost(e.target.value);
                      if (fieldErrors.host) {
                        setFieldErrors((prev) => ({ ...prev, host: '' }));
                      }
                    }}
                    placeholder="192.168.20.1"
                    className={`mt-1.5 w-full rounded-lg border bg-white dark:bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600/30 transition-colors ${
                      fieldErrors.host
                        ? 'border-red-500 dark:border-red-500'
                        : 'border-slate-300 dark:border-slate-700 focus:border-sky-600'
                    }`}
                  />
                  {fieldErrors.host && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors.host}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="router-protocol"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Protokol
                  </label>
                  <select
                    id="router-protocol"
                    name="protocol"
                    value={protocol}
                    onChange={(e) => setProtocol(e.target.value === 'https' ? 'https' : 'http')}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 font-mono text-sm text-slate-900 dark:text-slate-100 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/30"
                  >
                    <option value="http">HTTP</option>
                    <option value="https">HTTPS</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="router-username"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Nama Pengguna
                </label>
                <input
                  id="router-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (fieldErrors.username) {
                      setFieldErrors((prev) => ({ ...prev, username: '' }));
                    }
                  }}
                  placeholder="root"
                  className={`mt-1.5 w-full rounded-lg border bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600/30 transition-colors ${
                    fieldErrors.username
                      ? 'border-red-500 dark:border-red-500'
                      : 'border-slate-300 dark:border-slate-700 focus:border-sky-600'
                  }`}
                />
                {fieldErrors.username && (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors.username}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="router-password"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Kata Sandi
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="router-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (fieldErrors.password) {
                        setFieldErrors((prev) => ({ ...prev, password: '' }));
                      }
                    }}
                    placeholder={
                      mode === 'simulation'
                        ? 'Masukkan kata sandi apa saja untuk pratinjau'
                        : 'Masukkan kata sandi router'
                    }
                    className={`w-full rounded-lg border bg-white dark:bg-slate-950 px-3.5 py-2.5 pr-11 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600/30 transition-colors ${
                      fieldErrors.password
                        ? 'border-red-500 dark:border-red-500'
                        : 'border-slate-300 dark:border-slate-700 focus:border-sky-600'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors.password}</p>
                )}
              </div>

              {mode === 'simulation' && (
                <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Mode simulasi menampilkan data telemetri OpenWrt 25.12.7 (VM) tiruan secara langsung di server sehingga seluruh fitur dasbor dan riwayat pemakaian dapat diuji meski router lokal belum terjangkau.
                </p>
              )}

              {bannerError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3.5 text-sm text-red-800 dark:text-red-200"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                    <div className="space-y-2.5">
                      <p className="text-xs leading-relaxed">{bannerError.message}</p>
                      {bannerError.suggestSimulation && (
                        <button
                          type="button"
                          onClick={handleSwitchToSimulation}
                          className="inline-flex items-center gap-1.5 rounded-md border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-100/60 dark:hover:bg-red-900/40 transition-colors whitespace-nowrap shrink-0"
                        >
                          <span>Gunakan Mode Simulasi</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 dark:bg-sky-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-sky-500 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <span>
                  {submitting
                    ? 'Menghubungkan...'
                    : mode === 'simulation'
                      ? 'Masuk ke Mode Simulasi'
                      : 'Masuk ke Router'}
                </span>
                {!submitting && <ArrowRight className="h-4 w-4" />}
              </button>
            </form>

            <div className="mt-6 flex items-start gap-2.5 border-t border-slate-200 dark:border-slate-800 pt-4 text-xs text-slate-500 dark:text-slate-400">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
              <p className="leading-relaxed">
                {isDirectNativeMode() ? (
                  <>
                    Aplikasi terhubung langsung ke OpenWrt melalui jaringan Wi-Fi/LAN lokal dan token sesi{' '}
                    <span className="font-mono text-slate-700 dark:text-slate-300">ubus</span> hanya disimpan di memori selama sesi aktif.
                  </>
                ) : (
                  <>
                    Koneksi langsung dibatasi ke daftar alamat izin server (
                    <span className="font-mono text-slate-700 dark:text-slate-300">
                      {(serverConfig?.allowedHosts ?? [DEFAULT_ROUTER_HOST]).join(', ')}
                    </span>
                    ) dan token sesi OpenWrt hanya disimpan di memori server.
                  </>
                )}
              </p>
            </div>
        </div>
      </main>
    </div>
  );
}
