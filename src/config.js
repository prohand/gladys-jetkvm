// -----------------------------------------------------------------------------
// Integration configuration.
//
// The configuration is filled in by the user in Gladys, from the `config_schema`
// declared in `gladys-assistant-integration.json`. The SDK fetches it for you
// (`gladys.getConfig()`) and notifies you of every change through
// `gladys.onConfigUpdated()`.
//
// This module only provides defaults and normalizes the received object, so the
// rest of the code never has to deal with `undefined`.
// -----------------------------------------------------------------------------

// Defaults: they MUST stay consistent with the `default` values declared in the
// `config_schema` of the manifest.
export const DEFAULT_CONFIG = {
  // Addresses of the JetKVM devices, comma separated (no default: the user
  // types them).
  hosts: '',
  // Port of the small HTTP API that `api-setup.sh` installs on the JetKVM.
  api_port: 8800,
  // Password of the JetKVM web interface. Optional: only needed for the
  // Prometheus metrics (cloud connection, time sync) of the native API.
  password: '',
  // Seconds between two reads of the devices. Gladys polls at most once a
  // minute: slower intervals are applied by skipping polls (see createPoller
  // in src/devices/index.js).
  poll_frequency: 60,
};

const MIN_POLL_SECONDS = 60;
const MAX_POLL_SECONDS = 3600;

/**
 * Split the `hosts` field into clean host names: a user pastes
 * `http://192.168.1.50/`, `jetkvm.local` or a list separated by commas,
 * semicolons, spaces or new lines. Duplicates are dropped.
 * @param {unknown} raw
 * @returns {string[]}
 */
export function parseHosts(raw) {
  if (typeof raw !== 'string') {
    return [];
  }
  const hosts = raw
    .split(/[\s,;]+/)
    .map((entry) =>
      entry
        .trim()
        .replace(/^https?:\/\//i, '')
        .replace(/\/.*$/, '')
        .toLowerCase(),
    )
    .filter((entry) => entry.length > 0);
  return [...new Set(hosts)];
}

function toPort(value) {
  const port = Number(value);
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : DEFAULT_CONFIG.api_port;
}

function toPollSeconds(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds)) {
    return DEFAULT_CONFIG.poll_frequency;
  }
  return Math.min(MAX_POLL_SECONDS, Math.max(MIN_POLL_SECONDS, seconds));
}

/**
 * Merge the user config with the defaults.
 * @param {Record<string, unknown>} raw config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const hosts = typeof raw.hosts === 'string' ? raw.hosts : DEFAULT_CONFIG.hosts;
  return {
    ...DEFAULT_CONFIG,
    ...raw,
    hosts,
    // The list the code actually uses; `hosts` stays the text the user typed.
    hostList: parseHosts(hosts),
    // Force the types: config may arrive as strings from a form.
    api_port: toPort(raw.api_port ?? DEFAULT_CONFIG.api_port),
    password: typeof raw.password === 'string' ? raw.password : DEFAULT_CONFIG.password,
    poll_frequency: toPollSeconds(raw.poll_frequency ?? DEFAULT_CONFIG.poll_frequency),
  };
}
