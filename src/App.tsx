import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Menu, RefreshCw } from 'lucide-react';
import {
  disconnectWirelessClient,
  fetchRouterSnapshot,
  fetchServerConfig,
  loginRouter,
  logoutRouter,
  rebootRouter,
  toggleInterfaceStatus,
} from './lib/api';
import { DEFAULT_ROUTER_HOST, DEFAULT_ROUTER_USER } from './shared/openwrtUtils';
import type {
  AuthSessionInfo,
  ConnectedClient,
  RouterInterface,
  RouterSnapshot,
  ServerConfigInfo,
} from './shared/types';
import { ClientsTab } from './components/ClientsTab';
import { LoginView } from './components/LoginView';
import { NetworkTab } from './components/NetworkTab';
import { OverviewTab } from './components/OverviewTab';
import { Sidebar } from './components/Sidebar';
import type { DashboardTab } from './components/Sidebar';
import { SystemTab } from './components/SystemTab';
import { UsageTab } from './components/UsageTab';

const TAB_TITLES: Record<DashboardTab, string> = {
  overview: 'Ringkasan',
  network: 'Jaringan & Trafik',
  usage: 'Riwayat Pemakaian',
  clients: 'Perangkat Terhubung',
  system: 'Sistem & Log',
};

function DashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" aria-label="Memuat data router">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((idx) => (
          <div
            key={idx}
            className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
          />
        ))}
      </div>
      <div className="h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
        <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
      </div>
    </div>
  );
}

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [serverConfig, setServerConfig] = useState<ServerConfigInfo | null>(null);
  const [session, setSession] = useState<AuthSessionInfo | null>(null);
  const [snapshot, setSnapshot] = useState<RouterSnapshot | null>(null);
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loadingSnapshot, setLoadingSnapshot] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    let active = true;
    fetchServerConfig()
      .then((cfg) => {
        if (active) setServerConfig(cfg);
      })
      .catch(() => {
        // Keep built-in defaults if config request fails temporarily
      });
    return () => {
      active = false;
    };
  }, []);

  // Optional ?autostart=1 opens simulation mode directly for fast inspection
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1' && !session) {
      loginRouter({
        host: DEFAULT_ROUTER_HOST,
        protocol: 'http',
        username: DEFAULT_ROUTER_USER,
        password: 'preview-session',
        mode: 'simulation',
      })
        .then((newSession) => setSession(newSession))
        .catch(() => {
          // Stay on login screen if autostart fails
        });
    }
  }, [session]);

  const showNotice = useCallback((kind: 'ok' | 'error', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((current) => (current?.text === text ? null : current));
    }, 4000);
  }, []);

  const loadSnapshot = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const data = await fetchRouterSnapshot();
      setSnapshot(data);
      setPollError(null);
    } catch (err) {
      setPollError(
        err instanceof Error ? err.message : 'Gagal memperbarui data dari router.',
      );
    } finally {
      setLoadingSnapshot(false);
      if (isManual) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!session) {
      setSnapshot(null);
      setPollError(null);
      return;
    }
    setLoadingSnapshot(true);
    void loadSnapshot(false);
    const timer = window.setInterval(() => {
      void loadSnapshot(false);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [session, loadSnapshot]);

  async function handleLogout(): Promise<void> {
    await logoutRouter();
    setSession(null);
    setSnapshot(null);
    setActiveTab('overview');
  }

  async function handleToggleInterface(iface: RouterInterface): Promise<void> {
    const nextStatus = iface.status === 'up' ? 'down' : 'up';
    try {
      await toggleInterfaceStatus(iface.name, nextStatus);
      showNotice(
        'ok',
        `Antarmuka ${iface.label} berhasil ${nextStatus === 'up' ? 'diaktifkan' : 'dimatikan'}.`,
      );
      await loadSnapshot(true);
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Gagal mengubah status antarmuka.',
      );
    }
  }

  async function handleDisconnectClient(client: ConnectedClient): Promise<void> {
    try {
      await disconnectWirelessClient(client.mac, client.interfaceName);
      showNotice('ok', `Perangkat ${client.hostname} berhasil diputuskan.`);
      await loadSnapshot(true);
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Gagal memutuskan perangkat.',
      );
    }
  }

  async function handleReboot(): Promise<void> {
    try {
      await rebootRouter();
      showNotice('ok', 'Perintah reboot telah dikirim ke router OpenWrt.');
      await loadSnapshot(true);
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Gagal mengirim perintah reboot.',
      );
    }
  }

  if (!session) {
    return (
      <LoginView
        serverConfig={serverConfig}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((prev) => !prev)}
        onAuthenticated={(newSession) => setSession(newSession)}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        host={session.host}
        username={session.username}
        mode={session.mode}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((prev) => !prev)}
        onLogout={() => void handleLogout()}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="lg:pl-64 flex min-h-screen flex-col">
        {/* Top bar contract: Breadcrumb left, single primary action right */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-950/90 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu navigasi"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm">
                <span className="text-slate-400 dark:text-slate-500 hidden sm:inline whitespace-nowrap">
                  OpenWrt
                </span>
                <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
                <h1 className="font-display font-semibold tracking-tight text-slate-900 dark:text-white truncate">
                  {TAB_TITLES[activeTab]}
                </h1>
              </div>
              <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>{session.mode === 'simulation' ? 'Mode Simulasi' : 'Koneksi Langsung'}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{session.host}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadSnapshot(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-sky-600 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-sky-500 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-[1380px] w-full">
          {toast && (
            <div
              role="status"
              className={`mb-5 rounded-lg border px-4 py-3 text-xs font-medium ${
                toast.kind === 'error'
                  ? 'border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                  : 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
              }`}
            >
              {toast.text}
            </div>
          )}

          {pollError && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-800 dark:text-amber-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{pollError}</span>
            </div>
          )}

          {snapshot?.warnings && snapshot.warnings.length > 0 && (
            <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{snapshot.warnings.join(' ')}</span>
            </div>
          )}

          {loadingSnapshot || !snapshot ? (
            <DashboardSkeleton />
          ) : activeTab === 'overview' ? (
            <OverviewTab snapshot={snapshot} onNavigate={setActiveTab} />
          ) : activeTab === 'network' ? (
            <NetworkTab snapshot={snapshot} onToggleInterface={handleToggleInterface} />
          ) : activeTab === 'usage' ? (
            <UsageTab />
          ) : activeTab === 'clients' ? (
            <ClientsTab snapshot={snapshot} onDisconnectClient={handleDisconnectClient} />
          ) : (
            <SystemTab snapshot={snapshot} onReboot={handleReboot} />
          )}
        </main>
      </div>
    </div>
  );
}
