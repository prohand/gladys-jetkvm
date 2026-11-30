// -----------------------------------------------------------------------------
// Scene actions (SDK v0.14+, Gladys 5.1+).
//
// Each action declared in the manifest `scene_actions` field is handled here,
// keyed by the same `key`; index.js registers every entry with
// `gladys.onSceneAction(key, ...)`. The handler receives the RESOLVED fields
// and resolves the declared `outputs` (scalars only).
//
// Scene TRIGGERS are fired by the polls, see src/devices/index.js.
//
// A refresh asked by a scene never fires a scene event: a scene bound to that
// event would loop through the integration.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'scenes' });

export const SCENE_ACTIONS = {
  /**
   * Read a JetKVM now and hand its main values to the next actions of the
   * scene. An unreachable JetKVM is not a failure: `online` is false, and the
   * scene author gates the following actions on it.
   */
  async refresh_kvm(gladys, { fields, config, hub }) {
    logger.info(`Scene action refresh_kvm <- ${fields.device}`);
    const snapshot = await hub.refresh(gladys, fields.device, config);
    if (!snapshot) {
      throw new Error(`${fields.device} is not a JetKVM of this integration`);
    }
    const outputs = { online: snapshot.online === true };
    if (snapshot.online) {
      if (Number.isFinite(snapshot.temperature)) outputs.temperature = snapshot.temperature;
      if (Number.isFinite(snapshot.uptimeSeconds)) {
        outputs.uptime_seconds = Math.floor(snapshot.uptimeSeconds);
      }
      if (snapshot.appVersion) outputs.app_version = snapshot.appVersion;
    }
    return outputs;
  },
};
