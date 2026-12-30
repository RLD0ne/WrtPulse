export type ConnectionMode = 'live' | 'simulation';

export type RouterInterfaceStatus = 'up' | 'down' | 'error';

export type ClientBand = '5ghz' | '2.4ghz' | 'lan';

export type LogSeverity = 'info' | 'warn' | 'err';

export interface LoginPayload {
  host: string;
  protocol: 'http' | 'https';
  port?: number;
  username: string;
  password: string;
  mode: ConnectionMode;
}

export interface AuthSessionInfo {
  token: string;
  host: string;
  username: string;
  protocol: 'http' | 'https';
  mode: ConnectionMode;
  connectedAt: string;
}

export interface RouterOverview {
  hostname: string;
  model: string;
  architecture: string;
  firmware: string;
  kernel: string;
  uptimeSeconds: number;
  localTime: string;
  cpuUsagePercent: number;
  loadAverage: [number, number, number];
  memoryTotalBytes: number;
  memoryUsedBytes: number;
  memoryCachedBytes: number;
  storageTotalBytes: number;
  storageUsedBytes: number;
  temperatureCelsius: number | null;
  rebooting: boolean;
  isVirtualMachine?: boolean;
  packageManager?: 'apk' | 'opkg';
}

export interface TrafficSample {
  timestamp: string;
  label: string;
  rxBytesPerSec: number;
  txBytesPerSec: number;
  cpuPercent: number;
}

export interface RouterInterface {
  name: string;
  label: string;
  device: string;
  protocol: string;
  status: RouterInterfaceStatus;
  ipAddress: string;
  gateway: string;
  dns: string[];
  macAddress: string;
  rxBytes: number;
  txBytes: number;
  rxRateBps: number;
  txRateBps: number;
  uptimeSeconds: number;
  canToggle: boolean;
  tags?: string[];
}

export interface WirelessRadio {
  id: string;
  band: '2.4ghz' | '5ghz';
  ssid: string;
  channel: number;
  frequencyMhz: number;
  txPowerDbm: number;
  bitrateMbps: number;
  encryption: string;
  status: 'up' | 'down';
  connectedCount: number;
  noiseDbm: number;
}

export interface ConnectedClient {
  mac: string;
  hostname: string;
  ipAddress: string;
  band: ClientBand;
  interfaceName: string;
  signalDbm: number | null;
  rxRateMbps: number;
  txRateMbps: number;
  rxBytes: number;
  txBytes: number;
  leaseRemainingSeconds: number;
  connectedSinceSeconds: number;
  canDisconnect: boolean;
}

export interface SystemLogEntry {
  id: string;
  timestamp: string;
  severity: LogSeverity;
  facility: string;
  message: string;
}

export interface RouterSnapshot {
  mode: ConnectionMode;
  host: string;
  fetchedAt: string;
  overview: RouterOverview;
  trafficHistory: TrafficSample[];
  interfaces: RouterInterface[];
  radios: WirelessRadio[];
  clients: ConnectedClient[];
  logs: SystemLogEntry[];
  warnings: string[];
}

export type UsageGranularity = 'hourly' | 'daily' | 'monthly';

export type UsageDimension = 'port' | 'user';

export interface UsageBucketEntry {
  bucketKey: string;
  label: string;
  rxBytes: number;
  txBytes: number;
}

export interface UsageEntityRecord {
  id: string;
  name: string;
  subtitle: string;
  kind: UsageDimension;
  hourly: UsageBucketEntry[];
  daily: UsageBucketEntry[];
  monthly: UsageBucketEntry[];
}

export interface UsageSeriesPoint {
  bucketKey: string;
  label: string;
  rxBytes: number;
  txBytes: number;
  totalBytes: number;
  sharePercent: number;
  deltaPercent: number | null;
}

export interface UsageEntitySummary {
  id: string;
  name: string;
  subtitle: string;
  rxBytes: number;
  txBytes: number;
  totalBytes: number;
  averagePerBucketBytes: number;
  peakBytes: number;
  peakLabel: string;
  sharePercent: number;
}

export interface UsageReportResponse {
  mode: ConnectionMode;
  host: string;
  granularity: UsageGranularity;
  dimension: UsageDimension;
  target: string;
  generatedAt: string;
  totalRxBytes: number;
  totalTxBytes: number;
  totalBytes: number;
  averagePerBucketBytes: number;
  peakBytes: number;
  peakLabel: string;
  projectedMonthlyBytes: number;
  availableTargets: Array<{ id: string; name: string; subtitle: string }>;
  series: UsageSeriesPoint[];
  summaries: UsageEntitySummary[];
  note?: string;
}

export interface ApiErrorBody {
  code: string;
  error: string;
  suggestSimulation?: boolean;
}

export interface ServerConfigInfo {
  defaultHost: string;
  defaultUsername: string;
  defaultProtocol: 'http' | 'https';
  allowedHosts: string[];
}
