import { buildUbusUrl } from '../src/shared/openwrtUtils.ts';
import type {
  ConnectedClient,
  LogSeverity,
  RouterInterface,
  RouterSnapshot,
  SystemLogEntry,
  TrafficSample,
  WirelessRadio,
} from '../src/shared/types.ts';

const DEFAULT_TIMEOUT_MS = 2500;
const EMPTY_SESSION = '00000000000000000000000000000000';

export interface LiveConnectionContext {
  host: string;
  protocol: 'http' | 'https';
  port?: number;
  ubusSession: string;
  trafficHistory: TrafficSample[];
  prevCounters: Record<string, { rx: number; tx: number; ts: number }>;
}

interface UbusJsonRpcResponse {
  jsonrpc: string;
  id: number;
  result?: [number, Record<string, unknown>?];
  error?: { code: number; message: string };
}

function formatClock(date: Date): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  const s = String(date.getSeconds()).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

async function ubusCall(
  ubusUrl: string,
  session: string,
  object: string,
  method: string,
  params: Record<string, unknown> = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<{ status: number; data: Record<string, unknown> }> {
  const response = await fetch(ubusUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'call',
      params: [session, object, method, params],
    }),
  });

  if (!response.ok) {
    throw new Error(`HTTP_${response.status}`);
  }

  const payload = (await response.json()) as UbusJsonRpcResponse;
  if (payload.error) {
    throw new Error(`UBUS_${payload.error.code}_${payload.error.message}`);
  }
  if (!payload.result || !Array.isArray(payload.result)) {
    throw new Error('UBUS_INVALID_RESPONSE');
  }
  return {
    status: payload.result[0],
    data: (payload.result[1] ?? {}) as Record<string, unknown>,
  };
}

export async function openwrtLogin(
  host: string,
  protocol: 'http' | 'https',
  port: number | undefined,
  username: string,
  password: string,
): Promise<{ ok: true; ubusSession: string } | { ok: false; code: 'UNREACHABLE' | 'AUTH_FAILED'; message: string }> {
  const url = buildUbusUrl(host, protocol, port);
  try {
    const res = await ubusCall(url, EMPTY_SESSION, 'session', 'login', {
      username,
      password,
      timeout: 3600,
    });
    if (res.status !== 0 || typeof res.data.ubus_rpc_session !== 'string') {
      return {
        ok: false,
        code: 'AUTH_FAILED',
        message: 'Nama pengguna atau kata sandi router ditolak oleh OpenWrt.',
      };
    }
    return { ok: true, ubusSession: res.data.ubus_rpc_session };
  } catch {
    return {
      ok: false,
      code: 'UNREACHABLE',
      message: `Router ${host} tidak dapat dijangkau melalui ubus (${url}). Pastikan server berjalan di jaringan LAN yang sama dan paket rpcd-mod-luci / uhttpd aktif.`,
    };
  }
}

export async function openwrtLogout(ctx: LiveConnectionContext): Promise<void> {
  try {
    const url = buildUbusUrl(ctx.host, ctx.protocol, ctx.port);
    await ubusCall(url, ctx.ubusSession, 'session', 'destroy', {});
  } catch {
    // Ignore logout failures when router is unreachable or session already expired
  }
}

function asRecord(val: unknown): Record<string, unknown> {
  return val && typeof val === 'object' ? (val as Record<string, unknown>) : {};
}

function asNumber(val: unknown, fallback = 0): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function asString(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val : fallback;
}

export async function fetchOpenWrtSnapshot(ctx: LiveConnectionContext): Promise<RouterSnapshot> {
  const url = buildUbusUrl(ctx.host, ctx.protocol, ctx.port);
  const warnings: string[] = [];

  // OpenWrt 25.12.7 note: strictly call typed authenticated RPC methods (never unauthenticated `list`).
  const [boardRes, infoRes, ifRes, devRes, wirelessRes, leaseRes, hostHintsRes, logRes] =
    await Promise.allSettled([
      ubusCall(url, ctx.ubusSession, 'system', 'board'),
      ubusCall(url, ctx.ubusSession, 'system', 'info'),
      ubusCall(url, ctx.ubusSession, 'network.interface', 'dump'),
      ubusCall(url, ctx.ubusSession, 'network.device', 'status'),
      ubusCall(url, ctx.ubusSession, 'network.wireless', 'status'),
      ubusCall(url, ctx.ubusSession, 'luci-rpc', 'getDHCPLeases'),
      ubusCall(url, ctx.ubusSession, 'luci-rpc', 'getHostHints'),
      ubusCall(url, ctx.ubusSession, 'log', 'read', { lines: 40, stream: false }),
    ]);

  const board = boardRes.status === 'fulfilled' && boardRes.value.status === 0 ? boardRes.value.data : {};
  const info = infoRes.status === 'fulfilled' && infoRes.value.status === 0 ? infoRes.value.data : {};
  const release = asRecord(board.release);
  const memory = asRecord(info.memory);
  const rootFs = asRecord(info.root);
  const loadRaw = Array.isArray(info.load) ? info.load : [0, 0, 0];

  const loadAverage: [number, number, number] = [
    Number((asNumber(loadRaw[0]) / 65536).toFixed(2)),
    Number((asNumber(loadRaw[1]) / 65536).toFixed(2)),
    Number((asNumber(loadRaw[2]) / 65536).toFixed(2)),
  ];

  const modelStr = asString(board.model, 'OpenWrt Router');
  const systemStr = asString(board.system, '-');
  const firmwareStr = asString(release.description, 'OpenWrt');
  const versionStr = asString(release.version, '');
  const isVirtualMachine = /qemu|kvm|vmware|virtualbox|proxmox|hyper-v|bochs|virtual|x86\/64/i.test(
    `${modelStr} ${systemStr} ${asString(release.target)}`,
  );
  // OpenWrt 25.12+ uses apk package manager instead of opkg
  const packageManager: 'apk' | 'opkg' =
    /^25\.|^26\.|25\.12/.test(versionStr) || /25\.12|26\./.test(firmwareStr) ? 'apk' : 'opkg';

  const nowMs = Date.now();
  const deviceStats = devRes.status === 'fulfilled' && devRes.value.status === 0 ? devRes.value.data : {};
  const ifaceListRaw =
    ifRes.status === 'fulfilled' && ifRes.value.status === 0 && Array.isArray(ifRes.value.data.interface)
      ? (ifRes.value.data.interface as Array<Record<string, unknown>>)
      : [];

  let totalWanRxRate = 0;
  let totalWanTxRate = 0;
  const coveredDevices = new Set<string>();

  const interfaces: RouterInterface[] = ifaceListRaw
    .filter((entry) => asString(entry.interface) !== 'loopback')
    .map((entry) => {
      const name = asString(entry.interface);
      const l3Device = asString(entry.l3_device) || asString(entry.device);
      if (l3Device) coveredDevices.add(l3Device);
      const devData = asRecord(deviceStats[l3Device]);
      const stats = asRecord(devData.statistics);
      const rxBytes = asNumber(stats.rx_bytes);
      const txBytes = asNumber(stats.tx_bytes);

      const prev = ctx.prevCounters[name];
      let rxRateBps = 0;
      let txRateBps = 0;
      if (prev && nowMs > prev.ts) {
        const dtSec = (nowMs - prev.ts) / 1000;
        rxRateBps = Math.max(0, Math.round((rxBytes - prev.rx) / dtSec));
        txRateBps = Math.max(0, Math.round((txBytes - prev.tx) / dtSec));
      }
      ctx.prevCounters[name] = { rx: rxBytes, tx: txBytes, ts: nowMs };

      if (name === 'wan') {
        totalWanRxRate = rxRateBps;
        totalWanTxRate = txRateBps;
      }

      const ipv4Arr = Array.isArray(entry['ipv4-address']) ? (entry['ipv4-address'] as Array<Record<string, unknown>>) : [];
      const routesArr = Array.isArray(entry.route) ? (entry.route as Array<Record<string, unknown>>) : [];
      const dnsArr = Array.isArray(entry['dns-server']) ? (entry['dns-server'] as string[]) : [];
      const defaultRoute = routesArr.find((r) => asString(r.target) === '0.0.0.0');

      // OpenWrt 25.12 netifd adds config "tags" array to status dumps
      const rawTags = Array.isArray(entry.tags)
        ? entry.tags
        : Array.isArray(devData.tags)
          ? devData.tags
          : [];
      const tags = rawTags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0);

      return {
        name,
        label: name.toUpperCase(),
        device: l3Device || '-',
        protocol: asString(entry.proto, '-'),
        status: entry.up === true ? 'up' : 'down',
        ipAddress: ipv4Arr[0] ? asString(ipv4Arr[0].address, '-') : '-',
        gateway: defaultRoute ? asString(defaultRoute.nexthop, '-') : '-',
        dns: dnsArr,
        macAddress: asString(devData.macaddr, '-'),
        rxBytes,
        txBytes,
        rxRateBps,
        txRateBps,
        uptimeSeconds: asNumber(entry.uptime),
        canToggle: name !== 'lan',
        tags: tags.length > 0 ? tags : undefined,
      };
    });

  // Also include raw physical/virtual NIC ports from network.device.status (common on VM bridges/trunks)
  for (const [devName, rawDev] of Object.entries(deviceStats)) {
    if (coveredDevices.has(devName) || devName === 'lo' || devName.startsWith('ifb')) {
      continue;
    }
    if (!/^(eth|ens|enp|enx|br-|vlan|tun|tap|wg|pppoe)/i.test(devName)) {
      continue;
    }
    const devData = asRecord(rawDev);
    const stats = asRecord(devData.statistics);
    const rxBytes = asNumber(stats.rx_bytes);
    const txBytes = asNumber(stats.tx_bytes);
    const prev = ctx.prevCounters[devName];
    let rxRateBps = 0;
    let txRateBps = 0;
    if (prev && nowMs > prev.ts) {
      const dtSec = (nowMs - prev.ts) / 1000;
      rxRateBps = Math.max(0, Math.round((rxBytes - prev.rx) / dtSec));
      txRateBps = Math.max(0, Math.round((txBytes - prev.tx) / dtSec));
    }
    ctx.prevCounters[devName] = { rx: rxBytes, tx: txBytes, ts: nowMs };
    const rawTags = Array.isArray(devData.tags) ? devData.tags : [];
    const tags = rawTags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0);

    interfaces.push({
      name: devName,
      label: `Port ${devName}`,
      device: devName,
      protocol: asString(devData.type, 'ethernet'),
      status: devData.up === true ? 'up' : 'down',
      ipAddress: '-',
      gateway: '-',
      dns: [],
      macAddress: asString(devData.macaddr, '-'),
      rxBytes,
      txBytes,
      rxRateBps,
      txRateBps,
      uptimeSeconds: 0,
      canToggle: false,
      tags: tags.length > 0 ? tags : undefined,
    });
  }

  const cpuEstimate = Math.min(100, Math.max(1, Math.round(loadAverage[0] * 40)));
  ctx.trafficHistory.push({
    timestamp: new Date(nowMs).toISOString(),
    label: formatClock(new Date(nowMs)),
    rxBytesPerSec: totalWanRxRate,
    txBytesPerSec: totalWanTxRate,
    cpuPercent: cpuEstimate,
  });
  if (ctx.trafficHistory.length > 30) {
    ctx.trafficHistory.shift();
  }

  const radios: WirelessRadio[] = [];
  const clients: ConnectedClient[] = [];
  const wirelessMap = wirelessRes.status === 'fulfilled' && wirelessRes.value.status === 0 ? wirelessRes.value.data : {};

  for (const [radioId, rawRadio] of Object.entries(wirelessMap)) {
    const r = asRecord(rawRadio);
    const config = asRecord(r.config);
    const bandRaw = asString(config.band).toLowerCase();
    const is5g = bandRaw === '5g' || asNumber(config.channel) > 14;
    const ifaces = Array.isArray(r.interfaces) ? (r.interfaces as Array<Record<string, unknown>>) : [];
    const firstIf = ifaces[0] ?? {};
    const ifConfig = asRecord(firstIf.config);
    const ifName = asString(firstIf.ifname);

    let assocCount = 0;
    if (ifName) {
      try {
        const assocRes = await ubusCall(url, ctx.ubusSession, 'iwinfo', 'assoclist', { device: ifName });
        if (assocRes.status === 0 && Array.isArray(assocRes.data.results)) {
          const results = assocRes.data.results as Array<Record<string, unknown>>;
          assocCount = results.length;
          for (const sta of results) {
            const mac = asString(sta.mac).toUpperCase();
            if (!mac) continue;
            const rx = asRecord(sta.rx);
            const tx = asRecord(sta.tx);
            clients.push({
              mac,
              hostname: mac,
              ipAddress: '-',
              band: is5g ? '5ghz' : '2.4ghz',
              interfaceName: ifName,
              signalDbm: typeof sta.signal === 'number' ? sta.signal : null,
              rxRateMbps: Math.round(asNumber(rx.rate) / 1000),
              txRateMbps: Math.round(asNumber(tx.rate) / 1000),
              rxBytes: asNumber(rx.bytes),
              txBytes: asNumber(tx.bytes),
              leaseRemainingSeconds: 0,
              connectedSinceSeconds: asNumber(sta.connected_time),
              canDisconnect: true,
            });
          }
        }
      } catch {
        // iwinfo permission may be absent on VM or minimal builds
      }
    }

    radios.push({
      id: radioId,
      band: is5g ? '5ghz' : '2.4ghz',
      ssid: asString(ifConfig.ssid, radioId),
      channel: asNumber(config.channel, is5g ? 36 : 6),
      frequencyMhz: is5g ? 5180 : 2437,
      txPowerDbm: asNumber(config.txpower, 20),
      bitrateMbps: is5g ? 866 : 300,
      encryption: asString(ifConfig.encryption, 'none'),
      status: r.up === true ? 'up' : 'down',
      connectedCount: assocCount,
      noiseDbm: -90,
    });
  }

  // Merge DHCPv4 + DHCPv6 lease hostnames & IPs (OpenWrt 25.12 sanitized schema)
  const leaseData =
    leaseRes.status === 'fulfilled' && leaseRes.value.status === 0 ? leaseRes.value.data : {};
  const leaseArr = Array.isArray(leaseData.dhcp_leases)
    ? (leaseData.dhcp_leases as Array<Record<string, unknown>>)
    : [];
  const lease6Arr = Array.isArray(leaseData.dhcp6_leases)
    ? (leaseData.dhcp6_leases as Array<Record<string, unknown>>)
    : [];

  for (const lease of leaseArr) {
    const mac = asString(lease.macaddr).toUpperCase();
    const hostname = asString(lease.hostname, mac);
    const ipAddress = asString(lease.ipaddr, '-');
    const expires = asNumber(lease.expires);
    const existing = clients.find((c) => c.mac === mac);
    if (existing) {
      existing.hostname = hostname || existing.hostname;
      existing.ipAddress = ipAddress;
      existing.leaseRemainingSeconds = expires;
    } else if (mac) {
      clients.push({
        mac,
        hostname: hostname || mac,
        ipAddress,
        band: 'lan',
        interfaceName: 'br-lan',
        signalDbm: null,
        rxRateMbps: 1000,
        txRateMbps: 1000,
        rxBytes: 0,
        txBytes: 0,
        leaseRemainingSeconds: expires,
        connectedSinceSeconds: 0,
        canDisconnect: false,
      });
    }
  }

  // Fill static-IP or IPv6 clients via luci-rpc.getHostHints & dhcp6_leases
  for (const lease6 of lease6Arr) {
    const mac = asString(lease6.macaddr).toUpperCase();
    const hostname = asString(lease6.hostname, mac);
    if (!mac || clients.some((c) => c.mac === mac)) continue;
    const ip6Addrs = Array.isArray(lease6.ip6addrs) ? (lease6.ip6addrs as string[]) : [];
    clients.push({
      mac,
      hostname: hostname || mac,
      ipAddress: ip6Addrs[0] ?? asString(lease6.ip6addr, '-'),
      band: 'lan',
      interfaceName: 'br-lan',
      signalDbm: null,
      rxRateMbps: 1000,
      txRateMbps: 1000,
      rxBytes: 0,
      txBytes: 0,
      leaseRemainingSeconds: asNumber(lease6.expires),
      connectedSinceSeconds: 0,
      canDisconnect: false,
    });
  }

  if (hostHintsRes.status === 'fulfilled' && hostHintsRes.value.status === 0) {
    const hints = hostHintsRes.value.data;
    for (const [rawMac, rawHint] of Object.entries(hints)) {
      const mac = rawMac.toUpperCase();
      const hint = asRecord(rawHint);
      const name = asString(hint.name, mac);
      const ipaddrs = Array.isArray(hint.ipaddrs) ? (hint.ipaddrs as string[]) : [];
      const existing = clients.find((c) => c.mac === mac);
      if (existing) {
        if ((existing.hostname === existing.mac || !existing.hostname) && name) {
          existing.hostname = name;
        }
        if (existing.ipAddress === '-' && ipaddrs[0]) {
          existing.ipAddress = ipaddrs[0];
        }
      } else if (ipaddrs.length > 0 && /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac)) {
        clients.push({
          mac,
          hostname: name || mac,
          ipAddress: ipaddrs[0],
          band: 'lan',
          interfaceName: 'br-lan',
          signalDbm: null,
          rxRateMbps: 1000,
          txRateMbps: 1000,
          rxBytes: 0,
          txBytes: 0,
          leaseRemainingSeconds: 0,
          connectedSinceSeconds: 0,
          canDisconnect: false,
        });
      }
    }
  }

  const logs: SystemLogEntry[] = [];
  if (logRes.status === 'fulfilled' && logRes.value.status === 0 && Array.isArray(logRes.value.data.log)) {
    const rawLogs = logRes.value.data.log as Array<Record<string, unknown>>;
    rawLogs.slice(-40).reverse().forEach((entry, idx) => {
      const text = asString(entry.msg);
      const sevRaw = asNumber(entry.priority, 6);
      const severity: LogSeverity = sevRaw <= 3 ? 'err' : sevRaw === 4 ? 'warn' : 'info';
      const ts = asNumber(entry.time);
      logs.push({
        id: `live-log-${idx}`,
        timestamp: ts > 0 ? formatClock(new Date(ts * 1000)) : formatClock(new Date()),
        severity,
        facility: asString(entry.source, 'system'),
        message: text,
      });
    });
  } else {
    warnings.push('Sebagian log sistem tidak tersedia melalui RPC pada firmware ini.');
  }

  const memTotal = asNumber(memory.total);
  const memFree = asNumber(memory.free);
  const memCached = asNumber(memory.cached);
  const memUsed = Math.max(0, memTotal - memFree - memCached);

  return {
    mode: 'live',
    host: ctx.host,
    fetchedAt: new Date().toISOString(),
    overview: {
      hostname: asString(board.hostname, 'OpenWrt'),
      model: modelStr,
      architecture: systemStr,
      firmware: firmwareStr,
      kernel: asString(board.kernel, '-'),
      uptimeSeconds: asNumber(info.uptime),
      localTime: new Date().toLocaleString('id-ID'),
      cpuUsagePercent: cpuEstimate,
      loadAverage,
      memoryTotalBytes: memTotal,
      memoryUsedBytes: memUsed,
      memoryCachedBytes: memCached,
      storageTotalBytes: asNumber(rootFs.total) * 1024,
      storageUsedBytes: asNumber(rootFs.used) * 1024,
      temperatureCelsius: null,
      rebooting: false,
      isVirtualMachine,
      packageManager,
    },
    trafficHistory: [...ctx.trafficHistory],
    interfaces,
    radios,
    clients,
    logs,
    warnings,
  };
}

export async function toggleOpenWrtInterface(
  ctx: LiveConnectionContext,
  interfaceName: string,
  targetStatus: 'up' | 'down',
): Promise<boolean> {
  if (!/^[a-zA-Z0-9_-]{1,24}$/.test(interfaceName) || interfaceName === 'lan') {
    return false;
  }
  const url = buildUbusUrl(ctx.host, ctx.protocol, ctx.port);
  const res = await ubusCall(url, ctx.ubusSession, `network.interface.${interfaceName}`, targetStatus, {});
  return res.status === 0;
}

export async function disconnectOpenWrtClient(
  ctx: LiveConnectionContext,
  interfaceName: string,
  mac: string,
): Promise<boolean> {
  if (!/^[a-zA-Z0-9._-]{1,32}$/.test(interfaceName)) {
    return false;
  }
  if (!/^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(mac)) {
    return false;
  }
  const url = buildUbusUrl(ctx.host, ctx.protocol, ctx.port);
  const res = await ubusCall(url, ctx.ubusSession, `hostapd.${interfaceName}`, 'del_client', {
    addr: mac.toLowerCase(),
    reason: 5,
    deauth: true,
    ban_time: 10000,
  });
  return res.status === 0;
}

export async function rebootOpenWrtRouter(ctx: LiveConnectionContext): Promise<boolean> {
  const url = buildUbusUrl(ctx.host, ctx.protocol, ctx.port);
  const res = await ubusCall(url, ctx.ubusSession, 'system', 'reboot', {});
  return res.status === 0;
}
