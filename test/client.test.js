import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  JetKvmClient,
  JetKvmError,
  METRICS_STATUS,
  parseDeviceInfo,
  parseMetrics,
} from '../src/jetkvmClient.js';
import { createFakeNetwork, deviceInfo, METRICS_TEXT, noSleep, PASSWORD } from './fakeJetKvm.js';

const HOST = '192.168.1.50';

test('parseDeviceInfo maps the api-setup.sh document', () => {
  const info = parseDeviceInfo(deviceInfo());
  assert.equal(info.serialNumber, 'ABC123DEF456');
  assert.equal(info.hostname, 'jetkvm-office');
  assert.equal(info.temperature, 47.2);
  assert.equal(info.uptimeSeconds, 3600.5);
  assert.equal(info.memAvailableKb, 102400);
  assert.equal(info.appVersion, '0.4.6');
  assert.equal(info.systemVersion, '0.2.5');
});

test('parseDeviceInfo treats "unknown" and empty values as missing', () => {
  const info = parseDeviceInfo(deviceInfo({ app_version: 'unknown', serial_number: '' }));
  assert.equal(info.appVersion, null);
  assert.equal(info.serialNumber, null);
});

test('parseDeviceInfo refuses what is not a JetKVM document', () => {
  assert.throws(() => parseDeviceInfo({ hello: 'world' }), JetKvmError);
  assert.throws(() => parseDeviceInfo([]), JetKvmError);
  assert.throws(() => parseDeviceInfo({ error: 'cannot read' }), /answered an error/);
});

test('parseMetrics extracts the useful gauges and the build version', () => {
  assert.deepEqual(parseMetrics(METRICS_TEXT), {
    cloudConnected: true,
    timeSynced: false,
    networkReceivedBytes: 123456,
    networkSentBytes: 654321,
    buildVersion: '0.4.7',
  });
  assert.deepEqual(parseMetrics('garbage\n# comment\n'), {});
});

test('getDeviceInfo reads port 8800', async () => {
  const network = createFakeNetwork({ [HOST]: {} });
  const client = new JetKvmClient({ host: HOST, fetch: network.fetch, sleep: noSleep });
  const info = await client.getDeviceInfo();
  assert.equal(info.hostname, 'jetkvm-office');
  assert.deepEqual(network.requests, [
    { method: 'GET', host: HOST, port: 8800, path: '/device_info' },
  ]);
});

test('getDeviceInfo retries a busy netcat server before giving up', async () => {
  let calls = 0;
  const flaky = async (url, init) => {
    calls += 1;
    if (calls < 3) throw new TypeError('fetch failed');
    return createFakeNetwork({ [HOST]: {} }).fetch(url, init);
  };
  const client = new JetKvmClient({ host: HOST, fetch: flaky, sleep: noSleep });
  assert.equal((await client.getDeviceInfo()).hostname, 'jetkvm-office');
  assert.equal(calls, 3);

  const down = new JetKvmClient({
    host: HOST,
    fetch: createFakeNetwork({ [HOST]: { reachable: false } }).fetch,
    sleep: noSleep,
  });
  await assert.rejects(down.getDeviceInfo(), /Cannot reach/);
});

test('getDeviceInfo does not retry a 404 (no api-setup.sh on that port)', async () => {
  const network = createFakeNetwork({ [HOST]: { apiPort: 9000 } });
  const client = new JetKvmClient({
    host: HOST,
    apiPort: 80,
    fetch: network.fetch,
    sleep: noSleep,
  });
  await assert.rejects(client.getDeviceInfo(), /HTTP 404/);
  assert.equal(network.requests.length, 1);
});

test('getMetrics is disabled without a password', async () => {
  const network = createFakeNetwork({ [HOST]: {} });
  const client = new JetKvmClient({ host: HOST, fetch: network.fetch });
  assert.deepEqual(await client.getMetrics(), { status: METRICS_STATUS.DISABLED, metrics: {} });
  assert.equal(network.requests.length, 0, 'nothing is sent without a password');
});

test('getMetrics logs in, sends the session cookie and logs in again once it expired', async () => {
  const network = createFakeNetwork({ [HOST]: {} });
  const client = new JetKvmClient({ host: HOST, password: PASSWORD, fetch: network.fetch });
  const first = await client.getMetrics();
  assert.equal(first.status, METRICS_STATUS.OK);
  assert.equal(first.metrics.cloudConnected, true);

  network.expireSessions();
  const second = await client.getMetrics();
  assert.equal(second.status, METRICS_STATUS.OK);
  assert.deepEqual(
    network.requests.map((r) => `${r.method} ${r.port} ${r.path}`),
    [
      'POST 80 /auth/login-local',
      'GET 80 /metrics',
      'GET 80 /metrics', // 401: the session expired
      'POST 80 /auth/login-local',
      'GET 80 /metrics',
    ],
  );
});

test('getMetrics reports a refused password without throwing', async () => {
  const network = createFakeNetwork({ [HOST]: {} });
  const client = new JetKvmClient({ host: HOST, password: 'wrong', fetch: network.fetch });
  assert.deepEqual(await client.getMetrics(), {
    status: METRICS_STATUS.AUTH_FAILED,
    metrics: {},
  });
});

test('getMetrics reports an unreachable native application without throwing', async () => {
  const network = createFakeNetwork({ [HOST]: { reachable: false } });
  const client = new JetKvmClient({ host: HOST, password: PASSWORD, fetch: network.fetch });
  assert.equal((await client.getMetrics()).status, METRICS_STATUS.UNAVAILABLE);
});

test('the password never appears in an error message', async () => {
  const network = createFakeNetwork({ [HOST]: { reachable: false } });
  const client = new JetKvmClient({
    host: HOST,
    password: PASSWORD,
    fetch: network.fetch,
    sleep: noSleep,
  });
  const err = await client.getDeviceInfo().catch((e) => e);
  assert.ok(!err.message.includes(PASSWORD));
});
