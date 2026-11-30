import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { createJetKvmHub, TRIGGERS } from '../src/devices/index.js';
import { SCENE_ACTIONS } from '../src/scenes.js';
import { normalizeConfig } from '../src/config.js';
import { createFakeNetwork, deviceInfo, noSleep } from './fakeJetKvm.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const HOST = '192.168.1.50';
const config = normalizeConfig({ hosts: HOST });

const declarationOf = (list, key) => manifest[list].find((entry) => entry.key === key);
const keysOf = (list) => (list ?? []).map((entry) => entry.key);

async function setup() {
  const gladys = createFakeGladys();
  const network = createFakeNetwork({ [HOST]: {} });
  const hub = createJetKvmHub({ fetch: network.fetch, sleep: noSleep });
  const [device] = await hub.discover(gladys, config);
  await gladys.fake.deviceCreated(device);
  return { gladys, network, hub, device };
}

// Run every transition once, so every trigger fires at least once.
async function fireEveryTrigger({ gladys, network, hub, device }) {
  await hub.poll(gladys, device, config);
  network.devices[HOST].reachable = false;
  await hub.poll(gladys, device, config);
  network.devices[HOST].reachable = true;
  network.devices[HOST].info = deviceInfo({ uptime_seconds: 10, app_version: '0.5.0' });
  await hub.poll(gladys, device, config);
  return gladys.fake.sceneEvents;
}

test('every trigger is fired with the data its declaration exposes', async () => {
  const context = await setup();
  const events = await fireEveryTrigger(context);
  assert.deepEqual([...new Set(events.map((e) => e.key))].sort(), Object.values(TRIGGERS).sort());
  for (const { key, data } of events) {
    const trigger = declarationOf('scene_triggers', key);
    // The core keeps the `fields` keys (filters) and the `variables` keys
    // (exposed to the scene): any other key would be silently dropped.
    const declared = [...keysOf(trigger.fields), ...keysOf(trigger.variables)];
    for (const [name, value] of Object.entries(data)) {
      assert.ok(declared.includes(name), `${key}: data.${name} is not declared`);
      assert.ok(value === null || typeof value !== 'object', `${key}: data.${name} is flat`);
    }
    // The `"source": "devices"` filter stores a device external_id.
    assert.equal(data.device, context.device.external_id);
  }
});

test('connection_changed carries one of the status filter options', async () => {
  const context = await setup();
  const events = await fireEveryTrigger(context);
  const options = declarationOf('scene_triggers', TRIGGERS.CONNECTION_CHANGED)
    .fields.find((field) => field.key === 'status')
    .options.map((option) => option.value);
  for (const event of events.filter((e) => e.key === TRIGGERS.CONNECTION_CHANGED)) {
    assert.ok(options.includes(event.data.status));
  }
});

test('refresh_kvm returns the declared outputs', async () => {
  const { gladys, hub, device } = await setup();
  const outputs = await SCENE_ACTIONS.refresh_kvm(gladys, {
    fields: { device: device.external_id },
    config,
    hub,
  });
  assert.deepEqual(outputs, {
    online: true,
    temperature: 47.2,
    uptime_seconds: 3600,
    app_version: '0.4.6',
  });
  const declared = keysOf(declarationOf('scene_actions', 'refresh_kvm').outputs);
  for (const key of Object.keys(outputs)) {
    assert.ok(declared.includes(key), `output "${key}" is not declared, the core would drop it`);
  }
});

test('refresh_kvm reports an unreachable JetKVM through its output, without any event', async () => {
  const { gladys, network, hub, device } = await setup();
  await hub.poll(gladys, device, config);
  network.devices[HOST].reachable = false;
  const outputs = await SCENE_ACTIONS.refresh_kvm(gladys, {
    fields: { device: device.external_id },
    config,
    hub,
  });
  assert.deepEqual(outputs, { online: false });
  assert.equal(gladys.fake.sceneEvents.length, 0, 'an action never fires an event');
});

test('refresh_kvm fails on a device that is not a JetKVM', async () => {
  const { gladys, hub } = await setup();
  await assert.rejects(
    SCENE_ACTIONS.refresh_kvm(gladys, { fields: { device: 'zigbee:1' }, config, hub }),
    /not a JetKVM/,
  );
});
