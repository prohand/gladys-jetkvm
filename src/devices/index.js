// -----------------------------------------------------------------------------
// JetKVM hub: discovery, polling, scene events and reachability.
//
// The integration handles any number of JetKVM devices, listed by address in
// the configuration. The hub keeps, per device, its address, its last reading
// and the baseline the scene triggers compare against; src/devices/jetkvm.js
// turns a reading into the Gladys payloads.
//
// Scene events are fired from the POLLS only, never from a read requested by
// a scene action or a widget button: an event caused by an action would let a
// scene loop through the integration.
// -----------------------------------------------------------------------------

import {
  createLogger,
  DEVICE_POLL_FREQUENCIES,
  DEVICE_TRANSPORTS,
} from '@gladysassistant/integration-sdk';
import { JetKvmClient, METRICS_STATUS } from '../jetkvmClient.js';
import { buildDevice, externalIdsOf, HOST_PARAM, platformIdOf, statesOf } from './jetkvm.js';

const logger = createLogger({ name: 'jetkvm' });

// Scene trigger keys, as declared in the manifest `scene_triggers` field.
export const TRIGGERS = {
  CONNECTION_CHANGED: 'connection_changed',
  REBOOTED: 'rebooted',
  FIRMWARE_UPDATED: 'firmware_updated',
};
export const SCENE_TRIGGER_KEYS = Object.values(TRIGGERS);

export const CONNECTION_STATUS = { ONLINE: 'online', OFFLINE: 'offline' };

// A stable value is re-sent every 30 minutes so it stays recently dated.
const STATE_HEARTBEAT_MS = 30 * 60 * 1000;

// Gladys' poll ticks drift by a few milliseconds: a read due within the next
// half-minute runs now, so a 300 s interval does not slip to 360 s.
const POLL_TOLERANCE_MS = DEVICE_POLL_FREQUENCIES.EVERY_MINUTES / 2;

function hostParamOf(device) {
  return device?.params?.find((param) => param.name === HOST_PARAM)?.value ?? null;
}

/**
 * Create the hub. `fetch` and `sleep` are injectable for the tests.
 */
export function createJetKvmHub({ fetch: fetchImpl, sleep } = {}) {
  // externalId -> { externalId, platformId, host, info, metrics, online,
  //                 lastSeen, lastError, baseline, published }
  const entries = new Map();

  function clientFor(host, config) {
    return new JetKvmClient({
      host,
      apiPort: config.api_port,
      password: config.password,
      fetch: fetchImpl,
      sleep,
    });
  }

  // Read one address: the `/device_info` document, then the optional metrics.
  async function readHost(host, config) {
    const client = clientFor(host, config);
    const info = await client.getDeviceInfo();
    const metrics = await client.getMetrics();
    return { info, metrics };
  }

  function entryFor(externalId, platformId, host) {
    let entry = entries.get(externalId);
    if (!entry) {
      entry = {
        externalId,
        platformId,
        host,
        info: null,
        metrics: { status: METRICS_STATUS.DISABLED, metrics: {} },
        online: null,
        lastSeen: null,
        lastError: null,
        baseline: null,
        published: false,
      };
      entries.set(externalId, entry);
    }
    if (host) {
      entry.host = host;
    }
    if (platformId) {
      entry.platformId = platformId;
    }
    return entry;
  }

  function recordReading(entry, { info, metrics }) {
    entry.info = info;
    entry.metrics = metrics;
    entry.online = true;
    entry.lastSeen = new Date();
    entry.lastError = null;
  }

  function recordFailure(entry, err) {
    entry.online = false;
    entry.lastError = err?.message ?? String(err);
  }

  // The app version: the one of /device_info, else the build version of the
  // metrics (older api-setup.sh scripts report "unknown").
  const appVersionOf = (entry) => entry.info?.appVersion ?? entry.metrics?.metrics?.buildVersion;

  async function publishReading(gladys, entry) {
    const states = statesOf(gladys, entry.platformId, entry.info, appVersionOf(entry));
    if (states.length > 0) {
      await gladys.publishChangedStates(states, { heartbeat: STATE_HEARTBEAT_MS });
    }
  }

  /**
   * Read an address and resolve the device it answers for, or throw.
   */
  async function identify(host, config) {
    const reading = await readHost(host, config);
    const platformId = platformIdOf(reading.info);
    if (!platformId) {
      throw new Error(`${host} reports neither a serial number nor a MAC address`);
    }
    return { reading, platformId };
  }

  /**
   * Read every configured address and build the discovery payload: the
   * devices answering now, plus those seen earlier at a configured address
   * (a JetKVM switched off during a scan must not vanish from the list).
   */
  async function discover(gladys, config) {
    await Promise.all(
      config.hostList.map(async (host) => {
        try {
          const { reading, platformId } = await identify(host, config);
          const entry = entryFor(externalIdsOf(gladys, platformId).device, platformId, host);
          recordReading(entry, reading);
        } catch (err) {
          logger.warn(`No JetKVM answering at ${host}: ${err.message}`);
          for (const entry of entries.values()) {
            if (entry.host === host) {
              recordFailure(entry, err);
            }
          }
        }
      }),
    );
    const configured = new Set(config.hostList);
    return [...entries.values()]
      .filter((entry) => entry.platformId && configured.has(entry.host))
      .map((entry) =>
        buildDevice(gladys, { platformId: entry.platformId, host: entry.host, info: entry.info }),
      );
  }

  /**
   * Resolve the hub entry of a device created in Gladys, from its external
   * id, the address learned this session or the HOST param it carries.
   */
  function entryOfDevice(gladys, device) {
    const known = entries.get(device.external_id);
    if (known) {
      if (!known.host) {
        known.host = hostParamOf(device);
      }
      return known;
    }
    const prefix = externalIdsOf(gladys, '').device;
    if (!device.external_id.startsWith(prefix)) {
      return null;
    }
    return entryFor(
      device.external_id,
      device.external_id.slice(prefix.length),
      hostParamOf(device),
    );
  }

  /**
   * Read a device now. Resolves its entry, `online` telling the outcome.
   */
  async function read(gladys, entry, config) {
    if (!entry.host) {
      recordFailure(entry, new Error('no address known for this device'));
      return entry;
    }
    try {
      const { reading, platformId } = await identify(entry.host, config);
      const answering = externalIdsOf(gladys, platformId).device;
      if (answering !== entry.externalId) {
        // Another JetKVM took this address (DHCP): remember where it is.
        entryFor(answering, platformId, entry.host);
        throw new Error(`${entry.host} now answers for another JetKVM`);
      }
      recordReading(entry, reading);
      await publishReading(gladys, entry);
    } catch (err) {
      if (entry.online !== false) {
        logger.warn(`JetKVM ${entry.host ?? entry.externalId} unreachable: ${err.message}`);
      }
      recordFailure(entry, err);
    }
    return entry;
  }

  /**
   * Compare a polled reading with the previous one and fire the scene events
   * of the transitions. The first reading only sets the baseline.
   */
  async function fireTransitions(gladys, entry) {
    const previous = entry.baseline;
    const current = {
      online: entry.online,
      uptimeSeconds: entry.online ? (entry.info?.uptimeSeconds ?? null) : null,
      appVersion: entry.online ? (appVersionOf(entry) ?? null) : null,
      systemVersion: entry.online ? (entry.info?.systemVersion ?? null) : null,
    };
    entry.baseline = {
      online: current.online,
      // Keep the last known values through an offline period, so a reboot or
      // an update made while unreachable is still seen when it comes back.
      uptimeSeconds: current.uptimeSeconds ?? previous?.uptimeSeconds ?? null,
      appVersion: current.appVersion ?? previous?.appVersion ?? null,
      systemVersion: current.systemVersion ?? previous?.systemVersion ?? null,
    };
    if (!previous) {
      return [];
    }
    const events = [];
    if (previous.online !== null && previous.online !== current.online) {
      events.push([
        TRIGGERS.CONNECTION_CHANGED,
        {
          device: entry.externalId,
          status: current.online ? CONNECTION_STATUS.ONLINE : CONNECTION_STATUS.OFFLINE,
          host: entry.host,
        },
      ]);
    }
    if (current.online) {
      if (
        Number.isFinite(previous.uptimeSeconds) &&
        Number.isFinite(current.uptimeSeconds) &&
        current.uptimeSeconds < previous.uptimeSeconds
      ) {
        events.push([
          TRIGGERS.REBOOTED,
          { device: entry.externalId, uptime_seconds: Math.floor(current.uptimeSeconds) },
        ]);
      }
      const appChanged =
        previous.appVersion && current.appVersion && previous.appVersion !== current.appVersion;
      const systemChanged =
        previous.systemVersion &&
        current.systemVersion &&
        previous.systemVersion !== current.systemVersion;
      if (appChanged || systemChanged) {
        events.push([
          TRIGGERS.FIRMWARE_UPDATED,
          {
            device: entry.externalId,
            app_version: current.appVersion,
            previous_app_version: previous.appVersion,
            system_version: current.systemVersion,
            previous_system_version: previous.systemVersion,
          },
        ]);
      }
    }
    for (const [key, data] of events) {
      logger.info(`Scene event ${key} for ${entry.host}`);
      await gladys.publishSceneEvent(key, data);
    }
    return events.map(([key]) => key);
  }

  /**
   * Transport badge of a device: `local` when it answers, `unreachable`
   * otherwise; degraded when the password for the metrics is refused.
   */
  function transportOf(entry) {
    if (!entry.online) {
      return { transport: DEVICE_TRANSPORTS.UNREACHABLE };
    }
    if (entry.metrics?.status === METRICS_STATUS.AUTH_FAILED) {
      return {
        transport: DEVICE_TRANSPORTS.LOCAL,
        degraded: true,
        message: {
          en: 'The JetKVM refused the password: no metrics.',
          fr: 'Le JetKVM a refusé le mot de passe : pas de métriques.',
          de: 'Der JetKVM hat das Passwort abgelehnt: keine Metriken.',
          es: 'El JetKVM rechazó la contraseña: sin métricas.',
        },
      };
    }
    return { transport: DEVICE_TRANSPORTS.LOCAL };
  }

  function transportEntries(onlyExternalIds) {
    return [...entries.values()]
      .filter((entry) => entry.platformId && entry.online !== null)
      .filter((entry) => !onlyExternalIds || onlyExternalIds.includes(entry.externalId))
      .map((entry) => ({ external_id: entry.externalId, ...transportOf(entry) }));
  }

  // Publish the badge of one device when it changed since the last time.
  async function publishTransportOf(gladys, entry) {
    const [transport] = transportEntries([entry.externalId]);
    if (!transport) {
      return false;
    }
    const signature = JSON.stringify(transport);
    if (entry.published === signature) {
      return false;
    }
    await gladys.publishTransports([transport]);
    entry.published = signature;
    return true;
  }

  return {
    discover,

    /**
     * onPoll: read the device, publish its states, its badge and the scene
     * events of its transitions. Resolves `{ online, events, changed }`;
     * `changed` tells the widget has something new to show.
     */
    async poll(gladys, device, config) {
      const entry = entryOfDevice(gladys, device);
      if (!entry) {
        return null;
      }
      const before = JSON.stringify(snapshotOf(entry));
      await read(gladys, entry, config);
      const events = await fireTransitions(gladys, entry);
      const transportChanged = await publishTransportOf(gladys, entry);
      const changed = transportChanged || before !== JSON.stringify(snapshotOf(entry));
      return { online: entry.online, events, changed };
    },

    /**
     * Read a device now on behalf of a scene action or a widget button:
     * states and badge are published, NO scene event is fired.
     */
    async refresh(gladys, externalId, config) {
      const entry = entryOfDevice(
        gladys,
        gladys.devices?.find((device) => device.external_id === externalId) ?? {
          external_id: externalId,
        },
      );
      if (!entry) {
        return null;
      }
      await read(gladys, entry, config);
      await publishTransportOf(gladys, entry);
      return snapshotOf(entry);
    },

    /** Badges of every device read at least once (on (re)connection). */
    async publishAllTransports(gladys) {
      const transports = transportEntries();
      if (transports.length > 0) {
        await gladys.publishTransports(transports);
        for (const transport of transports) {
          entries.get(transport.external_id).published = JSON.stringify(transport);
        }
      }
    },

    transportEntries,

    /** Last known state of a device, `null` when never read. */
    snapshot(externalId) {
      const entry = entries.get(externalId);
      return entry ? snapshotOf(entry) : null;
    },

    /** External ids of the devices the hub knows, in discovery order. */
    knownDeviceIds() {
      return [...entries.values()].filter((e) => e.platformId).map((e) => e.externalId);
    },

    /**
     * Connection test of the Configuration screen: read every configured
     * address and say what answered.
     */
    async testConnection(config) {
      if (config.hostList.length === 0) {
        return {
          en: 'Type the address of at least one JetKVM first.',
          fr: "Saisissez d'abord l'adresse d'au moins un JetKVM.",
          de: 'Geben Sie zuerst die Adresse mindestens eines JetKVM ein.',
          es: 'Escriba primero la dirección de al menos un JetKVM.',
        };
      }
      const lines = await Promise.all(
        config.hostList.map(async (host) => {
          try {
            const { reading } = await identify(host, config);
            return { host, ok: true, reading };
          } catch (err) {
            return { host, ok: false, error: err.message };
          }
        }),
      );
      return {
        en: lines.map((line) => describeTest(line, 'en')).join(' | '),
        fr: lines.map((line) => describeTest(line, 'fr')).join(' | '),
        de: lines.map((line) => describeTest(line, 'de')).join(' | '),
        es: lines.map((line) => describeTest(line, 'es')).join(' | '),
      };
    },
  };

  function snapshotOf(entry) {
    const info = entry.info ?? {};
    const metrics = entry.metrics?.metrics ?? {};
    return {
      externalId: entry.externalId,
      host: entry.host,
      online: entry.online,
      lastSeen: entry.lastSeen ? entry.lastSeen.toISOString() : null,
      lastError: entry.lastError,
      hostname: info.hostname ?? null,
      ipAddress: info.ipAddress ?? null,
      networkState: info.networkState ?? null,
      temperature: info.temperature ?? null,
      uptimeSeconds: info.uptimeSeconds ?? null,
      memUsedPct: info.memUsedPct ?? null,
      diskUsedPct: info.diskUsedPct ?? null,
      loadAverage: info.loadAverage ?? null,
      appVersion: appVersionOf(entry) ?? null,
      systemVersion: info.systemVersion ?? null,
      metricsStatus: entry.metrics?.status ?? METRICS_STATUS.DISABLED,
      cloudConnected: metrics.cloudConnected ?? null,
      timeSynced: metrics.timeSynced ?? null,
    };
  }
}

const TEST_TEXTS = {
  en: { ok: 'OK', app: 'app', fail: 'unreachable', metrics: 'password refused' },
  fr: { ok: 'OK', app: 'app', fail: 'injoignable', metrics: 'mot de passe refusé' },
  de: { ok: 'OK', app: 'App', fail: 'nicht erreichbar', metrics: 'Passwort abgelehnt' },
  es: { ok: 'OK', app: 'app', fail: 'inaccesible', metrics: 'contraseña rechazada' },
};

function describeTest({ host, ok, reading, error }, language) {
  const t = TEST_TEXTS[language];
  if (!ok) {
    return `${host}: ${t.fail} (${error})`;
  }
  const { info, metrics } = reading;
  const parts = [`${host}: ${t.ok}`];
  if (info.hostname) parts.push(info.hostname);
  if (info.appVersion ?? metrics.metrics.buildVersion) {
    parts.push(`${t.app} ${info.appVersion ?? metrics.metrics.buildVersion}`);
  }
  if (Number.isFinite(info.temperature)) parts.push(`${info.temperature} °C`);
  if (metrics.status === METRICS_STATUS.AUTH_FAILED) parts.push(t.metrics);
  return parts.join(', ');
}

/**
 * Create the `onPoll` dispatcher: read the device at the refresh interval
 * the user chose (`poll_frequency` config, in seconds).
 *
 * Gladys polls a device at a fixed pace, at most once a minute
 * (DEVICE_POLL_FREQUENCIES). The devices declare that minute, and the slower
 * interval of the config is applied here by skipping the polls in between:
 * the user can change it at any time, without re-creating the devices.
 *
 * Resolves the poll outcome, or `null` when the poll was skipped.
 */
export function createPoller(hub) {
  const lastReads = new Map();
  return async function pollDevice(gladys, device, config) {
    const now = Date.now();
    const lastRead = lastReads.get(device.external_id);
    if (
      lastRead !== undefined &&
      now - lastRead < config.poll_frequency * 1000 - POLL_TOLERANCE_MS
    ) {
      return null;
    }
    lastReads.set(device.external_id, now);
    return hub.poll(gladys, device, config);
  };
}
