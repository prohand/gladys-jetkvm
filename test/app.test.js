// -----------------------------------------------------------------------------
// The whole integration, wired on the SDK's fake Gladys exactly like index.js
// wires it on the real one: connection, discovery, polls, manifest action,
// scene action, widget. The JetKVM network is faked too (test/fakeJetKvm.js).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerIntegration } from '../src/app.js';
import { createFakeNetwork, noSleep } from './fakeJetKvm.js';

const HOST = '192.168.1.50';

async function start(config = { hosts: HOST }, devices = { [HOST]: {} }) {
  const gladys = createFakeGladys({ config });
  const network = createFakeNetwork(devices);
  registerIntegration(gladys, { fetch: network.fetch, sleep: noSleep });
  await gladys.connect();
  return { gladys, network };
}

test('on connection, the configured JetKVM is published, badged and reported connected', async () => {
  const { gladys } = await start();
  assert.equal(gladys.fake.discoveredDevices.length, 1);
  const [device] = gladys.fake.discoveredDevices;
  assert.equal(device.name, 'JetKVM jetkvm-office');
  assert.deepEqual(gladys.fake.transports, [
    { device_external_id: device.external_id, transport: 'local' },
  ]);
  assert.equal(gladys.fake.connectionStatus.connected, true);
});

test('without any address, the Configuration screen says what to do', async () => {
  const { gladys } = await start({});
  assert.equal(gladys.fake.discoveredDevices.length, 0);
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.connectionStatus.message.en, /address/);
});

test('a JetKVM that does not answer is reported disconnected', async () => {
  const { gladys } = await start({ hosts: HOST }, { [HOST]: { reachable: false } });
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.connectionStatus.message.en, /api-setup\.sh/);
});

test('a poll of a created device publishes its states', async () => {
  const { gladys } = await start();
  const [device] = gladys.fake.discoveredDevices;
  await gladys.fake.deviceCreated(device);
  assert.deepEqual(await gladys.fake.poll(device), { success: true });
  assert.equal(gladys.fake.lastState(`${device.external_id}:temperature`), 47.2);
});

test('a poll noticing an offline JetKVM fires the trigger and nudges the widget', async () => {
  const { gladys, network } = await start();
  const [device] = gladys.fake.discoveredDevices;
  await gladys.fake.deviceCreated(device);
  await gladys.fake.poll(device);
  // The next poll is due one interval later: move the clock.
  const realNow = Date.now;
  Date.now = () => realNow() + 61_000;
  try {
    network.devices[HOST].reachable = false;
    await gladys.fake.poll(device);
  } finally {
    Date.now = realNow;
  }
  assert.deepEqual(
    gladys.fake.sceneEvents.map((event) => [event.key, event.data.status]),
    [['connection_changed', 'offline']],
  );
  assert.ok(gladys.fake.widgetRefreshes.includes('kvm_status'));
});

test('the test_connection action answers in the Configuration screen', async () => {
  const { gladys } = await start();
  const ack = await gladys.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.en, /192\.168\.1\.50: OK/);
});

test('the refresh_kvm scene action resolves its outputs', async () => {
  const { gladys } = await start();
  const [device] = gladys.fake.discoveredDevices;
  const ack = await gladys.fake.sceneAction('refresh_kvm', { device: device.external_id });
  assert.equal(ack.success, true);
  assert.equal(ack.data.outputs.online, true);
});

test('the kvm_status widget is served and its button is handled', async () => {
  const { gladys } = await start();
  const [device] = gladys.fake.discoveredDevices;
  const ack = await gladys.fake.widgetGet('kvm_status', {
    settings: { device: device.external_id },
  });
  assert.equal(ack.success, true);
  assert.deepEqual(validateWidgetContent(ack.data.content), []);
  const button = ack.data.content.components.find((c) => c.type === 'button');
  const tap = await gladys.fake.widgetAction('kvm_status', button.action.key, button.action.params);
  assert.equal(tap.success, true);
});

test('a new address in the configuration publishes the new JetKVM', async () => {
  const { gladys, network } = await start();
  network.devices['192.168.1.51'] = {
    info: { deviceModel: 'JetKVM', serial_number: 'SECOND', hostname: 'jetkvm-lab' },
  };
  await gladys.fake.configUpdated({ hosts: `${HOST}, 192.168.1.51` });
  assert.equal(gladys.fake.discoveredDevices.length, 2);
});
