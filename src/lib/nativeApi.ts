import {
  disconnectOpenWrtClient,
  fetchOpenWrtSnapshot,
  openwrtLogin,
  openwrtLogout,
  rebootOpenWrtRouter,
  toggleOpenWrtInterface,
} from '../../server/openwrtClient.ts';
import type { LiveConnectionContext } from '../../server/openwrtClient.ts';
import { RouterSimulationEngine } from '../../server/simulationEngine.ts';
import { DEFAULT_ROUTER_HOST, DEFAULT_ROUTER_USER } from '../shared/openwrtUtils.ts';
import type {
  AuthSessionInfo,
  ConnectionMode,
  LoginPayload,
  RouterSnapshot,
  ServerConfigInfo,
  UsageDimension,
  UsageGranularity,
  UsageReportResponse,
} from '../shared/types.ts';
import { NativeUsageStore } from './nativeUsageStore.ts';

interface NativeSessionState {
  token: string;
  host: string;
  username: string;
  protocol: 'http' | 'https';
  mode: ConnectionMode;
  connectedAt: string;
  live?: LiveConnectionContext;
  sim?: RouterSimulationEngine;
  usageStore?: NativeUsageStore;
}

// Keep native session state (including OpenWrt ubus token) strictly in JS memory.
let activeSession: NativeSessionState | null = null;
const usageStores = new Map<string, NativeUsageStore>();

function getOrCreateNativeUsageStore(host: string): NativeUsageStore {
  let store = usageStores.get(host);
  if (!store) {
    store = new NativeUsageStore(host);
    usageStores.set(host, store);
  }
  return store;
}

function generateLocalSessionToken(): string {
  const bytes = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getNativeServerConfig(): ServerConfigInfo {
  return {
    defaultHost: DEFAULT_ROUTER_HOST,
    defaultUsername: DEFAULT_ROUTER_USER,
    defaultProtocol: 'http',
    allowedHosts: ['LAN langsung (Wi-Fi lokal)'],
  };
}

export async function nativeLoginRouter(
  payload: LoginPayload,
  onError: (status: number, code: string, message: string, suggestSimulation?: boolean) => never,
): Promise<AuthSessionInfo> {
  const host = payload.host.trim();
  const username = payload.username.trim();
  const protocol: 'http' | 'https' = payload.protocol === 'https' ? 'https' : 'http';
  const mode: ConnectionMode = payload.mode === 'simulation' ? 'simulation' : 'live';
  const nowIso = new Date().toISOString();
  const token = generateLocalSessionToken();

  if (mode === 'simulation') {
    activeSession = {
      token,
      host,
      username,
      protocol,
      mode: 'simulation',
      connectedAt: nowIso,
      sim: new RouterSimulationEngine(host),
    };
    return { token, host, username, protocol, mode, connectedAt: nowIso };
  }

  const result = await openwrtLogin(host, protocol, payload.port, username, payload.password);
  if (!result.ok) {
    onError(
      result.code === 'UNREACHABLE' ? 502 : 401,
      result.code,
      result.message,
      result.code === 'UNREACHABLE',
    );
  }

  activeSession = {
    token,
    host,
    username,
    protocol,
    mode: 'live',
    connectedAt: nowIso,
    live: {
      host,
      protocol,
      port: payload.port,
      ubusSession: result.ubusSession,
      trafficHistory: [],
      prevCounters: {},
    },
    usageStore: getOrCreateNativeUsageStore(host),
  };

  return { token, host, username, protocol, mode, connectedAt: nowIso };
}

export async function nativeLogoutRouter(): Promise<void> {
  const current = activeSession;
  activeSession = null;
  if (current?.live) {
    await openwrtLogout(current.live);
  }
}

export async function nativeFetchRouterSnapshot(
  onError: (status: number, code: string, message: string) => never,
): Promise<RouterSnapshot> {
  if (!activeSession) {
    onError(401, 'UNAUTHORIZED', 'Sesi tidak ditemukan. Silakan masuk kembali.');
  }
  if (activeSession.mode === 'simulation' && activeSession.sim) {
    return activeSession.sim.getSnapshot();
  }
  if (!activeSession.live) {
    onError(500, 'SESSION_CORRUPT', 'Konteks koneksi router tidak tersedia.');
  }
  try {
    const snapshot = await fetchOpenWrtSnapshot(activeSession.live);
    activeSession.usageStore?.recordSnapshot(snapshot);
    return snapshot;
  } catch {
    onError(502, 'ROUTER_UNREACHABLE', `Gagal mengambil data telemetri dari ${activeSession.host}.`);
  }
}

export async function nativeFetchUsageReport(
  granularity: UsageGranularity,
  dimension: UsageDimension,
  target: string,
  onError: (status: number, code: string, message: string) => never,
): Promise<UsageReportResponse> {
  if (!activeSession) {
    onError(401, 'UNAUTHORIZED', 'Sesi tidak ditemukan. Silakan masuk kembali.');
  }
  if (activeSession.mode === 'simulation' && activeSession.sim) {
    return activeSession.sim.getUsageReport(granularity, dimension, target || 'all');
  }
  const store = activeSession.usageStore ?? getOrCreateNativeUsageStore(activeSession.host);
  if (activeSession.live) {
    try {
      const snapshot = await fetchOpenWrtSnapshot(activeSession.live);
      store.recordSnapshot(snapshot);
    } catch {
      // Return previously accumulated usage data if router momentarily times out
    }
  }
  return store.getReport(granularity, dimension, target || 'all');
}

export async function nativeToggleInterface(
  name: string,
  status: 'up' | 'down',
  onError: (status: number, code: string, message: string) => never,
): Promise<{ ok: boolean }> {
  if (!activeSession) {
    onError(401, 'UNAUTHORIZED', 'Sesi tidak ditemukan. Silakan masuk kembali.');
  }
  if (activeSession.mode === 'simulation' && activeSession.sim) {
    const updated = activeSession.sim.toggleInterface(name);
    if (!updated) {
      onError(400, 'LOCKED_INTERFACE', 'Antarmuka ini tidak dapat diubah statusnya.');
    }
    return { ok: true };
  }
  if (!activeSession.live) {
    onError(500, 'SESSION_CORRUPT', 'Konteks koneksi router tidak tersedia.');
  }
  const ok = await toggleOpenWrtInterface(activeSession.live, name, status);
  if (!ok) {
    onError(400, 'ACTION_FAILED', 'Router menolak perubahan status antarmuka.');
  }
  return { ok: true };
}

export async function nativeDisconnectClient(
  mac: string,
  interfaceName: string,
  onError: (status: number, code: string, message: string) => never,
): Promise<{ ok: boolean }> {
  if (!activeSession) {
    onError(401, 'UNAUTHORIZED', 'Sesi tidak ditemukan. Silakan masuk kembali.');
  }
  if (activeSession.mode === 'simulation' && activeSession.sim) {
    const removed = activeSession.sim.disconnectClient(mac);
    if (!removed) {
      onError(400, 'CANNOT_DISCONNECT', 'Perangkat tidak ditemukan atau terhubung via LAN.');
    }
    return { ok: true };
  }
  if (!activeSession.live) {
    onError(500, 'SESSION_CORRUPT', 'Konteks koneksi router tidak tersedia.');
  }
  const ok = await disconnectOpenWrtClient(activeSession.live, interfaceName, mac);
  if (!ok) {
    onError(400, 'ACTION_FAILED', 'Gagal memutuskan perangkat dari OpenWrt.');
  }
  return { ok: true };
}

export async function nativeRebootRouter(
  onError: (status: number, code: string, message: string) => never,
): Promise<{ ok: boolean }> {
  if (!activeSession) {
    onError(401, 'UNAUTHORIZED', 'Sesi tidak ditemukan. Silakan masuk kembali.');
  }
  if (activeSession.mode === 'simulation' && activeSession.sim) {
    activeSession.sim.triggerReboot();
    return { ok: true };
  }
  if (!activeSession.live) {
    onError(500, 'SESSION_CORRUPT', 'Konteks koneksi router tidak tersedia.');
  }
  const ok = await rebootOpenWrtRouter(activeSession.live);
  if (!ok) {
    onError(400, 'ACTION_FAILED', 'Perintah reboot ditolak oleh router.');
  }
  return { ok: true };
}
