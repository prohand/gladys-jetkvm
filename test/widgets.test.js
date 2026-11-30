import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { createJetKvmHub } from '../src/devices/index.js';
import {
  formatUptime,
  KVM_STATUS_ACTIONS,
  KVM_STATUS_WIDGET,
  WIDGETS,
  refreshWidgets,
} from '../src/widgets.js';
import { normalizeConfig } from '../src/config.js';
import { createFakeNetwork, noSleep, PASSWORD } from './fakeJetKvm.js';

const HOST = '192.168.1.50';
const kvmStatus = WIDGETS[KVM_STATUS_WIDGET];

async function setup(cfg = normalizeConfig({ hosts: HOST })) {
  const gladys = createFakeGladys();
  const network = createFakeNetwork({ [HOST]: {} });
  const hub = createJetKvmHub({ fetch: network.fetch, sleep: noSleep });
  const [device] = await hub.discover(gladys, cfg);
  await gladys.publishDiscoveredDevices([device]);
  const getContent = (settings = {}) =>
    kvmStatus.get(gladys, { settings, language: 'en', units: 'metric', config: cfg, hub });
  return { gladys, network, hub, device, config: cfg, getContent };
}

const texts = (content) => JSON.stringify(content);

test('the online content is rendered exactly as sent', async () => {
  const { getContent } = await setup();
  const content = await getContent();
  assert.deepEqual(validateWidgetContent(content), []);
  assert.match(texts(content), /Online/);
  assert.match(texts(content), /0\.4\.6/);
});

test('the content with metrics, and with a refused password, is valid too', async () => {
  for (const password of [PASSWORD, 'wrong']) {
    const { getContent } = await setup(normalizeConfig({ hosts: HOST, password }));
    const content = await getContent();
    assert.deepEqual(validateWidgetContent(content), []);
    assert.match(texts(content), password === PASSWORD ? /JetKVM Cloud/ : /Password refused/);
  }
});

test('the offline content is valid and says so', async () => {
  const { gladys, network, hub, device, config, getContent } = await setup();
  network.devices[HOST].reachable = false;
  await hub.refresh(gladys, device.external_id, config);
  const content = await getContent({ device: device.external_id });
  assert.deepEqual(validateWidgetContent(content), []);
  const status = content.components.find((c) => c.type === 'status');
  assert.equal(status.items[0].color, 'danger');
});

test('without any JetKVM the widget explains what to do', async () => {
  const gladys = createFakeGladys();
  const hub = createJetKvmHub({ fetch: createFakeNetwork().fetch, sleep: noSleep });
  const content = await kvmStatus.get(gladys, { settings: {}, config: normalizeConfig(), hub });
  assert.deepEqual(validateWidgetContent(content), []);
  assert.match(content.components[0].text.en, /No JetKVM yet/);
});

test('a JetKVM never read yet is read in the background, then the widget is nudged', async () => {
  const { gladys, device, network, config } = await setup();
  // New hub: the container restarted, the widget is opened before any poll.
  const hub = createJetKvmHub({ fetch: network.fetch, sleep: noSleep });
  await gladys.fake.deviceCreated(device);
  const content = await kvmStatus.get(gladys, {
    settings: { device: device.external_id },
    config,
    hub,
  });
  assert.deepEqual(validateWidgetContent(content), []);
  assert.match(content.components[0].text.en, /Reading/);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(gladys.fake.widgetRefreshes, [KVM_STATUS_WIDGET]);
  assert.equal(hub.snapshot(device.external_id).online, true);
});

test('the live tile references a feature the integration publishes', async () => {
  const { gladys, getContent } = await setup();
  const featureIds = new Set(
    gladys.fake.discoveredDevices.flatMap((device) => device.features.map((f) => f.external_id)),
  );
  const liveTiles = (await getContent()).components.filter((c) => c.device_feature);
  assert.ok(liveTiles.length > 0);
  for (const tile of liveTiles) {
    assert.ok(featureIds.has(tile.device_feature), `unknown feature ${tile.device_feature}`);
  }
});

test('the refresh button is handled and answers a short toast', async () => {
  const { gladys, config, hub, getContent, network } = await setup();
  const buttons = (await getContent()).components.filter((c) => c.type === 'button' && c.action);
  assert.deepEqual(
    buttons.map((b) => b.action.key),
    [KVM_STATUS_ACTIONS.REFRESH],
  );
  const run = () =>
    kvmStatus.action(gladys, {
      actionKey: buttons[0].action.key,
      params: buttons[0].action.params,
      settings: {},
      config,
      hub,
    });
  const ok = await run();
  assert.equal(ok.en, 'JetKVM refreshed.');
  network.devices[HOST].reachable = false;
  const ko = await run();
  assert.equal(ko.en, 'The JetKVM does not answer.');
  for (const message of [ok, ko]) {
    assert.deepEqual(Object.keys(message).sort(), ['de', 'en', 'es', 'fr']);
    assert.ok(Object.values(message).every((text) => text.length <= 200));
  }
});

test('an unknown widget action fails, so the user sees the error', async () => {
  const { gladys, config, hub } = await setup();
  await assert.rejects(
    kvmStatus.action(gladys, { actionKey: 'unknown', params: {}, settings: {}, config, hub }),
    /Unknown widget action/,
  );
});

test('formatUptime fits a tile in every language', () => {
  assert.deepEqual(formatUptime(3 * 86400 + 4 * 3600 + 59), {
    en: '3 d 4 h',
    fr: '3 j 4 h',
    de: '3 T 4 h',
    es: '3 d 4 h',
  });
  assert.equal(formatUptime(5 * 3600 + 7 * 60).en, '5 h 7 min');
  assert.equal(formatUptime(400 * 86400).fr, '400 j');
  for (const text of Object.values(formatUptime(9999 * 86400 + 23 * 3600))) {
    assert.ok(text.length <= 12, text);
  }
});

test('refreshWidgets nudges every widget', () => {
  const fresh = createFakeGladys();
  refreshWidgets(fresh);
  assert.deepEqual(fresh.fake.widgetRefreshes, Object.keys(WIDGETS));
});
