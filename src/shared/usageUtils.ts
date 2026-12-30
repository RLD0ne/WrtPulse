import type {
  ConnectionMode,
  UsageDimension,
  UsageEntityRecord,
  UsageEntitySummary,
  UsageGranularity,
  UsageReportResponse,
  UsageSeriesPoint,
} from './types.ts';

export function isValidGranularity(value: unknown): value is UsageGranularity {
  return value === 'hourly' || value === 'daily' || value === 'monthly';
}

export function isValidDimension(value: unknown): value is UsageDimension {
  return value === 'port' || value === 'user';
}

export function getGranularityLabel(granularity: UsageGranularity): string {
  if (granularity === 'hourly') return 'Per Jam (24 Jam)';
  if (granularity === 'daily') return 'Harian (30 Hari)';
  return 'Bulanan (12 Bulan)';
}

export function getPeriodUnitLabel(granularity: UsageGranularity): string {
  if (granularity === 'hourly') return 'jam';
  if (granularity === 'daily') return 'hari';
  return 'bulan';
}

export function calculateProjectedMonthlyBytes(
  granularity: UsageGranularity,
  totalBytes: number,
  bucketCount: number,
  now: Date = new Date(),
): number {
  if (bucketCount <= 0 || totalBytes <= 0) {
    return 0;
  }
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  if (granularity === 'hourly') {
    const avgPerHour = totalBytes / bucketCount;
    return Math.round(avgPerHour * 24 * daysInMonth);
  }
  if (granularity === 'daily') {
    const avgPerDay = totalBytes / bucketCount;
    return Math.round(avgPerDay * daysInMonth);
  }
  // Monthly: average of recorded months gives realistic monthly capacity baseline
  return Math.round(totalBytes / bucketCount);
}

export function buildUsageReport(
  records: UsageEntityRecord[],
  options: {
    mode: ConnectionMode;
    host: string;
    granularity: UsageGranularity;
    dimension: UsageDimension;
    target?: string;
    note?: string;
    now?: Date;
  },
): UsageReportResponse {
  const { mode, host, granularity, dimension, note } = options;
  const now = options.now ?? new Date();
  const filteredByDim = records.filter((rec) => rec.kind === dimension);
  const rawTarget = (options.target ?? 'all').trim();
  const targetExists =
    rawTarget === 'all' || filteredByDim.some((rec) => rec.id === rawTarget);
  const activeTarget = targetExists ? rawTarget : 'all';

  // Build summaries for all entities in this dimension
  const rawSummaries = filteredByDim.map((rec) => {
    const buckets = rec[granularity];
    let rx = 0;
    let tx = 0;
    let peakBytes = 0;
    let peakLabel = '-';
    for (const b of buckets) {
      rx += b.rxBytes;
      tx += b.txBytes;
      const tot = b.rxBytes + b.txBytes;
      if (tot > peakBytes) {
        peakBytes = tot;
        peakLabel = b.label;
      }
    }
    const total = rx + tx;
    const avg = buckets.length > 0 ? Math.round(total / buckets.length) : 0;
    return {
      id: rec.id,
      name: rec.name,
      subtitle: rec.subtitle,
      rxBytes: rx,
      txBytes: tx,
      totalBytes: total,
      averagePerBucketBytes: avg,
      peakBytes,
      peakLabel,
      sharePercent: 0,
    };
  });

  const dimensionGrandTotal = rawSummaries.reduce((acc, s) => acc + s.totalBytes, 0);
  const summaries: UsageEntitySummary[] = rawSummaries
    .map((s) => ({
      ...s,
      sharePercent:
        dimensionGrandTotal > 0
          ? Number(((s.totalBytes / dimensionGrandTotal) * 100).toFixed(1))
          : 0,
    }))
    .sort((a, b) => b.totalBytes - a.totalBytes);

  const selectedRecords =
    activeTarget === 'all'
      ? filteredByDim
      : filteredByDim.filter((rec) => rec.id === activeTarget);

  const bucketMap = new Map<string, { label: string; rxBytes: number; txBytes: number; order: number }>();
  let orderCounter = 0;

  for (const rec of selectedRecords) {
    for (const b of rec[granularity]) {
      const existing = bucketMap.get(b.bucketKey);
      if (existing) {
        existing.rxBytes += b.rxBytes;
        existing.txBytes += b.txBytes;
      } else {
        bucketMap.set(b.bucketKey, {
          label: b.label,
          rxBytes: b.rxBytes,
          txBytes: b.txBytes,
          order: orderCounter,
        });
        orderCounter += 1;
      }
    }
  }

  const orderedBuckets = Array.from(bucketMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([bucketKey, val]) => ({
      bucketKey,
      label: val.label,
      rxBytes: val.rxBytes,
      txBytes: val.txBytes,
      totalBytes: val.rxBytes + val.txBytes,
    }));

  const totalRxBytes = orderedBuckets.reduce((acc, b) => acc + b.rxBytes, 0);
  const totalTxBytes = orderedBuckets.reduce((acc, b) => acc + b.txBytes, 0);
  const totalBytes = totalRxBytes + totalTxBytes;

  let peakBytes = 0;
  let peakLabel = '-';
  const series: UsageSeriesPoint[] = orderedBuckets.map((b, idx) => {
    if (b.totalBytes > peakBytes) {
      peakBytes = b.totalBytes;
      peakLabel = b.label;
    }
    const prev = idx > 0 ? orderedBuckets[idx - 1].totalBytes : null;
    const deltaPercent =
      prev !== null && prev > 0
        ? Number((((b.totalBytes - prev) / prev) * 100).toFixed(1))
        : null;
    return {
      bucketKey: b.bucketKey,
      label: b.label,
      rxBytes: b.rxBytes,
      txBytes: b.txBytes,
      totalBytes: b.totalBytes,
      sharePercent:
        totalBytes > 0 ? Number(((b.totalBytes / totalBytes) * 100).toFixed(1)) : 0,
      deltaPercent,
    };
  });

  const bucketCount = series.length;
  const averagePerBucketBytes = bucketCount > 0 ? Math.round(totalBytes / bucketCount) : 0;
  const projectedMonthlyBytes = calculateProjectedMonthlyBytes(
    granularity,
    totalBytes,
    bucketCount,
    now,
  );

  return {
    mode,
    host,
    granularity,
    dimension,
    target: activeTarget,
    generatedAt: now.toISOString(),
    totalRxBytes,
    totalTxBytes,
    totalBytes,
    averagePerBucketBytes,
    peakBytes,
    peakLabel,
    projectedMonthlyBytes,
    availableTargets: summaries.map((s) => ({
      id: s.id,
      name: s.name,
      subtitle: s.subtitle,
    })),
    series,
    summaries,
    note,
  };
}

export function sanitizeCsvCell(value: string | number): string {
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildUsageCsv(report: UsageReportResponse): string {
  const lines: string[] = [];
  const entityTitle = report.dimension === 'port' ? 'Port' : 'User';

  lines.push(
    [
      'Periode',
      'Granularitas',
      'Dimensi',
      'Target',
      'Unduh_Bytes',
      'Unggah_Bytes',
      'Total_Bytes',
      'Porsi_Persen',
      'Perubahan_Persen',
    ].join(','),
  );

  for (const point of report.series) {
    lines.push(
      [
        point.label,
        report.granularity,
        entityTitle,
        report.target,
        point.rxBytes,
        point.txBytes,
        point.totalBytes,
        point.sharePercent,
        point.deltaPercent ?? '',
      ]
        .map(sanitizeCsvCell)
        .join(','),
    );
  }

  lines.push('');
  lines.push(
    [
      entityTitle,
      'Keterangan',
      'Unduh_Bytes',
      'Unggah_Bytes',
      'Total_Bytes',
      'Rata_Rata_Bytes',
      'Puncak_Bytes',
      'Waktu_Puncak',
      'Kontribusi_Persen',
    ].join(','),
  );

  for (const row of report.summaries) {
    lines.push(
      [
        row.name,
        row.subtitle,
        row.rxBytes,
        row.txBytes,
        row.totalBytes,
        row.averagePerBucketBytes,
        row.peakBytes,
        row.peakLabel,
        row.sharePercent,
      ]
        .map(sanitizeCsvCell)
        .join(','),
    );
  }

  return lines.join('\r\n');
}
