# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.1.1] - 2026-12-22

- Maintenance release, no functional change.

## [1.1.0] - 2026-11-30

### Added

- First version of the JetKVM integration, created from the Gladys JavaScript template.
- Local monitoring of one or several JetKVM IP KVMs, like the Home Assistant JetKVM integration: SoC temperature, uptime, free memory, free storage, app and system versions, read from the local API that `api-setup.sh` installs on the JetKVM (port 8800).
- Optional JetKVM password: JetKVM Cloud connection and time synchronization status, read from the Prometheus metrics of the JetKVM.
- Transport badge per JetKVM (local / unreachable, degraded when the password is refused) and connection status in the Configuration screen.
- "Test the connection" button in the Configuration screen.
- Scene triggers: JetKVM online or offline, JetKVM restarted, JetKVM firmware updated.
- Scene action: read a JetKVM now (outputs: online, temperature, uptime, app version).
- Dashboard widget "JetKVM status".
- Documentation in English, French, German and Spanish, and a cover image.

### Changed

- `@gladysassistant/integration-sdk` checked at its latest version (0.16.1).

### Removed

- The demonstration devices, the Open-Meteo weather example and the example scene trigger, scene action and widget of the template.

[Unreleased]: https://github.com/prohand/gladys-jetkvm/compare/v1.1.1...HEAD
[1.1.1]: https://github.com/prohand/gladys-jetkvm/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/prohand/gladys-jetkvm/releases/tag/v1.1.0
