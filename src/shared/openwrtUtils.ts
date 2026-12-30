import type {
  ClientBand,
  ConnectedClient,
  LogSeverity,
  LoginPayload,
  SystemLogEntry,
} from './types.ts';

export const DEFAULT_ROUTER_HOST = '192.168.20.1';
export const DEFAULT_ROUTER_USER = 'root';

export function isValidIpv4(ip: string): boolean {
  const trimmed = ip.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 4) {
    return false;
  }
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return false;
    }
    if (part.length > 1 && part.startsWith('0')) {
      return false;
    }
    const num = Number(part);
    if (!Number.isInteger(num) || num < 0 || num > 255) {
      return false;
    }
  }
  return true;
}

export function isDisallowedHost(host: string): boolean {
  const lower = host.trim().toLowerCase();
  if (!lower || lower === 'localhost' || lower === '::1') {
    return true;
  }
  if (!isValidIpv4(lower)) {
    return true;
  }
  const [a, b] = lower.split('.').map(Number);
  if (a === 0 || a === 127) {
    return true;
  }
  // Block link-local / cloud metadata (169.254.0.0/16)
  if (a === 169 && b === 254) {
    return true;
  }
  // Block multicast and reserved (224.0.0.0+)
  if (a >= 224) {
    return true;
  }
  return false;
}

export function parseAllowedHosts(raw?: string): string[] {
  const source = raw && raw.trim().length > 0 ? raw : DEFAULT_ROUTER_HOST;
  const entries = source
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && !isDisallowedHost(item));
  return entries.length > 0 ? Array.from(new Set(entries)) : [DEFAULT_ROUTER_HOST];
}

export function isHostAllowed(host: string, allowedHostsRaw?: string): boolean {
  const normalized = host.trim();
  if (isDisallowedHost(normalized)) {
    return false;
  }
  const allowlist = parseAllowedHosts(allowedHostsRaw);
  return allowlist.includes(normalized);
}

export function buildUbusUrl(
  host: string,
  protocol: 'http' | 'https',
  port?: number,
): string {
  const cleanHost = host.trim();
  if (!isValidIpv4(cleanHost) || isDisallowedHost(cleanHost)) {
    throw new Error('Alamat IP router tidak valid atau tidak diizinkan.');
  }
  const proto = protocol === 'https' ? 'https' : 'http';
  const defaultPort = proto === 'https' ? 443 : 80;
  const validPort =
    typeof port === 'number' && Number.isInteger(port) && port >= 1 && port <= 65535
      ? port
      : defaultPort;
  const portSuffix = validPort === defaultPort ? '' : `:${validPort}`;
  return `${proto}://${cleanHost}${portSuffix}/ubus`;
}

export interface ValidationResult {
  valid: boolean;
  fieldErrors: Partial<Record<'host' | 'username' | 'password' | 'port', string>>;
}

export function validateLoginInput(input: Partial<LoginPayload>): ValidationResult {
  const fieldErrors: ValidationResult['fieldErrors'] = {};
  const host = (input.host ?? '').trim();
  const username = (input.username ?? '').trim();
  const password = input.password ?? '';

  if (!host) {
    fieldErrors.host = 'Alamat IP router wajib diisi.';
  } else if (!isValidIpv4(host)) {
    fieldErrors.host = 'Format alamat IPv4 tidak valid (contoh: 192.168.20.1).';
  } else if (isDisallowedHost(host)) {
    fieldErrors.host = 'Alamat IP loopback atau metadata tidak diizinkan.';
  }

  if (!username) {
    fieldErrors.username = 'Nama pengguna wajib diisi.';
  } else if (username.length > 64) {
    fieldErrors.username = 'Nama pengguna terlalu panjang.';
  }

  if (!password) {
    fieldErrors.password = 'Kata sandi router wajib diisi.';
  } else if (password.length > 128) {
    fieldErrors.password = 'Kata sandi terlalu panjang.';
  }

  if (input.port !== undefined) {
    if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) {
      fieldErrors.port = 'Port harus berupa angka antara 1 dan 65535.';
    }
  }

  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const decimals = idx === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(decimals)} ${units[idx]}`;
}

export function formatRateMbps(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) {
    return '0.00 Mbps';
  }
  const mbps = (bytesPerSec * 8) / 1_000_000;
  if (mbps < 1) {
    const kbps = (bytesPerSec * 8) / 1_000;
    return `${kbps.toFixed(0)} Kbps`;
  }
  return `${mbps.toFixed(mbps >= 100 ? 0 : mbps >= 10 ? 1 : 2)} Mbps`;
}

export function formatUptime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  if (days > 0) {
    return `${days}h ${hours}j ${minutes}m`;
  }
  if (hours > 0) {
    return `${hours}j ${minutes}m`;
  }
  return `${minutes}m ${safe % 60}d`;
}

export function formatLeaseRemaining(totalSeconds: number): string {
  if (totalSeconds <= 0) {
    return 'Statis';
  }
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours > 0) {
    return `${hours}j ${minutes}m`;
  }
  return `${minutes}m`;
}

export function getSignalQuality(dbm: number | null): {
  label: string;
  level: 0 | 1 | 2 | 3 | 4;
} {
  if (dbm === null || !Number.isFinite(dbm)) {
    return { label: 'Kabel LAN', level: 4 };
  }
  if (dbm >= -55) {
    return { label: 'Sangat Kuat', level: 4 };
  }
  if (dbm >= -65) {
    return { label: 'Baik', level: 3 };
  }
  if (dbm >= -75) {
    return { label: 'Cukup', level: 2 };
  }
  return { label: 'Lemah', level: 1 };
}

export function getBandLabel(band: ClientBand): string {
  if (band === '5ghz') return 'Wi-Fi 5 GHz';
  if (band === '2.4ghz') return 'Wi-Fi 2.4 GHz';
  return 'Kabel LAN';
}

export function filterClients(
  clients: ConnectedClient[],
  query: string,
  band: 'all' | ClientBand,
): ConnectedClient[] {
  const q = query.trim().toLowerCase();
  return clients.filter((client) => {
    if (band !== 'all' && client.band !== band) {
      return false;
    }
    if (!q) {
      return true;
    }
    return (
      client.hostname.toLowerCase().includes(q) ||
      client.ipAddress.toLowerCase().includes(q) ||
      client.mac.toLowerCase().includes(q) ||
      client.interfaceName.toLowerCase().includes(q)
    );
  });
}

export function filterLogs(
  logs: SystemLogEntry[],
  query: string,
  severity: 'all' | LogSeverity,
): SystemLogEntry[] {
  const q = query.trim().toLowerCase();
  return logs.filter((entry) => {
    if (severity !== 'all' && entry.severity !== severity) {
      return false;
    }
    if (!q) {
      return true;
    }
    return (
      entry.message.toLowerCase().includes(q) ||
      entry.facility.toLowerCase().includes(q)
    );
  });
}

export function calculateMemoryPercent(used: number, total: number): number {
  if (!Number.isFinite(used) || !Number.isFinite(total) || total <= 0) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round((used / total) * 100)));
}
