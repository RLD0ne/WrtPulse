import type {
  RouterSnapshot,
  UsageBucketEntry,
  UsageDimension,
  UsageEntityRecord,
  UsageGranularity,
  UsageReportResponse,
} from '../shared/types.ts';
import { buildUsageReport } from '../shared/usageUtils.ts';

interface StoredBucket {
  label: string;
  rxBytes: number;
  txBytes: number;
}

interface StoredEntity {
  id: string;
  name: string;
  subtitle: string;
  kind: UsageDimension;
  hourly: Record<string, StoredBucket>;
  daily: Record<string, StoredBucket>;
  monthly: Record<string, StoredBucket>;
}

interface StoredUsagePayload {
  version: number;
  entities: Record<string, StoredEntity>;
}

const MONTH_SHORT_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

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

function pruneMap(record: Record<string, StoredBucket>, maxKeys: number): void {
  const keys = Object.keys(record).sort();
  if (keys.length <= maxKeys) return;
  const toRemove = keys.length - maxKeys;
  for (let i = 0; i < toRemove; i += 1) {
    delete record[keys[i]];
  }
}

export class NativeUsageStore {
  private readonly host: string;
  private readonly storageKey: string;
  private readonly entities: Record<string, StoredEntity> = {};
  private readonly lastPortCounters = new Map<string, { rx: number; tx: number }>();
  private readonly lastUserCounters = new Map<string, { rx: number; tx: number }>();
  private lastSaveMs = 0;

  constructor(host: string) {
    this.host = host;
    const sanitized = host.replace(/[^0-9a-zA-Z._-]/g, '_');
    this.storageKey = `wrtpulse_usage_v1_${sanitized}`;
    this.load();
  }

  private load(): void {
    try {
      const raw = window.localStorage.getItem(this.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<StoredUsagePayload>;
      if (parsed && parsed.entities && typeof parsed.entities === 'object') {
        Object.assign(this.entities, parsed.entities);
      }
    } catch {
      // Ignore unreadable local cache and start accumulating fresh buckets
    }
  }

  private save(force = false): void {
    const nowMs = Date.now();
    if (!force && nowMs - this.lastSaveMs < 15_000) return;
    this.lastSaveMs = nowMs;
    try {
      const payload: StoredUsagePayload = {
        version: 1,
        entities: this.entities,
      };
      window.localStorage.setItem(this.storageKey, JSON.stringify(payload));
    } catch {
      // Ignore quota errors on restricted WebViews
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
    if (rxDelta <= 0 && txDelta <= 0) return;
    let entity = this.entities[id];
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
      this.entities[id] = entity;
    } else {
      entity.name = name;
      entity.subtitle = subtitle;
    }

    const keys = getBucketKeys(now);
    const applyBucket = (
      map: Record<string, StoredBucket>,
      key: string,
      label: string,
      maxKeys: number,
    ) => {
      const existing = map[key];
      if (existing) {
        existing.rxBytes += rxDelta;
        existing.txBytes += txDelta;
      } else {
        map[key] = { label, rxBytes: rxDelta, txBytes: txDelta };
      }
      pruneMap(map, maxKeys);
    };

    applyBucket(entity.hourly, keys.hourlyKey, keys.hourlyLabel, 24);
    applyBucket(entity.daily, keys.dailyKey, keys.dailyLabel, 30);
    applyBucket(entity.monthly, keys.monthlyKey, keys.monthlyLabel, 12);
  }

  public recordSnapshot(snapshot: RouterSnapshot): void {
    const now = new Date();
    let updated = false;

    for (const iface of snapshot.interfaces) {
      const key = `port:${iface.name}`;
      const prev = this.lastPortCounters.get(key);
      if (prev) {
        const rxDelta = iface.rxBytes >= prev.rx ? iface.rxBytes - prev.rx : iface.rxBytes;
        const txDelta = iface.txBytes >= prev.tx ? iface.txBytes - prev.tx : iface.txBytes;
        if (rxDelta > 0 || txDelta > 0) {
          this.addDelta(
            key,
            'port',
            iface.label,
            iface.device !== '-' ? `${iface.device} (${iface.protocol})` : iface.protocol,
            rxDelta,
            txDelta,
            now,
          );
          updated = true;
        }
      }
      this.lastPortCounters.set(key, { rx: iface.rxBytes, tx: iface.txBytes });
    }

    for (const client of snapshot.clients) {
      const key = `user:${client.mac.toUpperCase()}`;
      const prev = this.lastUserCounters.get(key);
      if (prev) {
        const rxDelta = client.rxBytes >= prev.rx ? client.rxBytes - prev.rx : client.rxBytes;
        const txDelta = client.txBytes >= prev.tx ? client.txBytes - prev.tx : client.txBytes;
        if (rxDelta > 0 || txDelta > 0) {
          this.addDelta(
            key,
            'user',
            client.hostname || client.mac,
            `${client.ipAddress} · ${client.mac}`,
            rxDelta,
            txDelta,
            now,
          );
          updated = true;
        }
      }
      this.lastUserCounters.set(key, { rx: client.rxBytes, tx: client.txBytes });
    }

    if (updated) {
      this.save(false);
    }
  }

  public getReport(
    granularity: UsageGranularity,
    dimension: UsageDimension,
    target = 'all',
  ): UsageReportResponse {
    const records: UsageEntityRecord[] = Object.values(this.entities).map((entity) => {
      const toSorted = (map: Record<string, StoredBucket>): UsageBucketEntry[] =>
        Object.entries(map)
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([bucketKey, val]) => ({
            bucketKey,
            label: val.label,
            rxBytes: val.rxBytes,
            txBytes: val.txBytes,
          }));
      return {
        id: entity.id,
        name: entity.name,
        subtitle: entity.subtitle,
        kind: entity.kind,
        hourly: toSorted(entity.hourly),
        daily: toSorted(entity.daily),
        monthly: toSorted(entity.monthly),
      };
    });

    return buildUsageReport(records, {
      mode: 'live',
      host: this.host,
      granularity,
      dimension,
      target,
      note: 'Riwayat mode native Android diakumulasi langsung dari router OpenWrt selama aplikasi aktif dan disimpan secara lokal di perangkat ini. Untuk pencatatan 24/7 saat HP tidak membuka aplikasi, aktifkan nlbwmon di OpenWrt.',
    });
  }
}
