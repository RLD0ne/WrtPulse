import fs from 'fs';
import path from 'path';
import type {
  RouterSnapshot,
  UsageBucketEntry,
  UsageDimension,
  UsageEntityRecord,
  UsageGranularity,
  UsageReportResponse,
} from '../src/shared/types.ts';
import { buildUsageReport } from '../src/shared/usageUtils.ts';

interface StoredEntity {
  id: string;
  name: string;
  subtitle: string;
  kind: UsageDimension;
  hourly: Record<string, { label: string; rxBytes: number; txBytes: number }>;
  daily: Record<string, { label: string; rxBytes: number; txBytes: number }>;
  monthly: Record<string, { label: string; rxBytes: number; txBytes: number }>;
}

interface HostStoreFile {
  version: number;
  entities: Record<string, StoredEntity>;
}

const MONTH_SHORT_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const BASE_DATA_DIR = path.resolve(process.cwd(), 'data');

function getBucketKeys(now: Date): {
  hourlyKey: string;
  hourlyLabel: string;
  dailyKey: string;
  dailyLabel: string;
  monthlyKey: string;
  monthlyLabel: string;
} {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const h = String(now.getHours()).padStart(2, '0');
  const monthShort = MONTH_SHORT_ID[now.getMonth()] ?? m;
  return {
    hourlyKey: `${y}-${m}-${d}T${h}`,
    hourlyLabel: `${h}:00`,
    dailyKey: `${y}-${m}-${d}`,
    dailyLabel: `${d} ${monthShort}`,
    monthlyKey: `${y}-${m}`,
    monthlyLabel: `${monthShort} ${y}`,
  };
}

function resolveSafeStorePath(host: string): string {
  const sanitized = host.replace(/[^0-9.]/g, '_');
  const targetPath = path.resolve(BASE_DATA_DIR, `usage-${sanitized}.json`);
  if (!targetPath.startsWith(BASE_DATA_DIR + path.sep)) {
    throw new Error('Path penyimpanan riwayat tidak valid.');
  }
  return targetPath;
}

function pruneMap(
  record: Record<string, { label: string; rxBytes: number; txBytes: number }>,
  maxKeys: number,
): void {
  const keys = Object.keys(record).sort();
  if (keys.length <= maxKeys) return;
  const toRemove = keys.length - maxKeys;
  for (let i = 0; i < toRemove; i += 1) {
    delete record[keys[i]];
  }
}

export class LiveUsageStore {
  private readonly host: string;
  private readonly entities: Record<string, StoredEntity> = {};
  private readonly lastPortCounters = new Map<string, { rx: number; tx: number }>();
  private readonly lastUserCounters = new Map<string, { rx: number; tx: number }>();
  private lastSaveMs = 0;

  constructor(host: string) {
    this.host = host;
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      const filePath = resolveSafeStorePath(this.host);
      if (!fs.existsSync(filePath)) return;
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<HostStoreFile>;
      if (parsed && parsed.entities && typeof parsed.entities === 'object') {
        Object.assign(this.entities, parsed.entities);
      }
    } catch {
      // Start fresh if store file is unreadable or not yet created
    }
  }

  private saveToDisk(force = false): void {
    const nowMs = Date.now();
    if (!force && nowMs - this.lastSaveMs < 30_000) return;
    this.lastSaveMs = nowMs;
    try {
      fs.mkdirSync(BASE_DATA_DIR, { recursive: true });
      const filePath = resolveSafeStorePath(this.host);
      const tmpPath = `${filePath}.tmp`;
      const data: HostStoreFile = {
        version: 1,
        entities: this.entities,
      };
      fs.writeFileSync(tmpPath, JSON.stringify(data), 'utf8');
      fs.renameSync(tmpPath, filePath);
    } catch {
      // Keep running in-memory if filesystem is read-only
    }
  }

  private addDelta(
    id: string,
    kind: UsageDimension,
    name: string,
    subtitle: string,
    rxDelta: number,
    txDelta: number,
    now: Date,
  ): void {
    const key = `${kind}:${id}`;
    let entity = this.entities[key];
    if (!entity) {
      entity = {
        id,
        name,
        subtitle,
        kind,
        hourly: {},
        daily: {},
        monthly: {},
      };
      this.entities[key] = entity;
    } else {
      entity.name = name;
      entity.subtitle = subtitle;
    }

    const bucket = getBucketKeys(now);
    const apply = (
      map: Record<string, { label: string; rxBytes: number; txBytes: number }>,
      bKey: string,
      label: string,
      limit: number,
    ) => {
      const existing = map[bKey];
      if (existing) {
        existing.rxBytes += rxDelta;
        existing.txBytes += txDelta;
      } else {
        map[bKey] = { label, rxBytes: rxDelta, txBytes: txDelta };
        pruneMap(map, limit);
      }
    };

    apply(entity.hourly, bucket.hourlyKey, bucket.hourlyLabel, 24);
    apply(entity.daily, bucket.dailyKey, bucket.dailyLabel, 30);
    apply(entity.monthly, bucket.monthlyKey, bucket.monthlyLabel, 12);
  }

  public recordSnapshot(snapshot: RouterSnapshot): void {
    const now = new Date();
    let changed = false;

    for (const iface of snapshot.interfaces) {
      const prev = this.lastPortCounters.get(iface.name);
      if (prev) {
        const rxDelta = iface.rxBytes >= prev.rx ? iface.rxBytes - prev.rx : iface.rxBytes;
        const txDelta = iface.txBytes >= prev.tx ? iface.txBytes - prev.tx : iface.txBytes;
        if (rxDelta > 0 || txDelta > 0) {
          this.addDelta(iface.name, 'port', iface.label, iface.device, rxDelta, txDelta, now);
          changed = true;
        }
      } else {
        // Register port immediately so it appears in dropdown/summary
        this.addDelta(iface.name, 'port', iface.label, iface.device, 0, 0, now);
        changed = true;
      }
      this.lastPortCounters.set(iface.name, { rx: iface.rxBytes, tx: iface.txBytes });
    }

    for (const client of snapshot.clients) {
      const prev = this.lastUserCounters.get(client.mac);
      if (prev) {
        const rxDelta = client.rxBytes >= prev.rx ? client.rxBytes - prev.rx : client.rxBytes;
        const txDelta = client.txBytes >= prev.tx ? client.txBytes - prev.tx : client.txBytes;
        if (rxDelta > 0 || txDelta > 0) {
          this.addDelta(
            client.mac,
            'user',
            client.hostname,
            `${client.ipAddress} · ${client.interfaceName}`,
            rxDelta,
            txDelta,
            now,
          );
          changed = true;
        }
      } else {
        this.addDelta(
          client.mac,
          'user',
          client.hostname,
          `${client.ipAddress} · ${client.interfaceName}`,
          0,
          0,
          now,
        );
        changed = true;
      }
      this.lastUserCounters.set(client.mac, { rx: client.rxBytes, tx: client.txBytes });
    }

    if (changed) {
      this.saveToDisk();
    }
  }

  public getReport(
    granularity: UsageGranularity,
    dimension: UsageDimension,
    target = 'all',
  ): UsageReportResponse {
    const toSortedBuckets = (
      map: Record<string, { label: string; rxBytes: number; txBytes: number }>,
    ): UsageBucketEntry[] =>
      Object.entries(map)
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([bucketKey, v]) => ({
          bucketKey,
          label: v.label,
          rxBytes: v.rxBytes,
          txBytes: v.txBytes,
        }));

    const records: UsageEntityRecord[] = Object.values(this.entities).map((e) => ({
      id: e.id,
      name: e.name,
      subtitle: e.subtitle,
      kind: e.kind,
      hourly: toSortedBuckets(e.hourly),
      daily: toSortedBuckets(e.daily),
      monthly: toSortedBuckets(e.monthly),
    }));

    return buildUsageReport(records, {
      mode: 'live',
      host: this.host,
      granularity,
      dimension,
      target,
      note:
        'Riwayat live diakumulasi otomatis dari selisih counter ubus setiap sesi pemantauan. Untuk histori penuh saat server tidak aktif, pasang paket nlbwmon di OpenWrt 25.12.7 menggunakan apk.',
    });
  }
}
