# JetKVM

Monitor your JetKVM IP KVMs from Gladys, on the local network: temperature, uptime, free memory and storage, firmware versions, JetKVM Cloud and time sync status, with scene triggers (offline, restart, firmware update), a scene action and a dashboard widget.

_Surveillez vos KVM IP JetKVM depuis Gladys, en local._

The integration reproduces the community Home Assistant integration [HomeAssistant-JetKVM](https://github.com/Poshy163/HomeAssistant-JetKVM): it reads the local API that its `api-setup.sh` script installs on the JetKVM (see the documentation).

An external integration for [Gladys Assistant](https://gladysassistant.com), built with the official SDK [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js) (`^0.16.1`), from the [official JavaScript template](https://github.com/GladysAssistant/integration-template-js).

## Install

From Gladys: **Integrations** → external integrations store → **JetKVM** → **Install**.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) · [Deutsch](docs/de.md) · [Español](docs/es.md).

## Develop

```bash
npm install
npm test
npm run lint
npm run format:check
```

Edit in the browser: https://github.dev/prohand/gladys-jetkvm · Open in a codespace: https://codespaces.new/prohand/gladys-jetkvm

The Docker image is published by the **Release** workflow as `ghcr.io/prohand/gladys-jetkvm:1.0.0`. SDK reference: [SDK README](https://github.com/GladysAssistant/integration-sdk-js#readme). Manifest and release process: [template README](https://github.com/GladysAssistant/integration-template-js#readme).

## License

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)
