// -----------------------------------------------------------------------------
// Local HTTP client of a JetKVM.
//
// The JetKVM firmware has no documented REST API: like the Home Assistant
// integration this one reproduces, it reads two local sources.
//
//   1. The small JSON API that `api-setup.sh` installs on the device (port
//      8800 by default), served by a single-shot netcat loop:
//        GET /device_info -> identity, versions, temperature, uptime, memory,
//                            disk, load average, network link state
//   2. The Prometheus `/metrics` endpoint of the native JetKVM application
//      (port 80), behind the web interface password (cookie session opened
//      by POST /auth/login-local): cloud connection, time synchronization,
//      network counters, build version.
//
// Everything stays on the LAN: no cloud, no account. `fetch` and the retry
// delay are injectable so the tests never touch the network.
// -----------------------------------------------------------------------------

const DEVICE_INFO_PATH = '/device_info';
const LOGIN_PATH = '/auth/login-local';
const METRICS_PATH = '/metrics';

// The netcat server answers one request at a time and restarts between two:
// a refused connection is often just "come back in a second".
const ATTEMPTS = 3;
const RETRY_DELAY_MS = 1000;
const REQUEST_TIMEOUT_MS = 5000;

// Outcome of the metrics read, shown in the widget and the connection test.
export const METRICS_STATUS = {
  DISABLED: 'disabled', // no password configured
  OK: 'ok',
  AUTH_FAILED: 'auth_failed', // the password was refused
  UNAVAILABLE: 'unavailable', // network error, old firmware without /metrics
};

export class JetKvmError extends Error {
  constructor(message, { status, cause } = {}) {
    super(message, { cause });
    this.name = 'JetKvmError';
    this.status = status;
  }
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function toText(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const text = value.trim();
  return text.length > 0 && text !== 'unknown' ? text : null;
}

/**
 * Normalize the `/device_info` JSON written by `api-setup.sh`: every field may
 * be missing or "unknown" on a device whose firmware hides it.
 */
export function parseDeviceInfo(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new JetKvmError('Unexpected answer: not a JetKVM /device_info document');
  }
  if (raw.error) {
    throw new JetKvmError(`The JetKVM API answered an error: ${String(raw.error).slice(0, 100)}`);
  }
  if (!('deviceModel' in raw) && !('serial_number' in raw) && !('hostname' in raw)) {
    throw new JetKvmError('Unexpected answer: not a JetKVM /device_info document');
  }
  return {
    model: toText(raw.deviceModel) ?? 'JetKVM',
    serialNumber: toText(raw.serial_number),
    hostname: toText(raw.hostname),
    ipAddress: toText(raw.ip_address),
    macAddress: toText(raw.mac_address),
    networkState: toText(raw.network_state),
    apiVersion: toText(raw.api_version),
    appVersion: toText(raw.app_version),
    systemVersion: toText(raw.system_version),
    kernelVersion: toText(raw.kernel_version),
    temperature: toNumber(raw.temperature),
    uptimeSeconds: toNumber(raw.uptime_seconds),
    loadAverage: toNumber(raw.load_average),
    memTotalKb: toNumber(raw.mem_total_kb),
    memAvailableKb: toNumber(raw.mem_available_kb),
    memUsedPct: toNumber(raw.mem_used_pct),
    diskTotalKb: toNumber(raw.disk_total_kb),
    diskAvailableKb: toNumber(raw.disk_available_kb),
    diskUsedPct: toNumber(raw.disk_used_pct),
  };
}

/**
 * Extract the few metrics worth showing from the Prometheus text format of
 * the native JetKVM application. Unknown lines are ignored.
 */
export function parseMetrics(text) {
  const metrics = {};
  for (const line of String(text).split('\n')) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      continue;
    }
    const match = trimmed.match(/^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{[^}]*\})?\s+(\S+)/);
    if (!match) {
      continue;
    }
    const [, name, labels = '', rawValue] = match;
    const value = Number(rawValue);
    switch (name) {
      case 'jetkvm_cloud_connection_status':
        if (Number.isFinite(value)) metrics.cloudConnected = value >= 1;
        break;
      case 'jetkvm_timesync_status':
        if (Number.isFinite(value)) metrics.timeSynced = value >= 1;
        break;
      case 'process_network_receive_bytes_total':
        if (Number.isFinite(value)) metrics.networkReceivedBytes = value;
        break;
      case 'process_network_transmit_bytes_total':
        if (Number.isFinite(value)) metrics.networkSentBytes = value;
        break;
      case 'jetkvm_build_info': {
        const version = labels.match(/version="([^"]*)"/);
        if (version && version[1]) metrics.buildVersion = version[1];
        break;
      }
      default:
        break;
    }
  }
  return metrics;
}

/**
 * Cookie header to send back, from the `Set-Cookie` headers of a response.
 */
function cookieHeaderOf(response) {
  const cookies =
    typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter(Boolean);
  return cookies
    .map((cookie) => cookie.split(';')[0].trim())
    .filter((pair) => pair.includes('='))
    .join('; ');
}

/**
 * Client of ONE JetKVM.
 */
export class JetKvmClient {
  /**
   * @param {object} options
   * @param {string} options.host       address or hostname of the JetKVM
   * @param {number} [options.apiPort]  port of the api-setup.sh API (8800)
   * @param {string} [options.password] web interface password (metrics)
   * @param {typeof fetch} [options.fetch]
   * @param {(ms: number) => Promise<void>} [options.sleep]
   */
  constructor({ host, apiPort = 8800, password = '', fetch: fetchImpl, sleep } = {}) {
    this.host = host;
    this.apiPort = apiPort;
    this.password = password;
    this.fetch = fetchImpl ?? globalThis.fetch;
    this.sleep = sleep ?? defaultSleep;
    this.cookie = null;
  }

  get apiBaseUrl() {
    return `http://${this.host}:${this.apiPort}`;
  }

  // The web interface of the native application (HTTP, port 80).
  get nativeBaseUrl() {
    return `http://${this.host}`;
  }

  async request(url, init = {}) {
    try {
      return await this.fetch(url, {
        ...init,
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      throw new JetKvmError(`Cannot reach ${this.host}: ${err?.message ?? err}`, { cause: err });
    }
  }

  /**
   * Read `/device_info`, retrying the transient failures of the netcat
   * server. Throws a JetKvmError when the device stays unreachable.
   */
  async getDeviceInfo() {
    let lastError;
    for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
      try {
        const response = await this.request(`${this.apiBaseUrl}${DEVICE_INFO_PATH}`);
        if (!response.ok) {
          throw new JetKvmError(`HTTP ${response.status} from ${this.host}`, {
            status: response.status,
          });
        }
        let body;
        try {
          body = JSON.parse(await response.text());
        } catch (err) {
          throw new JetKvmError(`Invalid JSON from ${this.host}`, { cause: err });
        }
        return parseDeviceInfo(body);
      } catch (err) {
        lastError = err;
        // A 404 is a real answer (another web server on that port): no retry.
        if (err.status === 404) {
          break;
        }
        if (attempt < ATTEMPTS) {
          await this.sleep(RETRY_DELAY_MS);
        }
      }
    }
    throw lastError;
  }

  async login() {
    const response = await this.request(`${this.nativeBaseUrl}${LOGIN_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: this.password }),
    });
    if (response.status === 401 || response.status === 403) {
      throw new JetKvmError('The JetKVM refused the password', { status: response.status });
    }
    if (!response.ok) {
      throw new JetKvmError(`Login failed with HTTP ${response.status}`, {
        status: response.status,
      });
    }
    this.cookie = cookieHeaderOf(response);
  }

  /**
   * Read the Prometheus metrics of the native application. Never throws:
   * resolves `{ status, metrics }`, the metrics being optional extras.
   */
  async getMetrics() {
    if (!this.password) {
      return { status: METRICS_STATUS.DISABLED, metrics: {} };
    }
    try {
      // One re-login when the session cookie expired.
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        if (!this.cookie) {
          await this.login();
        }
        const response = await this.request(`${this.nativeBaseUrl}${METRICS_PATH}`, {
          headers: this.cookie ? { cookie: this.cookie } : {},
        });
        if (response.status === 401 || response.status === 403) {
          this.cookie = null;
          continue;
        }
        if (!response.ok) {
          return { status: METRICS_STATUS.UNAVAILABLE, metrics: {} };
        }
        return { status: METRICS_STATUS.OK, metrics: parseMetrics(await response.text()) };
      }
      return { status: METRICS_STATUS.AUTH_FAILED, metrics: {} };
    } catch (err) {
      this.cookie = null;
      const refused = err.status === 401 || err.status === 403;
      return {
        status: refused ? METRICS_STATUS.AUTH_FAILED : METRICS_STATUS.UNAVAILABLE,
        metrics: {},
      };
    }
  }
}
