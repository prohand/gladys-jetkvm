// -----------------------------------------------------------------------------
// Wiring of the SDK to the JetKVM hub: every handler, registered before
// connect(). Kept out of index.js so the tests run the whole flow against the
// SDK's fake Gladys (createFakeGladys), without network.
// -----------------------------------------------------------------------------

import { logger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './config.js';
import { createJetKvmHub, createPoller } from './devices/index.js';
import { SCENE_ACTIONS } from './scenes.js';
import { WIDGETS, refreshWidgets } from './widgets.js';

/**
 * Register every handler of the integration on a `GladysIntegration` (the
 * real one in index.js, the SDK's fake Gladys in the tests), before
 * `connect()`. `hubOptions` (`fetch`, `sleep`) reach the JetKVM client.
 * Resolves the hub, for the tests.
 */
export function registerIntegration(gladys, hubOptions = {}) {
  const hub = createJetKvmHub(hubOptions);

  // Current configuration (hot-reloaded via onConfigUpdated).
  let config = normalizeConfig();

  // Read every configured JetKVM, publish the devices, their badges and the
  // application-level status of the Configuration screen.
  async function publishDevices() {
    const devices = await hub.discover(gladys, config);
    await gladys.publishDiscoveredDevices(devices);
    await hub.publishAllTransports(gladys);
    await reportConnectionStatus();
  }

  async function reportConnectionStatus() {
    if (config.hostList.length === 0) {
      await gladys.setConnectionStatus(false, {
        en: 'Type the address of your JetKVM in the configuration.',
        fr: "Saisissez l'adresse de votre JetKVM dans la configuration.",
        de: 'Geben Sie die Adresse Ihres JetKVM in der Konfiguration ein.',
        es: 'Escriba la dirección de su JetKVM en la configuración.',
      });
      return;
    }
    const answering = hub
      .knownDeviceIds()
      .map((id) => hub.snapshot(id))
      .filter((snapshot) => snapshot.online && config.hostList.includes(snapshot.host));
    if (answering.length > 0) {
      await gladys.setConnectionStatus(true);
      return;
    }
    await gladys.setConnectionStatus(false, {
      en: 'No JetKVM answers: check the address and that api-setup.sh is installed.',
      fr: "Aucun JetKVM ne répond : vérifiez l'adresse et l'installation d'api-setup.sh.",
      de: 'Kein JetKVM antwortet: Adresse und Installation von api-setup.sh prüfen.',
      es: 'Ningún JetKVM responde: compruebe la dirección y la instalación de api-setup.sh.',
    });
  }

  // --- Discovery: Gladys asks for the list of devices --------------------------
  gladys.onScanRequest(async () => {
    logger.info('onScanRequest -> reading the configured JetKVM devices');
    await publishDevices();
  });

  // --- Polling: Gladys asks to refresh a device --------------------------------
  // Gladys polls the devices once a minute; the poller reads them at the
  // interval the user chose in the config, publishes the states and fires the
  // scene triggers of the transitions (offline, reboot, firmware update).
  const pollDevice = createPoller(hub);
  gladys.onPoll(async (device) => {
    const outcome = await pollDevice(gladys, device, config);
    if (outcome === null) {
      logger.debug(`onPoll skipped (not due) for ${device.external_id}`);
      return;
    }
    if (outcome.changed) {
      refreshWidgets(gladys);
    }
  });

  // --- Manifest actions: buttons in the Configuration screen -------------------
  gladys.onAction('test_connection', () => hub.testConnection(config));

  // --- Scene actions ----------------------------------------------------------
  for (const [actionKey, handler] of Object.entries(SCENE_ACTIONS)) {
    gladys.onSceneAction(actionKey, (fields) => handler(gladys, { fields, config, hub }));
  }

  // --- Dashboard widgets -------------------------------------------------------
  for (const [widgetKey, widget] of Object.entries(WIDGETS)) {
    gladys.onWidgetGet(widgetKey, (request) => widget.get(gladys, { ...request, config, hub }));
    gladys.onWidgetAction(widgetKey, (actionKey, params, { settings }) =>
      widget.action(gladys, { actionKey, params, settings, config, hub }),
    );
  }

  // --- Configuration updated by the user ---------------------------------------
  gladys.onConfigUpdated(async (newConfig) => {
    logger.info('onConfigUpdated -> new configuration received');
    config = normalizeConfig(newConfig);
    // New addresses, port or password: read everything again. Re-publishing is
    // idempotent (upsert by external_id) and updates the HOST param.
    await publishDevices();
    refreshWidgets(gladys);
  });

  // --- Connection lifecycle ----------------------------------------------------
  gladys.on('connected', async () => {
    try {
      config = normalizeConfig(await gladys.getConfig());
      await publishDevices();
      // The nudges sent while the socket was down were dropped: re-sync the
      // open dashboards.
      refreshWidgets(gladys);
    } catch (err) {
      logger.error('Post-connection initialization failed', err);
      await gladys
        .setConnectionStatus(false, {
          en: 'Initialization failed, check the integration logs.',
          fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
          de: 'Die Initialisierung ist fehlgeschlagen, prüfen Sie die Logs der Integration.',
          es: 'La inicialización falló, consulte los registros de la integración.',
        })
        .catch(() => {});
    }
  });

  return hub;
}
