import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUsageCsv,
  buildUsageReport,
  calculateProjectedMonthlyBytes,
  sanitizeCsvCell,
} from './usageUtils';
import type { UsageEntityRecord } from './types';

const sampleRecords: UsageEntityRecord[] = [
  {
    id: 'eth0',
    name: 'eth0 (WAN)',
    subtitle: 'Virtual NIC',
    kind: 'port',
    hourly: [
      { bucketKey: '2026-12-29T00', label: '00:00', rxBytes: 1000, txBytes: 500 },
      { bucketKey: '2026-12-29T01', label: '01:00', rxBytes: 2000, txBytes: 1000 },
    ],
    daily: [
      { bucketKey: '2026-12-28', label: '28 Des', rxBytes: 10000, txBytes: 4000 },
      { bucketKey: '2026-12-29', label: '29 Des', rxBytes: 20000, txBytes: 8000 },
    ],
    monthly: [
      { bucketKey: '2026-11', label: 'Nov 2026', rxBytes: 100000, txBytes: 50000 },
      { bucketKey: '2026-12', label: 'Des 2026', rxBytes: 150000, txBytes: 75000 },
    ],
  },
  {
    id: 'eth1',
    name: 'eth1 (LAN)',
    subtitle: 'br-lan',
    kind: 'port',
    hourly: [
      { bucketKey: '2026-12-29T00', label: '00:00', rxBytes: 500, txBytes: 1000 },
      { bucketKey: '2026-12-29T01', label: '01:00', rxBytes: 1000, txBytes: 2000 },
    ],
    daily: [
      { bucketKey: '2026-12-28', label: '28 Des', rxBytes: 4000, txBytes: 10000 },
      { bucketKey: '2026-12-29', label: '29 Des', rxBytes: 8000, txBytes: 20000 },
    ],
    monthly: [
      { bucketKey: '2026-11', label: 'Nov 2026', rxBytes: 50000, txBytes: 100000 },
      { bucketKey: '2026-12', label: 'Des 2026', rxBytes: 75000, txBytes: 150000 },
    ],
  },
  {
    id: 'AA:BB:CC:DD:EE:01',
    name: 'Workstation',
    subtitle: '192.168.20.10',
    kind: 'user',
    hourly: [
      { bucketKey: '2026-12-29T00', label: '00:00', rxBytes: 600, txBytes: 200 },
      { bucketKey: '2026-12-29T01', label: '01:00', rxBytes: 900, txBytes: 300 },
    ],
    daily: [],
    monthly: [],
  },
];

test('aggregates combined usage report and computes deltas and contribution share', () => {
  const report = buildUsageReport(sampleRecords, {
    mode: 'simulation',
    host: '192.168.20.1',
    granularity: 'hourly',
    dimension: 'port',
    target: 'all',
    now: new Date('2026-12-29T10:00:00Z'),
  });
  assert.equal(report.totalRxBytes, 4500);
  assert.equal(report.totalTxBytes, 4500);
  assert.equal(report.totalBytes, 9000);
  assert.equal(report.peakLabel, '01:00');
  assert.equal(report.series.length, 2);
  assert.equal(report.series[0].deltaPercent, null);
  assert.equal(report.series[1].deltaPercent, 100);
  assert.equal(report.summaries[0].sharePercent, 50);
  assert.equal(report.summaries[1].sharePercent, 50);
});

test('filters usage report to a single selected target port or user', () => {
  const report = buildUsageReport(sampleRecords, {
    mode: 'simulation',
    host: '192.168.20.1',
    granularity: 'hourly',
    dimension: 'user',
    target: 'AA:BB:CC:DD:EE:01',
  });
  assert.equal(report.totalBytes, 2000);
  assert.equal(report.availableTargets.length, 1);
  assert.equal(report.summaries[0].name, 'Workstation');
});

test('calculates projected monthly bytes accurately across granularities', () => {
  const dec = new Date('2026-12-15T00:00:00Z'); // 31 days in Dec
  assert.equal(calculateProjectedMonthlyBytes('daily', 3100, 10, dec), 9610);
  assert.equal(calculateProjectedMonthlyBytes('hourly', 240, 24, dec), 7440);
  assert.equal(calculateProjectedMonthlyBytes('monthly', 6000, 3, dec), 2000);
  assert.equal(calculateProjectedMonthlyBytes('daily', 0, 0, dec), 0);
});

test('sanitizes CSV formula injection and builds valid export', () => {
  assert.equal(sanitizeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(sanitizeCsvCell('+1+1'), "'+1+1");
  assert.equal(sanitizeCsvCell('hello, "world"'), '"hello, ""world"""');

  const report = buildUsageReport(sampleRecords, {
    mode: 'simulation',
    host: '192.168.20.1',
    granularity: 'daily',
    dimension: 'port',
    target: 'eth0',
  });
  const csv = buildUsageCsv(report);
  assert.ok(csv.includes('Periode,Granularitas,Dimensi,Target'));
  assert.ok(csv.includes('29 Des,daily,Port,eth0'));
});
