import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUbusUrl,
  calculateMemoryPercent,
  filterClients,
  filterLogs,
  formatBytes,
  formatRateMbps,
  formatUptime,
  getSignalQuality,
  isDisallowedHost,
  isHostAllowed,
  isValidIpv4,
  validateLoginInput,
} from './openwrtUtils';
import type { ConnectedClient, SystemLogEntry } from './types';

test('validates IPv4 format strictly', () => {
  assert.equal(isValidIpv4('192.168.20.1'), true);
  assert.equal(isValidIpv4('10.0.0.1'), true);
  assert.equal(isValidIpv4('999.1.1.1'), false);
  assert.equal(isValidIpv4('192.168.01.1'), false);
  assert.equal(isValidIpv4('http://192.168.20.1'), false);
  assert.equal(isValidIpv4('localhost'), false);
});

test('blocks loopback, metadata, and non-allowlisted hosts', () => {
  assert.equal(isDisallowedHost('127.0.0.1'), true);
  assert.equal(isDisallowedHost('169.254.169.254'), true);
  assert.equal(isDisallowedHost('localhost'), true);
  assert.equal(isDisallowedHost('0.0.0.0'), true);
  assert.equal(isDisallowedHost('224.0.0.1'), true);
  assert.equal(isDisallowedHost('192.168.20.1'), false);

  assert.equal(isHostAllowed('192.168.20.1'), true);
  assert.equal(isHostAllowed('192.168.1.1'), false);
  assert.equal(isHostAllowed('192.168.1.1', '192.168.20.1,192.168.1.1'), true);
  assert.equal(isHostAllowed('127.0.0.1', '127.0.0.1,192.168.20.1'), false);
});

test('builds safe ubus URLs strictly targeting /ubus', () => {
  assert.equal(buildUbusUrl('192.168.20.1', 'http'), 'http://192.168.20.1/ubus');
  assert.equal(buildUbusUrl('192.168.20.1', 'https', 8443), 'https://192.168.20.1:8443/ubus');
  assert.throws(() => buildUbusUrl('127.0.0.1', 'http'));
});

test('validates login input with Indonesian field errors', () => {
  const emptyPass = validateLoginInput({
    host: '192.168.20.1',
    username: 'root',
    password: '',
  });
  assert.equal(emptyPass.valid, false);
  assert.ok(emptyPass.fieldErrors.password);

  const badIp = validateLoginInput({
    host: '999.168.20.1',
    username: 'root',
    password: 'secret',
  });
  assert.equal(badIp.valid, false);
  assert.ok(badIp.fieldErrors.host);

  const valid = validateLoginInput({
    host: '192.168.20.1',
    username: 'root',
    password: 'secret',
  });
  assert.equal(valid.valid, true);
  assert.deepEqual(valid.fieldErrors, {});
});

test('formats bytes, network rates, uptime, and memory percent', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1024), '1.00 KB');
  assert.equal(formatBytes(512 * 1024 * 1024), '512 MB');
  assert.equal(formatRateMbps(125_000), '1.00 Mbps');
  assert.equal(formatRateMbps(62_500), '500 Kbps');
  assert.equal(formatUptime(90061), '1h 1j 1m');
  assert.equal(calculateMemoryPercent(256, 512), 50);
  assert.equal(calculateMemoryPercent(100, 0), 0);
});

test('classifies Wi-Fi signal strength properly', () => {
  assert.equal(getSignalQuality(null).label, 'Kabel LAN');
  assert.equal(getSignalQuality(-48).level, 4);
  assert.equal(getSignalQuality(-61).level, 3);
  assert.equal(getSignalQuality(-72).level, 2);
  assert.equal(getSignalQuality(-84).level, 1);
});

test('filters clients by band and search query', () => {
  const clients: ConnectedClient[] = [
    {
      mac: 'AA:BB:CC:DD:EE:01',
      hostname: 'MacBook-Pro-Budi',
      ipAddress: '192.168.20.101',
      band: '5ghz',
      interfaceName: 'phy1-ap0',
      signalDbm: -51,
      rxRateMbps: 866,
      txRateMbps: 780,
      rxBytes: 1000,
      txBytes: 500,
      leaseRemainingSeconds: 36000,
      connectedSinceSeconds: 4000,
      canDisconnect: true,
    },
    {
      mac: 'AA:BB:CC:DD:EE:02',
      hostname: 'PC-Studio-LAN',
      ipAddress: '192.168.20.102',
      band: 'lan',
      interfaceName: 'br-lan',
      signalDbm: null,
      rxRateMbps: 1000,
      txRateMbps: 1000,
      rxBytes: 9000,
      txBytes: 8000,
      leaseRemainingSeconds: 0,
      connectedSinceSeconds: 9900,
      canDisconnect: false,
    },
  ];
  assert.equal(filterClients(clients, '', '5ghz').length, 1);
  assert.equal(filterClients(clients, '192.168.20.102', 'all').length, 1);
  assert.equal(filterClients(clients, 'studio', '5ghz').length, 0);
});

test('filters logs by severity and search keyword', () => {
  const logs: SystemLogEntry[] = [
    {
      id: '1',
      timestamp: '22:01:10',
      severity: 'info',
      facility: 'dnsmasq-dhcp',
      message: 'DHCPACK(br-lan) 192.168.20.101',
    },
    {
      id: '2',
      timestamp: '22:03:45',
      severity: 'warn',
      facility: 'hostapd',
      message: 'STA low signal detected on phy0-ap0',
    },
  ];
  assert.equal(filterLogs(logs, '', 'warn').length, 1);
  assert.equal(filterLogs(logs, 'dhcpack', 'all').length, 1);
  assert.equal(filterLogs(logs, 'dhcpack', 'err').length, 0);
});
