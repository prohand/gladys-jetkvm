import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEVICE_POLL_FREQUENCIES, DEVICE_TRANSPORTS } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { buildDevice, FEATURE, platformIdOf, statesOf } from '../src/devices/jetkvm.js';
import { createJetKvmHub, createPoller, TRIGGERS } from '../src/devices/index.js';
import { parseDeviceInfo } from '../src/jetkvmClient.js';
import { normalizeConfig } from '../src/config.js';
import { createFakeNetwork, deviceInfo, noSleep, PASSWORD } from './fakeJetKvm.js';

const HOST = '192.168.1.50';
const config = normalizeConfig({ hosts: HOST });

function setup(devices = { [HOST]: {} }, cfg = config) {
  const gladys = createFakeGladys();
  const network = createFakeNetwork(devices);
  const hub = createJetKvmHub({ fetch: network.fetch, sleep: noSleep });
  return { gladys, network, hub, config: cfg };
}

async function discoverAndCreate(context) {
  const devices = await context.hub.discover(context.gladys, context.config);
  await context.gladys.publishDiscoveredDevices(devices);
  // The user clicks "Add": the device exists in Gladys from now on.
  for (const device of devices) {
    await context.gladys.fake.deviceCreated(device);
  }
  return devices;
}

test('the platform id is the serial number, else the MAC address, never a label', () => {
  assert.equal(platformIdOf(parseDeviceInfo(deviceInfo())), 'abc123def456');
  assert.equal(
    platformIdOf(parseDeviceInfo(deviceInfo({ serial_number: '' }))),
    'mac-44b7d0aabbcc',
  );
  assert.equal(
    platformIdOf(parseDeviceInfo(deviceInfo({ serial_number: '', mac_address: '' }))),
    null,
  );
});

test('every feature carries the columns Gladys needs to create it', () => {
  const gladys = createFakeGladys();
  const device = buildDevice(gladys, {
    platformId: 'abc',
    host: HOST,
    info: parseDeviceInfo(deviceInfo()),
  });
  for (const feature of device.features) {
    const where = feature.name ?? feature.external_id;
    assert.ok(typeof feature.name === 'string' && feature.name.length > 0, `${where}: name`);
    assert.ok(Number.isFinite(feature.min), `${where}: min`);
    assert.ok(Number.isFinite(feature.max), `${where}: max`);
    assert.ok(feature.min <= feature.max, `${where}: min must not exceed max`);
    assert.equal(typeof feature.read_only, 'boolean', `${where}: read_only`);
    assert.equal(typeof feature.has_feedback, 'boolean', `${where}: has_feedback`);
  }
  assert.equal(device.poll_frequency, DEVICE_POLL_FREQUENCIES.EVERY_MINUTES);
  assert.equal(device.should_poll, true);
  assert.deepEqual(device.params, [{ name: 'HOST', value: HOST }]);
  assert.equal(device.name, 'JetKVM jetkvm-office');
});

test('Gladys accepts the discovery payload', async () => {
  const context = setup();
  const devices = await context.hub.discover(context.gladys, context.config);
  assert.equal(devices.length, 1);
  await context.gladys.publishDiscoveredDevices(devices);
  assert.equal(context.gladys.fake.discoveredDevices.length, 1);
  assert.equal(
    context.gladys.fake.discoveredDevices[0].external_id,
    context.gladys.externalIds('jetkvm', 'abc123def456').device,
  );
});

test('statesOf converts the reading into Gladys states', () => {
  const gladys = createFakeGladys();
  const ids = gladys.externalIds('jetkvm', 'abc');
  const states = statesOf(gladys, 'abc', parseDeviceInfo(deviceInfo()));
  const byFeature = Object.fromEntries(
    states.map((s) => [s.device_feature_external_id, s.state ?? s.text]),
  );
  assert.equal(byFeature[ids.feature(FEATURE.TEMPERATURE)], 47.2);
  assert.equal(byFeature[ids.feature(FEATURE.UPTIME)], 3600);
  assert.equal(byFeature[ids.feature(FEATURE.MEMORY_AVAILABLE)], 100);
  assert.equal(byFeature[ids.feature(FEATURE.STORAGE_AVAILABLE)], 5859.4);
  assert.equal(byFeature[ids.feature(FEATURE.APP_VERSION)], '0.4.6');
  assert.equal(byFeature[ids.feature(FEATURE.SYSTEM_VERSION)], '0.2.5');
});

test('several JetKVM are discovered, and one that does not answer is skipped', async () => {
  const context = setup(
    {
      [HOST]: {},
      '192.168.1.51': { info: deviceInfo({ serial_number: 'XYZ', hostname: 'jetkvm-lab' }) },
      '192.168.1.52': { reachable: false },
    },
    normalizeConfig({ hosts: `${HOST}, 192.168.1.51, 192.168.1.52` }),
  );
  const devices = await context.hub.discover(context.gladys, context.config);
  assert.deepEqual(devices.map((d) => d.name).sort(), [
    'JetKVM jetkvm-lab',
    'JetKVM jetkvm-office',
  ]);
});

test('a JetKVM switched off during a later scan stays in the discovery list', async () => {
  const context = setup();
  await context.hub.discover(context.gladys, context.config);
  context.network.devices[HOST].reachable = false;
  const devices = await context.hub.discover(context.gladys, context.config);
  assert.equal(devices.length, 1);
});

test('a poll publishes the states and the local transport badge', async () => {
  const context = setup();
  const [device] = await discoverAndCreate(context);
  const outcome = await context.hub.poll(context.gladys, device, context.config);
  assert.equal(outcome.online, true);
  const temperatureId = `${device.external_id}:${FEATURE.TEMPERATURE}`;
  assert.equal(context.gladys.fake.lastState(temperatureId), 47.2);
  assert.deepEqual(context.gladys.fake.transports.at(-1), {
    device_external_id: device.external_id,
    transport: DEVICE_TRANSPORTS.LOCAL,
  });
  assert.deepEqual(outcome.events, [], 'the first poll only sets the baseline');
});

test('a poll after a container restart finds the JetKVM through its HOST param', async () => {
  const first = setup();
  const [device] = await discoverAndCreate(first);
  // New hub (container restarted), no discovery yet.
  const hub = createJetKvmHub({ fetch: first.network.fetch, sleep: noSleep });
  const outcome = await hub.poll(first.gladys, device, config);
  assert.equal(outcome.online, true);
});

test('going offline then online fires connection_changed twice', async () => {
  const context = setup();
  const [device] = await discoverAndCreate(context);
  await context.hub.poll(context.gladys, device, context.config);

  context.network.devices[HOST].reachable = false;
  const offline = await context.hub.poll(context.gladys, device, context.config);
  assert.equal(offline.online, false);
  assert.deepEqual(offline.events, [TRIGGERS.CONNECTION_CHANGED]);
  assert.deepEqual(context.gladys.fake.transports.at(-1), {
    device_external_id: device.external_id,
    transport: DEVICE_TRANSPORTS.UNREACHABLE,
  });

  // Still offline: no new event.
  assert.deepEqual((await context.hub.poll(context.gladys, device, context.config)).events, []);

  context.network.devices[HOST].reachable = true;
  const online = await context.hub.poll(context.gladys, device, context.config);
  assert.deepEqual(online.events, [TRIGGERS.CONNECTION_CHANGED]);

  const statuses = context.gladys.fake.sceneEvents.map((event) => event.data.status);
  assert.deepEqual(statuses, ['offline', 'online']);
  assert.equal(context.gladys.fake.sceneEvents[0].data.device, device.external_id);
});

test('an uptime going backwards fires rebooted, even across an offline period', async () => {
  const context = setup();
  const [device] = await discoverAndCreate(context);
  await context.hub.poll(context.gladys, device, context.config);

  context.network.devices[HOST].info = deviceInfo({ uptime_seconds: 7200 });
  assert.deepEqual((await context.hub.poll(context.gladys, device, context.config)).events, []);

  context.network.devices[HOST].reachable = false;
  await context.hub.poll(context.gladys, device, context.config);
  context.network.devices[HOST].reachable = true;
  context.network.devices[HOST].info = deviceInfo({ uptime_seconds: 42 });
  const back = await context.hub.poll(context.gladys, device, context.config);
  assert.deepEqual(back.events, [TRIGGERS.CONNECTION_CHANGED, TRIGGERS.REBOOTED]);
  const rebooted = context.gladys.fake.sceneEvents.find((e) => e.key === TRIGGERS.REBOOTED);
  assert.equal(rebooted.data.uptime_seconds, 42);
});

test('a new app version fires firmware_updated with both versions', async () => {
  const context = setup();
  const [device] = await discoverAndCreate(context);
  await context.hub.poll(context.gladys, device, context.config);
  context.network.devices[HOST].info = deviceInfo({ app_version: '0.5.0', uptime_seconds: 4000 });
  const outcome = await context.hub.poll(context.gladys, device, context.config);
  assert.deepEqual(outcome.events, [TRIGGERS.FIRMWARE_UPDATED]);
  const [event] = context.gladys.fake.sceneEvents;
  assert.equal(event.data.app_version, '0.5.0');
  assert.equal(event.data.previous_app_version, '0.4.6');
  assert.equal(event.data.system_version, '0.2.5');
});

test('a refused password keeps the device local but flags the badge degraded', async () => {
  const context = setup({ [HOST]: {} }, normalizeConfig({ hosts: HOST, password: 'wrong' }));
  const [device] = await discoverAndCreate(context);
  await context.hub.poll(context.gladys, device, context.config);
  const badge = context.gladys.fake.transports.at(-1);
  assert.equal(badge.transport, DEVICE_TRANSPORTS.LOCAL);
  assert.equal(badge.degraded, true);
  assert.ok(badge.message.en.length <= 200);
});

test('with the right password, the metrics reach the snapshot', async () => {
  const context = setup({ [HOST]: {} }, normalizeConfig({ hosts: HOST, password: PASSWORD }));
  const [device] = await discoverAndCreate(context);
  await context.hub.poll(context.gladys, device, context.config);
  const snapshot = context.hub.snapshot(device.external_id);
  assert.equal(snapshot.cloudConnected, true);
  assert.equal(snapshot.timeSynced, false);
  assert.equal(snapshot.metricsStatus, 'ok');
});

test('another JetKVM answering at the address of a device means this one is offline', async () => {
  const context = setup();
  const [device] = await discoverAndCreate(context);
  await context.hub.poll(context.gladys, device, context.config);
  context.network.devices[HOST].info = deviceInfo({ serial_number: 'OTHER' });
  const outcome = await context.hub.poll(context.gladys, device, context.config);
  assert.equal(outcome.online, false);
});

test('refresh publishes the states but never fires a scene event', async () => {
  const context = setup();
  const [device] = await discoverAndCreate(context);
  await context.hub.poll(context.gladys, device, context.config);
  context.network.devices[HOST].reachable = false;
  const snapshot = await context.hub.refresh(context.gladys, device.external_id, context.config);
  assert.equal(snapshot.online, false);
  assert.equal(context.gladys.fake.sceneEvents.length, 0);
});

test('the poller applies the refresh interval of the configuration', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const context = setup({ [HOST]: {} }, normalizeConfig({ hosts: HOST, poll_frequency: 300 }));
  const [device] = await discoverAndCreate(context);
  const poll = createPoller(context.hub);
  assert.notEqual(await poll(context.gladys, device, context.config), null, 'first poll reads');
  t.mock.timers.tick(60_000);
  assert.equal(await poll(context.gladys, device, context.config), null, 'skipped');
  t.mock.timers.tick(240_000);
  assert.notEqual(await poll(context.gladys, device, context.config), null, 'due again');
});

test('a device of another integration is ignored', async () => {
  const context = setup();
  assert.equal(
    await context.hub.poll(context.gladys, { external_id: 'zigbee:abc' }, context.config),
    null,
  );
});

test('testConnection says what answered, in every language', async () => {
  const context = setup(
    { [HOST]: {}, '192.168.1.52': { reachable: false } },
    normalizeConfig({ hosts: `${HOST}, 192.168.1.52` }),
  );
  const message = await context.hub.testConnection(context.config);
  assert.deepEqual(Object.keys(message).sort(), ['de', 'en', 'es', 'fr']);
  assert.match(message.en, /192\.168\.1\.50: OK, jetkvm-office, app 0\.4\.6, 47\.2 °C/);
  assert.match(message.fr, /192\.168\.1\.52: injoignable/);

  const empty = await context.hub.testConnection(normalizeConfig());
  assert.match(empty.en, /at least one JetKVM/);
});
