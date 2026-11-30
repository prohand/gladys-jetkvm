// -----------------------------------------------------------------------------
// A fake JetKVM network for the tests: an injectable `fetch` answering like
// the api-setup.sh API (port 8800) and the native application (port 80) of
// one or several JetKVM devices. No socket is ever opened.
// -----------------------------------------------------------------------------

export const PASSWORD = 'kvm-secret';

export function deviceInfo(overrides = {}) {
  return {
    api_version: '1.4.0',
    deviceModel: 'JetKVM',
    serial_number: 'ABC123DEF456',
    hostname: 'jetkvm-office',
    ip_address: '192.168.1.50',
    mac_address: '44:b7:d0:aa:bb:cc',
    network_state: 'up',
    kernel_version: '5.10.160',
    kernel_build: '#1 SMP',
    system_version: '0.2.5',
    app_version: '0.4.6',
    temperature: 47.2,
    uptime_seconds: 3600.5,
    load_average: 0.42,
    mem_total_kb: 220000,
    mem_available_kb: 102400,
    mem_used_pct: 53.4,
    disk_total_kb: 7000000,
    disk_used_kb: 1000000,
    disk_available_kb: 6000000,
    disk_used_pct: 14.2,
    ...overrides,
  };
}

export const METRICS_TEXT = [
  '# HELP jetkvm_cloud_connection_status Cloud connection',
  '# TYPE jetkvm_cloud_connection_status gauge',
  'jetkvm_cloud_connection_status 1',
  'jetkvm_timesync_status 0',
  'process_network_receive_bytes_total 123456',
  'process_network_transmit_bytes_total 654321',
  'jetkvm_build_info{branch="main",revision="abc",version="0.4.7"} 1',
].join('\n');

/**
 * @param {Record<string, { info?: object, reachable?: boolean, password?: string,
 *   metrics?: string, apiPort?: number }>} devices keyed by host
 */
export function createFakeNetwork(devices = {}) {
  const requests = [];
  const sessions = new Set();

  async function fetchImpl(url, init = {}) {
    const { hostname, port, pathname } = new URL(url);
    const method = (init.method ?? 'GET').toUpperCase();
    requests.push({ method, host: hostname, port: Number(port || 80), path: pathname });
    const device = devices[hostname];
    if (!device || device.reachable === false) {
      throw new TypeError('fetch failed');
    }
    const apiPort = device.apiPort ?? 8800;
    if (Number(port) === apiPort) {
      if (pathname === '/device_info') {
        return new Response(JSON.stringify(device.info ?? deviceInfo()), { status: 200 });
      }
      return new Response('{"error":"not found"}', { status: 404 });
    }
    if (port !== '' && port !== '80') {
      throw new TypeError('fetch failed');
    }
    if (pathname === '/auth/login-local' && method === 'POST') {
      const { password } = JSON.parse(init.body);
      if (password !== (device.password ?? PASSWORD)) {
        return new Response('{"error":"Invalid password"}', { status: 401 });
      }
      const token = `token-${hostname}`;
      sessions.add(token);
      return new Response('{"message":"Login successful"}', {
        status: 200,
        headers: { 'set-cookie': `authToken=${token}; Path=/; HttpOnly` },
      });
    }
    if (pathname === '/metrics') {
      const cookie = init.headers?.cookie ?? '';
      const token = cookie.match(/authToken=([^;]+)/)?.[1];
      if (!token || !sessions.has(token)) {
        return new Response('Unauthorized', { status: 401 });
      }
      return new Response(device.metrics ?? METRICS_TEXT, { status: 200 });
    }
    return new Response('Not found', { status: 404 });
  }

  return {
    fetch: fetchImpl,
    requests,
    devices,
    // Drop every session, like a JetKVM restart.
    expireSessions: () => sessions.clear(),
  };
}

// No real waiting between the retries of the netcat API.
export const noSleep = async () => {};
