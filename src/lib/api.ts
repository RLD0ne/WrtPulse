import { Capacitor } from '@capacitor/core';
import type {
  ApiErrorBody,
  AuthSessionInfo,
  LoginPayload,
  RouterSnapshot,
  ServerConfigInfo,
  UsageDimension,
  UsageGranularity,
  UsageReportResponse,
} from '../shared/types';
import {
  getNativeServerConfig,
  nativeDisconnectClient,
  nativeFetchRouterSnapshot,
  nativeFetchUsageReport,
  nativeLoginRouter,
  nativeLogoutRouter,
  nativeRebootRouter,
  nativeToggleInterface,
} from './nativeApi';

// Keep the Bearer session token in JS memory only (never localStorage/sessionStorage).
let activeToken: string | null = null;

export function isDirectNativeMode(): boolean {
  return Capacitor.isNativePlatform() || import.meta.env.VITE_DIRECT_UBUS === 'true';
}

export function setAuthToken(token: string | null): void {
  activeToken = token;
}

export function getAuthToken(): string | null {
  return activeToken;
}

export class ApiRequestError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly suggestSimulation: boolean;
  public readonly fieldErrors?: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    suggestSimulation = false,
    fieldErrors?: Record<string, string>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.suggestSimulation = suggestSimulation;
    this.fieldErrors = fieldErrors;
  }
}

function throwApiError(
  status: number,
  code: string,
  message: string,
  suggestSimulation = false,
): never {
  throw new ApiRequestError(status, code, message, suggestSimulation);
}

async function requestJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (activeToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${activeToken}`);
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  const data = (await response.json().catch(() => ({}))) as Partial<ApiErrorBody> & {
    fieldErrors?: Record<string, string>;
  };

  if (!response.ok) {
    throw new ApiRequestError(
      response.status,
      data.code ?? 'REQUEST_FAILED',
      data.error ?? 'Permintaan ke server gagal diproses.',
      Boolean(data.suggestSimulation),
      data.fieldErrors,
    );
  }

  return data as T;
}

export function fetchServerConfig(): Promise<ServerConfigInfo> {
  if (isDirectNativeMode()) {
    return Promise.resolve(getNativeServerConfig());
  }
  return requestJson<ServerConfigInfo>('/api/config');
}

export async function loginRouter(payload: LoginPayload): Promise<AuthSessionInfo> {
  if (isDirectNativeMode()) {
    const session = await nativeLoginRouter(payload, throwApiError);
    setAuthToken(session.token);
    return session;
  }
  const session = await requestJson<AuthSessionInfo>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setAuthToken(session.token);
  return session;
}

export async function logoutRouter(): Promise<void> {
  try {
    if (isDirectNativeMode()) {
      await nativeLogoutRouter();
      return;
    }
    if (activeToken) {
      await requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
    }
  } finally {
    setAuthToken(null);
  }
}

export function fetchRouterSnapshot(): Promise<RouterSnapshot> {
  if (isDirectNativeMode()) {
    return nativeFetchRouterSnapshot(throwApiError);
  }
  return requestJson<RouterSnapshot>('/api/router/snapshot');
}

export function fetchUsageReport(
  granularity: UsageGranularity,
  dimension: UsageDimension,
  target = 'all',
): Promise<UsageReportResponse> {
  if (isDirectNativeMode()) {
    return nativeFetchUsageReport(granularity, dimension, target, throwApiError);
  }
  const params = new URLSearchParams({ granularity, dimension, target });
  return requestJson<UsageReportResponse>(`/api/router/usage?${params.toString()}`);
}

export function toggleInterfaceStatus(
  name: string,
  status: 'up' | 'down',
): Promise<{ ok: boolean }> {
  if (isDirectNativeMode()) {
    return nativeToggleInterface(name, status, throwApiError);
  }
  return requestJson<{ ok: boolean }>(`/api/router/interfaces/${encodeURIComponent(name)}/toggle`, {
    method: 'POST',
    body: JSON.stringify({ status }),
  });
}

export function disconnectWirelessClient(
  mac: string,
  interfaceName: string,
): Promise<{ ok: boolean }> {
  if (isDirectNativeMode()) {
    return nativeDisconnectClient(mac, interfaceName, throwApiError);
  }
  return requestJson<{ ok: boolean }>(`/api/router/clients/${encodeURIComponent(mac)}/disconnect`, {
    method: 'POST',
    body: JSON.stringify({ interfaceName }),
  });
}

export function rebootRouter(): Promise<{ ok: boolean }> {
  if (isDirectNativeMode()) {
    return nativeRebootRouter(throwApiError);
  }
  return requestJson<{ ok: boolean }>('/api/router/reboot', {
    method: 'POST',
  });
}
