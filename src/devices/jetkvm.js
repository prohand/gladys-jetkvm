// -----------------------------------------------------------------------------
// Device type: JETKVM
//
// One Gladys device per JetKVM, with the readings of the Home Assistant
// integration this one reproduces: SoC temperature, uptime, free memory, free
// storage and the two firmware versions. Everything is read-only.
//
// This module is pure (no network, no state): it turns a `/device_info`
// reading (see src/jetkvmClient.js) into the discovery payload and the states.
// The polling, the events and the reachability live in src/devices/index.js.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';

export const DEVICE_TYPE = 'jetkvm';

// Name of the device param holding the address the JetKVM is read at: a
// device created by the user carries it after a restart of the container.
export const HOST_PARAM = 'HOST';

// Feature keys: part of the feature external ids, never rename one.
export const FEATURE = {
  TEMPERATURE: 'temperature',
  UPTIME: 'uptime',
  MEMORY_AVAILABLE: 'memory-available',
  STORAGE_AVAILABLE: 'storage-available',
  APP_VERSION: 'app-version',
  SYSTEM_VERSION: 'system-version',
};

const TEN_YEARS_SECONDS = 10 * 365 * 24 * 3600;

/**
 * Unique, stable id of a JetKVM: the serial number of the SoC, else the MAC
 * address of its Ethernet port. Never the hostname nor the IP address, which
 * the user can change. `null` when the device exposes neither.
 */
export function platformIdOf(info) {
  if (info.serialNumber) {
    return info.serialNumber.toLowerCase().replace(/[^a-z0-9]/g, '');
  }
  if (info.macAddress) {
    const mac = info.macAddress.toLowerCase().replace(/[^0-9a-f]/g, '');
    return mac.length === 12 ? `mac-${mac}` : null;
  }
  return null;
}

export function externalIdsOf(gladys, platformId) {
  return gladys.externalIds(DEVICE_TYPE, platformId);
}

/**
 * Discovery payload of one JetKVM.
 */
export function buildDevice(gladys, { platformId, host, info }) {
  const ids = externalIdsOf(gladys, platformId);
  const label = info?.hostname ?? host;
  return {
    name: label && label !== 'jetkvm' ? `JetKVM ${label}` : 'JetKVM',
    external_id: ids.device,
    model: info?.model ?? 'JetKVM',
    // Re-publishing upserts the params of a created device: a new DHCP
    // address reaches it without the user doing anything.
    params: [{ name: HOST_PARAM, value: host }],
    should_poll: true,
    // Gladys polls once a minute at most; the user's slower interval is
    // applied by skipping polls (createPoller in src/devices/index.js).
    poll_frequency: DEVICE_POLL_FREQUENCIES.EVERY_MINUTES,
    features: [
      {
        name: 'Temperature',
        external_id: ids.feature(FEATURE.TEMPERATURE),
        category: DEVICE_FEATURE_CATEGORIES.DEVICE_TEMPERATURE_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.CELSIUS,
        min: -40,
        max: 125,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      },
      {
        name: 'Uptime',
        external_id: ids.feature(FEATURE.UPTIME),
        category: DEVICE_FEATURE_CATEGORIES.DURATION,
        type: DEVICE_FEATURE_TYPES.DURATION.INTEGER,
        unit: DEVICE_FEATURE_UNITS.SECONDS,
        min: 0,
        max: TEN_YEARS_SECONDS,
        read_only: true,
        has_feedback: false,
        keep_history: false,
      },
      {
        name: 'Free memory',
        external_id: ids.feature(FEATURE.MEMORY_AVAILABLE),
        category: DEVICE_FEATURE_CATEGORIES.DATA,
        type: DEVICE_FEATURE_TYPES.DATA.SIZE,
        unit: DEVICE_FEATURE_UNITS.MEGABYTE,
        min: 0,
        max: 4096,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      },
      {
        name: 'Free storage',
        external_id: ids.feature(FEATURE.STORAGE_AVAILABLE),
        category: DEVICE_FEATURE_CATEGORIES.DATA,
        type: DEVICE_FEATURE_TYPES.DATA.SIZE,
        unit: DEVICE_FEATURE_UNITS.MEGABYTE,
        min: 0,
        max: 65536,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      },
      {
        name: 'App version',
        external_id: ids.feature(FEATURE.APP_VERSION),
        category: DEVICE_FEATURE_CATEGORIES.TEXT,
        type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
        min: 0,
        max: 0,
        read_only: true,
        has_feedback: false,
        keep_history: false,
      },
      {
        name: 'System version',
        external_id: ids.feature(FEATURE.SYSTEM_VERSION),
        category: DEVICE_FEATURE_CATEGORIES.TEXT,
        type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
        min: 0,
        max: 0,
        read_only: true,
        has_feedback: false,
        keep_history: false,
      },
    ],
  };
}

const kbToMb = (kb) => Math.round((kb / 1024) * 10) / 10;

/**
 * States of one reading, in the `publishChangedStates` format. A value the
 * device did not report is left out (its last state stays in Gladys).
 */
export function statesOf(gladys, platformId, info, appVersion = info.appVersion) {
  const ids = externalIdsOf(gladys, platformId);
  const states = [];
  const number = (key, value) => {
    if (Number.isFinite(value)) {
      states.push({ device_feature_external_id: ids.feature(key), state: value });
    }
  };
  const text = (key, value) => {
    if (value) {
      states.push({ device_feature_external_id: ids.feature(key), text: value });
    }
  };
  number(FEATURE.TEMPERATURE, info.temperature);
  number(
    FEATURE.UPTIME,
    Number.isFinite(info.uptimeSeconds) ? Math.floor(info.uptimeSeconds) : null,
  );
  number(
    FEATURE.MEMORY_AVAILABLE,
    Number.isFinite(info.memAvailableKb) ? kbToMb(info.memAvailableKb) : null,
  );
  number(
    FEATURE.STORAGE_AVAILABLE,
    Number.isFinite(info.diskAvailableKb) ? kbToMb(info.diskAvailableKb) : null,
  );
  text(FEATURE.APP_VERSION, appVersion);
  text(FEATURE.SYSTEM_VERSION, info.systemVersion);
  return states;
}
