import type {
  ConnectedClient,
  RouterInterface,
  RouterSnapshot,
  SystemLogEntry,
  TrafficSample,
  UsageBucketEntry,
  UsageDimension,
  UsageEntityRecord,
  UsageGranularity,
  UsageReportResponse,
  WirelessRadio,
} from '../src/shared/types.ts';
import { buildUsageReport } from '../src/shared/usageUtils.ts';

const MONTH_SHORT_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function formatClock(date: Date): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  const s = String(date.getSeconds()).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function generateBuckets(
  now: Date,
  scaleRxBytes: number,
  scaleTxBytes: number,
  seed: number,
): { hourly: UsageBucketEntry[]; daily: UsageBucketEntry[]; monthly: UsageBucketEntry[] } {
  const hourly: UsageBucketEntry[] = [];
  for (let i = 23; i >= 0; i -= 1) {
    const dt = new Date(now.getTime() - i * 3_600_000);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    const h = String(dt.getHours()).padStart(2, '0');
    const hourNum = dt.getHours();
    // Realistic diurnal pattern (low overnight, peaks evening 19:00-22:00)
    const diurnal =
      hourNum >= 19 && hourNum <= 22
        ? 1.55
        : hourNum >= 9 && hourNum <= 18
          ? 1.15
          : hourNum >= 1 && hourNum <= 6
            ? 0.32
            : 0.78;
    const jitter = 0.85 + (((i * 37 + seed * 19) % 31) / 100);
    hourly.push({
      bucketKey: `${y}-${m}-${d}T${h}`,
      label: `${h}:00`,
      rxBytes: Math.round(scaleRxBytes * diurnal * jitter),
      txBytes: Math.round(scaleTxBytes * diurnal * (0.9 + ((i + seed) % 15) / 100)),
    });
  }

  const daily: UsageBucketEntry[] = [];
  for (let i = 29; i >= 0; i -= 1) {
    const dt = new Date(now.getTime() - i * 86_400_000);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    const monthShort = MONTH_SHORT_ID[dt.getMonth()] ?? m;
    const isWeekend = dt.getDay() === 0 || dt.getDay() === 6;
    const factor = (isWeekend ? 1.28 : 0.96) * (0.82 + (((i * 23 + seed * 11) % 37) / 100));
    daily.push({
      bucketKey: `${y}-${m}-${d}`,
      label: `${d} ${monthShort}`,
      rxBytes: Math.round(scaleRxBytes * 22 * factor),
      txBytes: Math.round(scaleTxBytes * 22 * factor * 0.95),
    });
  }

  const monthly: UsageBucketEntry[] = [];
  for (let i = 11; i >= 0; i -= 1) {
    const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const monthShort = MONTH_SHORT_ID[dt.getMonth()] ?? m;
    const growth = 0.8 + ((11 - i) * 0.032);
    const seasonal = 0.9 + (((i * 17 + seed * 7) % 21) / 100);
    monthly.push({
      bucketKey: `${y}-${m}`,
      label: `${monthShort} ${y}`,
      rxBytes: Math.round(scaleRxBytes * 22 * 30 * growth * seasonal),
      txBytes: Math.round(scaleTxBytes * 22 * 30 * growth * seasonal * 0.94),
    });
  }

  return { hourly, daily, monthly };
}

export class RouterSimulationEngine {
  private readonly host: string;
  private startUptimeSeconds = 6 * 86400 + 8 * 3600 + 19 * 60 + 40;
  private createdAtMs = Date.now();
  private tickCount = 0;
  private rebootUntilMs = 0;
  private trafficHistory: TrafficSample[] = [];
  private interfaces: RouterInterface[] = [];
  private radios: WirelessRadio[] = [];
  private clients: ConnectedClient[] = [];
  private logs: SystemLogEntry[] = [];
  private usageRecords: UsageEntityRecord[] = [];
  private logCounter = 100;

  constructor(host: string) {
    this.host = host;
    this.initSeedData();
  }

  private initSeedData(): void {
    const now = Date.now();
    this.trafficHistory = [];
    for (let i = 24; i >= 1; i -= 1) {
      const pointTime = new Date(now - i * 2000);
      const wave = Math.sin((24 - i) * 0.45);
      const rx = Math.round(7_800_000 + wave * 2_900_000 + ((i * 733) % 1_200_000));
      const tx = Math.round(2_450_000 + Math.cos((24 - i) * 0.35) * 920_000 + ((i * 317) % 450_000));
      const cpu = Math.min(82, Math.max(6, Math.round(14 + wave * 6 + (i % 4))));
      this.trafficHistory.push({
        timestamp: pointTime.toISOString(),
        label: formatClock(pointTime),
        rxBytesPerSec: Math.max(500_000, rx),
        txBytesPerSec: Math.max(200_000, tx),
        cpuPercent: cpu,
      });
    }

    this.interfaces = [
      {
        name: 'wan',
        label: 'Port eth0 (WAN)',
        device: 'eth0',
        protocol: 'dhcp',
        status: 'up',
        ipAddress: '103.144.82.19',
        gateway: '103.144.82.1',
        dns: ['1.1.1.1', '8.8.8.8'],
        macAddress: '52:54:00:20:01:00',
        rxBytes: 184_620_190_000,
        txBytes: 49_480_510_000,
        rxRateBps: 8_450_000,
        txRateBps: 2_620_000,
        uptimeSeconds: this.startUptimeSeconds - 42,
        canToggle: true,
        tags: ['uplink', 'wan'],
      },
      {
        name: 'lan',
        label: 'LAN Bridge (br-lan)',
        device: 'br-lan',
        protocol: 'static',
        status: 'up',
        ipAddress: this.host,
        gateway: this.host,
        dns: [this.host],
        macAddress: '52:54:00:20:01:01',
        rxBytes: 51_910_000_000,
        txBytes: 186_240_000_000,
        rxRateBps: 2_590_000,
        txRateBps: 8_380_000,
        uptimeSeconds: this.startUptimeSeconds,
        canToggle: false,
        tags: ['core', 'lan'],
      },
      {
        name: 'eth1',
        label: 'Port eth1 (Trunk Kantor)',
        device: 'eth1',
        protocol: 'ethernet',
        status: 'up',
        ipAddress: '192.168.20.1',
        gateway: '-',
        dns: [],
        macAddress: '52:54:00:20:01:02',
        rxBytes: 31_450_300_000,
        txBytes: 112_710_800_000,
        rxRateBps: 1_580_000,
        txRateBps: 4_820_000,
        uptimeSeconds: this.startUptimeSeconds - 18,
        canToggle: true,
        tags: ['vlan-10', 'office'],
      },
      {
        name: 'eth2',
        label: 'Port eth2 (Server / NAS)',
        device: 'eth2',
        protocol: 'ethernet',
        status: 'up',
        ipAddress: '192.168.20.1',
        gateway: '-',
        dns: [],
        macAddress: '52:54:00:20:01:03',
        rxBytes: 18_180_200_000,
        txBytes: 58_940_100_000,
        rxRateBps: 810_000,
        txRateBps: 2_640_000,
        uptimeSeconds: this.startUptimeSeconds - 21,
        canToggle: true,
        tags: ['vlan-20', 'storage'],
      },
      {
        name: 'eth3',
        label: 'Port eth3 (Tamu / DMZ)',
        device: 'eth3',
        protocol: 'static',
        status: 'up',
        ipAddress: '192.168.30.1',
        gateway: '-',
        dns: ['1.1.1.1'],
        macAddress: '52:54:00:20:01:04',
        rxBytes: 4_920_400_000,
        txBytes: 16_280_100_000,
        rxRateBps: 210_000,
        txRateBps: 920_000,
        uptimeSeconds: this.startUptimeSeconds - 60,
        canToggle: true,
        tags: ['guest', 'dmz'],
      },
      {
        name: 'wg0',
        label: 'WireGuard VPN (wg0)',
        device: 'wg0',
        protocol: 'wireguard',
        status: 'down',
        ipAddress: '10.66.0.1/24',
        gateway: '-',
        dns: ['1.1.1.1'],
        macAddress: '-',
        rxBytes: 2_240_900_000,
        txBytes: 1_980_400_000,
        rxRateBps: 0,
        txRateBps: 0,
        uptimeSeconds: 0,
        canToggle: true,
        tags: ['vpn'],
      },
    ];

    this.radios = [
      {
        id: 'ap-office-5g',
        band: '5ghz',
        ssid: 'Kantor-5G (Bridge AP)',
        channel: 36,
        frequencyMhz: 5180,
        txPowerDbm: 22,
        bitrateMbps: 1201,
        encryption: 'WPA3-SAE / WPA2',
        status: 'up',
        connectedCount: 3,
        noiseDbm: -92,
      },
      {
        id: 'ap-guest-24g',
        band: '2.4ghz',
        ssid: 'Tamu-24G (Bridge AP)',
        channel: 6,
        frequencyMhz: 2437,
        txPowerDbm: 20,
        bitrateMbps: 300,
        encryption: 'WPA2-PSK (CCMP)',
        status: 'up',
        connectedCount: 2,
        noiseDbm: -88,
      },
    ];

    this.clients = [
      {
        mac: '00:E0:4C:68:14:9A',
        hostname: 'NAS-Kantor-Bay2',
        ipAddress: '192.168.20.15',
        band: 'lan',
        interfaceName: 'eth2',
        signalDbm: null,
        rxRateMbps: 2500,
        txRateMbps: 2500,
        rxBytes: 82_400_000_000,
        txBytes: 121_800_000_000,
        leaseRemainingSeconds: 0,
        connectedSinceSeconds: 510400,
        canDisconnect: false,
      },
      {
        mac: 'D8:5E:D3:81:2A:44',
        hostname: 'Workstation-Design',
        ipAddress: '192.168.20.110',
        band: 'lan',
        interfaceName: 'eth1',
        signalDbm: null,
        rxRateMbps: 1000,
        txRateMbps: 1000,
        rxBytes: 54_140_000_000,
        txBytes: 19_950_000_000,
        leaseRemainingSeconds: 0,
        connectedSinceSeconds: 262000,
        canDisconnect: false,
      },
      {
        mac: 'A4:83:E7:4C:19:08',
        hostname: 'MacBook-Pro-Arif',
        ipAddress: '192.168.20.104',
        band: '5ghz',
        interfaceName: 'eth1',
        signalDbm: -48,
        rxRateMbps: 866,
        txRateMbps: 780,
        rxBytes: 24_820_000_000,
        txBytes: 6_410_000_000,
        leaseRemainingSeconds: 38420,
        connectedSinceSeconds: 18420,
        canDisconnect: true,
      },
      {
        mac: '52:54:00:AB:10:22',
        hostname: 'VM-Database-Lokal',
        ipAddress: '192.168.20.22',
        band: 'lan',
        interfaceName: 'eth2',
        signalDbm: null,
        rxRateMbps: 10000,
        txRateMbps: 10000,
        rxBytes: 19_500_000_000,
        txBytes: 14_200_000_000,
        leaseRemainingSeconds: 0,
        connectedSinceSeconds: 492000,
        canDisconnect: false,
      },
      {
        mac: '7C:2A:DB:90:5F:12',
        hostname: 'iPhone-15-Dina',
        ipAddress: '192.168.20.118',
        band: '5ghz',
        interfaceName: 'eth1',
        signalDbm: -56,
        rxRateMbps: 540,
        txRateMbps: 480,
        rxBytes: 9_340_000_000,
        txBytes: 1_820_000_000,
        leaseRemainingSeconds: 29110,
        connectedSinceSeconds: 9820,
        canDisconnect: true,
      },
      {
        mac: '98:FA:9B:11:6E:73',
        hostname: 'SmartTV-Meeting',
        ipAddress: '192.168.20.125',
        band: '5ghz',
        interfaceName: 'eth1',
        signalDbm: -63,
        rxRateMbps: 433,
        txRateMbps: 325,
        rxBytes: 28_910_000_000,
        txBytes: 620_000_000,
        leaseRemainingSeconds: 41200,
        connectedSinceSeconds: 25400,
        canDisconnect: true,
      },
      {
        mac: 'B8:27:EB:45:71:C9',
        hostname: 'CCTV-Lobi-IP',
        ipAddress: '192.168.30.32',
        band: '2.4ghz',
        interfaceName: 'eth3',
        signalDbm: -68,
        rxRateMbps: 72,
        txRateMbps: 65,
        rxBytes: 1_440_000_000,
        txBytes: 9_820_000_000,
        leaseRemainingSeconds: 31800,
        connectedSinceSeconds: 88200,
        canDisconnect: true,
      },
      {
        mac: '5C:CF:7F:33:8D:2B',
        hostname: 'Printer-Tamu-WiFi',
        ipAddress: '192.168.30.49',
        band: '2.4ghz',
        interfaceName: 'eth3',
        signalDbm: -75,
        rxRateMbps: 65,
        txRateMbps: 52,
        rxBytes: 520_000_000,
        txBytes: 180_000_000,
        leaseRemainingSeconds: 35600,
        connectedSinceSeconds: 44800,
        canDisconnect: true,
      },
    ];

    this.logs = [
      {
        id: 'log-1',
        timestamp: formatClock(new Date(now - 15 * 60_000)),
        severity: 'info',
        facility: 'kernel',
        message: 'Linux version 6.12.23 (openwrt-25.12.7) x86_64 virtio_net eth0..eth3 ready',
      },
      {
        id: 'log-2',
        timestamp: formatClock(new Date(now - 12 * 60_000)),
        severity: 'info',
        facility: 'netifd',
        message: 'Interface eth0 (wan) is up with DHCP lease 103.144.82.19',
      },
      {
        id: 'log-3',
        timestamp: formatClock(new Date(now - 9 * 60_000)),
        severity: 'info',
        facility: 'dnsmasq-dhcp',
        message: 'DHCPACK(br-lan) 192.168.20.104 a4:83:e7:4c:19:08 MacBook-Pro-Arif',
      },
      {
        id: 'log-4',
        timestamp: formatClock(new Date(now - 6 * 60_000)),
        severity: 'warn',
        facility: 'nlbwmon',
        message: 'Snapshot hourly usage flushed for 4 active virtual ports and 8 hosts',
      },
      {
        id: 'log-5',
        timestamp: formatClock(new Date(now - 3 * 60_000)),
        severity: 'info',
        facility: 'uhttpd',
        message: 'uhttpd-mod-ubus 25.12.7 bounds-checked RPC session initialized',
      },
      {
        id: 'log-6',
        timestamp: formatClock(new Date(now - 45_000)),
        severity: 'err',
        facility: 'wireguard',
        message: 'wg0: Handshake retry paused (interface administrated down)',
      },
    ];

    this.initUsageHistory(new Date(now));
  }

  private initUsageHistory(now: Date): void {
    const portDefs: Array<{ id: string; name: string; subtitle: string; rxH: number; txH: number; seed: number }> = [
      { id: 'wan', name: 'Port eth0 (WAN)', subtitle: 'Uplink Internet · eth0', rxH: 1_950_000_000, txH: 540_000_000, seed: 3 },
      { id: 'eth1', name: 'Port eth1 (Trunk Kantor)', subtitle: 'VLAN 10 · Office LAN', rxH: 1_120_000_000, txH: 310_000_000, seed: 7 },
      { id: 'eth2', name: 'Port eth2 (Server / NAS)', subtitle: 'VLAN 20 · Storage & VM', rxH: 640_000_000, txH: 220_000_000, seed: 11 },
      { id: 'eth3', name: 'Port eth3 (Tamu / DMZ)', subtitle: '192.168.30.0/24 · Guest', rxH: 190_000_000, txH: 65_000_000, seed: 17 },
      { id: 'wg0', name: 'WireGuard VPN (wg0)', subtitle: 'Tunnel 10.66.0.1/24', rxH: 48_000_000, txH: 34_000_000, seed: 23 },
    ];

    const userDefs: Array<{ id: string; name: string; subtitle: string; rxH: number; txH: number; seed: number }> = [
      { id: '00:E0:4C:68:14:9A', name: 'NAS-Kantor-Bay2', subtitle: '192.168.20.15 · eth2', rxH: 580_000_000, txH: 410_000_000, seed: 2 },
      { id: 'D8:5E:D3:81:2A:44', name: 'Workstation-Design', subtitle: '192.168.20.110 · eth1', rxH: 490_000_000, txH: 165_000_000, seed: 5 },
      { id: '98:FA:9B:11:6E:73', name: 'SmartTV-Meeting', subtitle: '192.168.20.125 · eth1', rxH: 340_000_000, txH: 18_000_000, seed: 9 },
      { id: 'A4:83:E7:4C:19:08', name: 'MacBook-Pro-Arif', subtitle: '192.168.20.104 · eth1', rxH: 280_000_000, txH: 82_000_000, seed: 13 },
      { id: '52:54:00:AB:10:22', name: 'VM-Database-Lokal', subtitle: '192.168.20.22 · eth2', rxH: 195_000_000, txH: 140_000_000, seed: 15 },
      { id: '7C:2A:DB:90:5F:12', name: 'iPhone-15-Dina', subtitle: '192.168.20.118 · eth1', rxH: 135_000_000, txH: 29_000_000, seed: 19 },
      { id: 'B8:27:EB:45:71:C9', name: 'CCTV-Lobi-IP', subtitle: '192.168.30.32 · eth3', rxH: 28_000_000, txH: 145_000_000, seed: 21 },
      { id: '5C:CF:7F:33:8D:2B', name: 'Printer-Tamu-WiFi', subtitle: '192.168.30.49 · eth3', rxH: 16_000_000, txH: 6_500_000, seed: 29 },
    ];

    this.usageRecords = [
      ...portDefs.map((p) => ({
        id: p.id,
        name: p.name,
        subtitle: p.subtitle,
        kind: 'port' as const,
        ...generateBuckets(now, p.rxH, p.txH, p.seed),
      })),
      ...userDefs.map((u) => ({
        id: u.id,
        name: u.name,
        subtitle: u.subtitle,
        kind: 'user' as const,
        ...generateBuckets(now, u.rxH, u.txH, u.seed),
      })),
    ];
  }

  private pushLog(severity: SystemLogEntry['severity'], facility: string, message: string): void {
    this.logCounter += 1;
    this.logs.unshift({
      id: `log-${this.logCounter}`,
      timestamp: formatClock(new Date()),
      severity,
      facility,
      message,
    });
    if (this.logs.length > 60) {
      this.logs.length = 60;
    }
  }

  private advanceTick(): void {
    this.tickCount += 1;
    const now = new Date();
    const isRebooting = Date.now() < this.rebootUntilMs;
    const wan = this.interfaces.find((item) => item.name === 'wan');
    const wanUp = !isRebooting && wan?.status === 'up';

    const waveA = Math.sin(this.tickCount * 0.65);
    const waveB = Math.cos(this.tickCount * 0.42);
    const rxRate = wanUp
      ? Math.max(850_000, Math.round(8_100_000 + waveA * 3_100_000 + ((this.tickCount * 419) % 1_100_000)))
      : 0;
    const txRate = wanUp
      ? Math.max(250_000, Math.round(2_480_000 + waveB * 920_000 + ((this.tickCount * 223) % 450_000)))
      : 0;
    const cpu = isRebooting
      ? 91
      : Math.min(86, Math.max(5, Math.round(14 + waveA * 6 + ((this.tickCount * 3) % 5))));

    this.trafficHistory.push({
      timestamp: now.toISOString(),
      label: formatClock(now),
      rxBytesPerSec: rxRate,
      txBytesPerSec: txRate,
      cpuPercent: cpu,
    });
    if (this.trafficHistory.length > 30) {
      this.trafficHistory.shift();
    }

    for (const iface of this.interfaces) {
      if (isRebooting || iface.status !== 'up') {
        iface.rxRateBps = 0;
        iface.txRateBps = 0;
        continue;
      }
      if (iface.name === 'wan') {
        iface.rxRateBps = rxRate;
        iface.txRateBps = txRate;
      } else if (iface.name === 'lan') {
        iface.rxRateBps = txRate;
        iface.txRateBps = rxRate;
      } else if (iface.name === 'eth1') {
        iface.rxRateBps = Math.round(txRate * 0.62);
        iface.txRateBps = Math.round(rxRate * 0.58);
      } else if (iface.name === 'eth2') {
        iface.rxRateBps = Math.round(txRate * 0.28);
        iface.txRateBps = Math.round(rxRate * 0.31);
      } else if (iface.name === 'eth3') {
        iface.rxRateBps = Math.round(txRate * 0.1);
        iface.txRateBps = Math.round(rxRate * 0.11);
      } else if (iface.name === 'wg0') {
        iface.rxRateBps = Math.round(rxRate * 0.08);
        iface.txRateBps = Math.round(txRate * 0.12);
      }
      iface.rxBytes += iface.rxRateBps * 2;
      iface.txBytes += iface.txRateBps * 2;
      iface.uptimeSeconds += 2;
    }

    for (const client of this.clients) {
      if (client.leaseRemainingSeconds > 0) {
        client.leaseRemainingSeconds = Math.max(60, client.leaseRemainingSeconds - 2);
      }
      client.connectedSinceSeconds += 2;
      if (wanUp) {
        const share = client.band === 'lan' ? 0.16 : client.band === '5ghz' ? 0.12 : 0.04;
        client.rxBytes += Math.round(rxRate * share * 2);
        client.txBytes += Math.round(txRate * share * 2);
      }
    }

    for (const radio of this.radios) {
      radio.connectedCount = this.clients.filter((c) => c.band === radio.band).length;
    }
  }

  public getSnapshot(): RouterSnapshot {
    this.advanceTick();
    const elapsedSeconds = Math.floor((Date.now() - this.createdAtMs) / 1000);
    const isRebooting = Date.now() < this.rebootUntilMs;
    const latest = this.trafficHistory[this.trafficHistory.length - 1];
    const memTotal = 2048 * 1024 * 1024;
    const memUsed = Math.round((412 + Math.sin(this.tickCount * 0.3) * 28) * 1024 * 1024);
    const memCached = Math.round(186 * 1024 * 1024);

    return {
      mode: 'simulation',
      host: this.host,
      fetchedAt: new Date().toISOString(),
      overview: {
        hostname: 'OpenWrt-VM',
        model: 'QEMU Standard PC (x86/64 VM · Simulasi)',
        architecture: 'x86_64 Virtual Machine (4 vCPU)',
        firmware: 'OpenWrt 25.12.7 r29104-8b2c4e1a09',
        kernel: '6.12.23',
        uptimeSeconds: isRebooting ? 4 : this.startUptimeSeconds + elapsedSeconds,
        localTime: new Date().toLocaleString('id-ID'),
        cpuUsagePercent: latest ? latest.cpuPercent : 14,
        loadAverage: [
          Number((0.18 + Math.abs(Math.sin(this.tickCount * 0.4)) * 0.22).toFixed(2)),
          0.24,
          0.21,
        ],
        memoryTotalBytes: memTotal,
        memoryUsedBytes: memUsed,
        memoryCachedBytes: memCached,
        storageTotalBytes: 2048 * 1024 * 1024,
        storageUsedBytes: 184 * 1024 * 1024,
        temperatureCelsius: null,
        rebooting: isRebooting,
        isVirtualMachine: true,
        packageManager: 'apk',
      },
      trafficHistory: [...this.trafficHistory],
      interfaces: this.interfaces.map((iface) => ({
        ...iface,
        dns: [...iface.dns],
        tags: iface.tags ? [...iface.tags] : undefined,
      })),
      radios: this.radios.map((r) => ({ ...r })),
      clients: this.clients.map((c) => ({ ...c })),
      logs: this.logs.map((l) => ({ ...l })),
      warnings: isRebooting
        ? ['VM OpenWrt sedang memulai ulang (simulasi). Koneksi akan pulih dalam beberapa detik.']
        : [],
    };
  }

  public getUsageReport(
    granularity: UsageGranularity,
    dimension: UsageDimension,
    target = 'all',
  ): UsageReportResponse {
    return buildUsageReport(this.usageRecords, {
      mode: 'simulation',
      host: this.host,
      granularity,
      dimension,
      target,
      note: 'Data simulasi lengkap untuk OpenWrt 25.12.7 VM (4 port virtual & 8 perangkat aktif) guna pratinjau analisis kebutuhan bulanan.',
    });
  }

  public toggleInterface(name: string): RouterInterface | null {
    const iface = this.interfaces.find((item) => item.name === name);
    if (!iface || !iface.canToggle) {
      return null;
    }
    iface.status = iface.status === 'up' ? 'down' : 'up';
    if (iface.status === 'down') {
      iface.rxRateBps = 0;
      iface.txRateBps = 0;
      iface.uptimeSeconds = 0;
      this.pushLog('warn', 'netifd', `Interface '${iface.name}' (${iface.device}) dinonaktifkan oleh admin.`);
    } else {
      iface.uptimeSeconds = 1;
      this.pushLog('info', 'netifd', `Interface '${iface.name}' (${iface.device}) kembali aktif.`);
    }
    return {
      ...iface,
      dns: [...iface.dns],
      tags: iface.tags ? [...iface.tags] : undefined,
    };
  }

  public disconnectClient(mac: string): ConnectedClient | null {
    const normalized = mac.trim().toLowerCase();
    const index = this.clients.findIndex((c) => c.mac.toLowerCase() === normalized);
    if (index === -1) {
      return null;
    }
    const target = this.clients[index];
    if (!target.canDisconnect) {
      return null;
    }
    this.clients.splice(index, 1);
    this.pushLog(
      'info',
      'hostapd',
      `${target.interfaceName}: AP-STA-DISCONNECTED ${target.mac.toLowerCase()} (${target.hostname})`,
    );
    return target;
  }

  public triggerReboot(): void {
    this.rebootUntilMs = Date.now() + 6000;
    this.startUptimeSeconds = 0;
    this.createdAtMs = Date.now() + 6000;
    this.pushLog('warn', 'procd', 'Permintaan reboot diterima dari admin. Memulai ulang VM OpenWrt 25.12.7...');
  }
}
