import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, parseHosts, DEFAULT_CONFIG } from '../src/config.js';

test('normalizeConfig returns the defaults when called with no argument', () => {
  const config = normalizeConfig();
  for (const [key, value] of Object.entries(DEFAULT_CONFIG)) {
    assert.equal(config[key], value, key);
  }
  assert.deepEqual(config.hostList, []);
});

test('parseHosts cleans the addresses a user pastes', () => {
  assert.deepEqual(
    parseHosts(' http://192.168.1.50/ , JetKVM-Office.local;10.0.0.2\n192.168.1.50 '),
    ['192.168.1.50', 'jetkvm-office.local', '10.0.0.2'],
  );
  assert.deepEqual(parseHosts(''), []);
  assert.deepEqual(parseHosts(undefined), []);
});

test('normalizeConfig coerces the numbers coming from a form', () => {
  const config = normalizeConfig({ api_port: '9000', poll_frequency: '600' });
  assert.equal(config.api_port, 9000);
  assert.equal(config.poll_frequency, 600);
});

test('normalizeConfig falls back on safe values', () => {
  assert.equal(normalizeConfig({ api_port: 'abc' }).api_port, 8800);
  assert.equal(normalizeConfig({ api_port: 70000 }).api_port, 8800);
  assert.equal(normalizeConfig({ poll_frequency: 5 }).poll_frequency, 60);
  assert.equal(normalizeConfig({ poll_frequency: 'x' }).poll_frequency, 60);
  assert.equal(normalizeConfig({ password: null }).password, '');
});
