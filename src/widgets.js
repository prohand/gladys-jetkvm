// -----------------------------------------------------------------------------
// Dashboard widgets (SDK v0.14+, Gladys 5.1+).
//
// The manifest `widgets` field declares the widget identity; at runtime the
// integration returns a DECLARATIVE content the core renders with its own
// theme. Each entry of WIDGETS is keyed by the widget `key` and exposes:
//   - get(gladys, { settings, language, units, config, hub }): the content,
//     registered by index.js with `gladys.onWidgetGet(key, ...)`;
//   - action(gladys, { actionKey, params, settings, config, hub }): a tapped
//     `button`, registered with `gladys.onWidgetAction`.
// The contents are checked in the tests with `validateWidgetContent`.
// -----------------------------------------------------------------------------

import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { METRICS_STATUS } from './jetkvmClient.js';
import { externalIdsOf, FEATURE } from './devices/jetkvm.js';

const logger = createLogger({ name: 'widgets' });

// Widget key, as declared in the manifest `widgets` field.
export const KVM_STATUS_WIDGET = 'kvm_status';

// Keys of the `button` actions the content declares.
export const KVM_STATUS_ACTIONS = { REFRESH: 'refresh' };

const TEXTS = {
  empty: {
    en: 'No JetKVM yet: type its address in the configuration, then add it from the Discovery tab.',
    fr: "Aucun JetKVM pour l'instant : saisissez son adresse dans la configuration, puis ajoutez-le depuis l'onglet Découverte.",
    de: 'Noch kein JetKVM: Geben Sie seine Adresse in der Konfiguration ein und fügen Sie ihn im Tab Erkennung hinzu.',
    es: 'Aún no hay ningún JetKVM: escriba su dirección en la configuración y añádalo desde la pestaña Descubrimiento.',
  },
  reading: {
    en: 'Reading the JetKVM…',
    fr: 'Lecture du JetKVM…',
    de: 'JetKVM wird gelesen…',
    es: 'Leyendo el JetKVM…',
  },
  temperature: { en: 'Temperature', fr: 'Température', de: 'Temperatur', es: 'Temperatura' },
  memory: { en: 'Memory used', fr: 'Mémoire utilisée', de: 'Speicher belegt', es: 'Memoria usada' },
  storage: {
    en: 'Storage used',
    fr: 'Stockage utilisé',
    de: 'Speicherplatz belegt',
    es: 'Almacenamiento usado',
  },
  uptime: { en: 'Uptime', fr: 'Allumé depuis', de: 'Laufzeit', es: 'Tiempo activo' },
  connection: { en: 'Connection', fr: 'Connexion', de: 'Verbindung', es: 'Conexión' },
  online: { en: 'Online', fr: 'En ligne', de: 'Online', es: 'En línea' },
  offline: { en: 'Offline', fr: 'Hors ligne', de: 'Offline', es: 'Sin conexión' },
  appVersion: {
    en: 'App version',
    fr: "Version de l'application",
    de: 'App-Version',
    es: 'Versión de la app',
  },
  systemVersion: {
    en: 'System version',
    fr: 'Version du système',
    de: 'Systemversion',
    es: 'Versión del sistema',
  },
  network: {
    en: 'Ethernet link',
    fr: 'Lien Ethernet',
    de: 'Ethernet-Verbindung',
    es: 'Enlace Ethernet',
  },
  cloud: { en: 'JetKVM Cloud', fr: 'JetKVM Cloud', de: 'JetKVM Cloud', es: 'JetKVM Cloud' },
  timeSync: {
    en: 'Time synchronized',
    fr: 'Heure synchronisée',
    de: 'Zeit synchronisiert',
    es: 'Hora sincronizada',
  },
  metrics: { en: 'Metrics', fr: 'Métriques', de: 'Metriken', es: 'Métricas' },
  passwordRefused: {
    en: 'Password refused',
    fr: 'Mot de passe refusé',
    de: 'Passwort abgelehnt',
    es: 'Contraseña rechazada',
  },
  connected: { en: 'Connected', fr: 'Connecté', de: 'Verbunden', es: 'Conectado' },
  disconnected: { en: 'Disconnected', fr: 'Déconnecté', de: 'Getrennt', es: 'Desconectado' },
  yes: { en: 'Yes', fr: 'Oui', de: 'Ja', es: 'Sí' },
  no: { en: 'No', fr: 'Non', de: 'Nein', es: 'No' },
  refresh: { en: 'Refresh', fr: 'Actualiser', de: 'Aktualisieren', es: 'Actualizar' },
  refreshed: {
    en: 'JetKVM refreshed.',
    fr: 'JetKVM actualisé.',
    de: 'JetKVM aktualisiert.',
    es: 'JetKVM actualizado.',
  },
  unreachable: {
    en: 'The JetKVM does not answer.',
    fr: 'Le JetKVM ne répond pas.',
    de: 'Der JetKVM antwortet nicht.',
    es: 'El JetKVM no responde.',
  },
};

const UPTIME_UNITS = {
  en: { d: 'd', h: 'h', m: 'min' },
  fr: { d: 'j', h: 'h', m: 'min' },
  de: { d: 'T', h: 'h', m: 'min' },
  es: { d: 'd', h: 'h', m: 'min' },
};

/**
 * Short uptime, one text per language (≤ 12 characters: a tile value).
 */
export function formatUptime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const texts = {};
  for (const [language, unit] of Object.entries(UPTIME_UNITS)) {
    if (days >= 100) {
      texts[language] = `${days} ${unit.d}`;
    } else if (days > 0) {
      texts[language] = `${days} ${unit.d} ${hours} ${unit.h}`;
    } else {
      texts[language] = `${hours} ${unit.h} ${minutes} ${unit.m}`;
    }
  }
  return texts;
}

const boolRow = (label, icon, value, onText, offText) => ({
  label,
  icon,
  value: value ? onText : offText,
  color: value ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.WARNING,
});

function statusItems(snapshot) {
  const items = [
    {
      label: TEXTS.connection,
      icon: 'wifi',
      value: snapshot.online ? TEXTS.online : TEXTS.offline,
      color: snapshot.online ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.DANGER,
    },
  ];
  if (snapshot.appVersion) {
    items.push({
      label: TEXTS.appVersion,
      icon: 'package',
      value: snapshot.appVersion,
      color: WIDGET_COLORS.NEUTRAL,
    });
  }
  if (snapshot.systemVersion) {
    items.push({
      label: TEXTS.systemVersion,
      icon: 'cpu',
      value: snapshot.systemVersion,
      color: WIDGET_COLORS.NEUTRAL,
    });
  }
  if (snapshot.online && snapshot.networkState) {
    items.push(
      boolRow(
        TEXTS.network,
        'link',
        snapshot.networkState === 'up',
        snapshot.networkState,
        snapshot.networkState,
      ),
    );
  }
  if (snapshot.metricsStatus === METRICS_STATUS.OK) {
    if (snapshot.cloudConnected !== null) {
      items.push(
        boolRow(TEXTS.cloud, 'cloud', snapshot.cloudConnected, TEXTS.connected, TEXTS.disconnected),
      );
    }
    if (snapshot.timeSynced !== null) {
      items.push(boolRow(TEXTS.timeSync, 'clock', snapshot.timeSynced, TEXTS.yes, TEXTS.no));
    }
  } else if (snapshot.metricsStatus === METRICS_STATUS.AUTH_FAILED) {
    items.push({
      label: TEXTS.metrics,
      icon: 'lock',
      value: TEXTS.passwordRefused,
      color: WIDGET_COLORS.WARNING,
    });
  }
  return items;
}

function tiles(gladys, snapshot, platformId) {
  const components = [];
  if (platformId) {
    // Live tile: follows the published states over the core real-time path.
    components.push({
      type: 'value',
      label: TEXTS.temperature,
      icon: 'thermometer',
      device_feature: externalIdsOf(gladys, platformId).feature(FEATURE.TEMPERATURE),
    });
  }
  if (!snapshot.online) {
    return components;
  }
  if (Number.isFinite(snapshot.memUsedPct)) {
    components.push({
      type: 'value',
      label: TEXTS.memory,
      icon: 'layers',
      value: Math.round(snapshot.memUsedPct),
      unit: '%',
      color: snapshot.memUsedPct >= 90 ? WIDGET_COLORS.WARNING : WIDGET_COLORS.NEUTRAL,
    });
  }
  if (Number.isFinite(snapshot.diskUsedPct)) {
    components.push({
      type: 'value',
      label: TEXTS.storage,
      icon: 'hard-drive',
      value: Math.round(snapshot.diskUsedPct),
      unit: '%',
      color: snapshot.diskUsedPct >= 90 ? WIDGET_COLORS.WARNING : WIDGET_COLORS.NEUTRAL,
    });
  }
  if (Number.isFinite(snapshot.uptimeSeconds)) {
    components.push({
      type: 'value',
      label: TEXTS.uptime,
      icon: 'clock',
      value: formatUptime(snapshot.uptimeSeconds),
    });
  }
  return components;
}

// The JetKVM a widget instance shows: the one chosen in its settings, else
// the first one the integration knows.
function chosenDevice(settings, hub) {
  return settings?.device || hub.knownDeviceIds()[0] || null;
}

export const WIDGETS = {
  [KVM_STATUS_WIDGET]: {
    async get(gladys, { settings, config, hub }) {
      logger.debug(`onWidgetGet <- ${KVM_STATUS_WIDGET}`);
      const externalId = chosenDevice(settings, hub);
      if (!externalId) {
        return { ttl_seconds: 300, components: [{ type: 'text', text: TEXTS.empty }] };
      }
      const snapshot = hub.snapshot(externalId);
      if (!snapshot || snapshot.online === null) {
        // Never read since the container started: read it in the background
        // (the 15 s ack would not cover an unreachable device), then nudge.
        hub
          .refresh(gladys, externalId, config)
          .then((read) => read && gladys.requestWidgetRefresh(KVM_STATUS_WIDGET))
          .catch((err) => logger.warn(`Widget read failed: ${err.message}`));
        return { ttl_seconds: 15, components: [{ type: 'text', text: TEXTS.reading }] };
      }
      const prefix = externalIdsOf(gladys, '').device;
      const platformId = externalId.startsWith(prefix) ? externalId.slice(prefix.length) : null;
      const title = snapshot.hostname ?? snapshot.host;
      return {
        // The computed rows follow the polls; index.js nudges the widget when
        // a poll changes them, the TTL is a safety net.
        ttl_seconds: Math.min(3600, Math.max(60, config.poll_frequency)),
        components: [
          ...(title
            ? [{ type: 'text', variant: 'heading', text: `JetKVM ${title}`.slice(0, 40) }]
            : []),
          ...tiles(gladys, snapshot, platformId),
          { type: 'status', items: statusItems(snapshot) },
          {
            type: 'button',
            label: TEXTS.refresh,
            icon: 'refresh-cw',
            style: 'secondary',
            // `params` are declared here and sent back as-is: never user input.
            action: { key: KVM_STATUS_ACTIONS.REFRESH, params: { device: externalId } },
          },
        ],
      };
    },

    async action(gladys, { actionKey, params, config, hub }) {
      logger.info(`onWidgetAction <- ${KVM_STATUS_WIDGET}.${actionKey}`);
      if (actionKey === KVM_STATUS_ACTIONS.REFRESH) {
        const snapshot = await hub.refresh(gladys, params.device, config);
        if (!snapshot) {
          throw new Error('Unknown JetKVM');
        }
        return snapshot.online ? TEXTS.refreshed : TEXTS.unreachable;
      }
      // Throwing acks the action as failed: the message reaches the user.
      throw new Error(`Unknown widget action: ${actionKey}`);
    },
  },
};

/**
 * Freshness nudge: ask the core to re-pull every widget NOW instead of
 * waiting for the content TTL (rate-limited core-side, dropped while
 * disconnected: also called after every (re)connection).
 */
export function refreshWidgets(gladys) {
  for (const key of Object.keys(WIDGETS)) {
    gladys.requestWidgetRefresh(key);
  }
}
