# JetKVM

Überwachen Sie Ihre [JetKVM](https://jetkvm.com) IP-KVMs aus Gladys, in Ihrem lokalen Netzwerk: SoC-Temperatur, Laufzeit, freier Arbeits- und Speicherplatz, Firmware-Versionen und — mit dem Passwort — die Verbindung zu JetKVM Cloud und die Zeitsynchronisation. Gladys benachrichtigt Ihre Szenen, wenn ein JetKVM offline geht, neu startet oder ein Firmware-Update erhält.

Alles bleibt in Ihrem Netzwerk: kein Konto, keine Cloud. Die Integration bildet die Home-Assistant-Community-Integration [HomeAssistant-JetKVM](https://github.com/Poshy163/HomeAssistant-JetKVM) nach und liest dieselben Quellen.

## Voraussetzungen

Die JetKVM-Firmware hat keine öffentliche API. Wie die Home-Assistant-Integration liest Gladys eine kleine lokale API (Port 8800), die das Skript `api-setup.sh` installiert. Installieren Sie es einmal auf jedem JetKVM:

1. Öffnen Sie in der JetKVM-Weboberfläche **Settings → Advanced**, aktivieren Sie den **Developer mode** und fügen Sie Ihren öffentlichen SSH-Schlüssel ein.
2. Verbinden Sie sich von einem Rechner Ihres Netzwerks mit dem JetKVM und führen Sie das Skript aus:

   ```bash
   ssh root@<jetkvm-ip>
   wget --no-check-certificate -qO- https://raw.githubusercontent.com/Poshy163/HomeAssistant-JetKVM/main/api-setup.sh | sh
   ```

3. Prüfen Sie, dass `http://<jetkvm-ip>:8800/device_info` in Ihrem Browser antwortet.

Das Skript übersteht Neustarts. Um es später zu entfernen, führen Sie denselben Befehl mit `sh -s -- --uninstall` statt `sh` aus. Lesen Sie das Skript, bevor Sie es ausführen: Es stammt aus einem Drittprojekt, weder von JetKVM noch von Gladys.

## Installation

1. Öffnen Sie in Gladys **Integrationen** und dann den Store der externen Integrationen.
2. Suchen Sie **JetKVM** und klicken Sie auf **Installieren**.
3. Warten Sie, bis der Container gestartet ist: Die Integration erscheint in der Liste.

## Konfiguration

Öffnen Sie den Tab **Konfiguration** der Integration:

- **JetKVM-Adressen**: die IP-Adresse oder der Hostname jedes JetKVM, durch Kommas getrennt (`192.168.1.50, jetkvm-buero.local`). Geben Sie Ihren JetKVM nach Möglichkeit eine feste Adresse in Ihrem Router.
- **API-Port**: der Port der `api-setup.sh`-API, 8800, sofern nicht geändert.
- **JetKVM-Passwort** (optional): das Passwort der JetKVM-Weboberfläche. Es liefert den Status der JetKVM-Cloud-Verbindung und der Zeitsynchronisation (Prometheus-Metriken des JetKVM). Ohne Passwort funktioniert alles andere. Es verlässt nie Ihr Netzwerk und erscheint nie in den Logs.
- **Aktualisierungsintervall**: wie oft jeder JetKVM gelesen wird, in Sekunden (mindestens eine Minute).

Speichern Sie und klicken Sie auf **Verbindung testen**: Für jede Adresse meldet die Integration, ob der JetKVM antwortet, mit Name, Version und Temperatur. Die JetKVM erscheinen dann im Tab **Erkennung**: Fügen Sie sie hinzu.

## Geräte

Jeder JetKVM wird zu einem Gladys-Gerät mit diesen Funktionen:

| Funktion             | Einheit | Detail                                |
| -------------------- | ------- | ------------------------------------- |
| Temperatur           | °C      | SoC-Temperatur                        |
| Laufzeit             | s       | Zeit seit dem letzten Neustart        |
| Freier Speicher      | MB      | Verfügbarer Arbeitsspeicher           |
| Freier Speicherplatz | MB      | Verfügbarer Platz im Root-Dateisystem |
| App-Version          | Text    | Version der JetKVM-Anwendung          |
| Systemversion        | Text    | Version des JetKVM-Systems            |

Die Gerätekarte trägt ein Abzeichen: **lokal**, wenn der JetKVM antwortet, sonst **nicht erreichbar**, mit einem orangefarbenen Punkt, wenn der JetKVM das Passwort ablehnt.

Der Videostream des JetKVM (WebRTC) ist in Gladys nicht verfügbar: Nutzen Sie dafür die JetKVM-Weboberfläche.

## Szenen und Dashboards

**Szenen-Auslöser**

- **JetKVM online oder offline**: Ein JetKVM antwortet nicht mehr oder wieder. Filtern Sie nach JetKVM und neuem Status; die Szene erhält `status` (`online` oder `offline`) und `host`.
- **JetKVM neu gestartet**: Die Laufzeit eines JetKVM ist auf null zurückgegangen. Die Szene erhält `uptime_seconds`.
- **JetKVM-Firmware aktualisiert**: Die App- oder Systemversion hat sich geändert. Die Szene erhält `app_version`, `previous_app_version`, `system_version` und `previous_system_version`.

Die Auslöser werden bei jedem Lesen des JetKVM ausgewertet (Aktualisierungsintervall der Konfiguration).

**Szenen-Aktion**

- **JetKVM auslesen**: liest den gewählten JetKVM sofort und gibt den nächsten Aktionen `online`, `temperature`, `uptime_seconds` und `app_version`. Ein nicht erreichbarer JetKVM ist kein Fehler: `online` ist dann falsch, prüfen Sie es in einer Bedingung.

**Dashboard-Widget**

- **JetKVM-Status**: Verbindung, Live-Temperatur, belegter Arbeits- und Speicherplatz, Laufzeit, Firmware-Versionen, Ethernet-Verbindung und — mit dem Passwort — der Status von JetKVM Cloud und der Zeitsynchronisation eines JetKVM, mit einer Schaltfläche **Aktualisieren**. Wählen Sie den JetKVM in den Widget-Einstellungen (standardmäßig der erste).

## Fehlerbehebung

- **„Kein JetKVM antwortet“**: Prüfen Sie die Adresse, dass `api-setup.sh` installiert ist (`http://<jetkvm-ip>:8800/device_info` muss antworten) und dass Gladys das Netzwerk des JetKVM erreicht.
- **„Passwort abgelehnt“**: Geben Sie das Passwort der JetKVM-Weboberfläche erneut ein oder lassen Sie das Feld leer.
- **Ein JetKVM hat die Adresse gewechselt**: Aktualisieren Sie die Adressliste; das Gerät behält seinen Verlauf (es wird über seine Seriennummer erkannt, nicht über seine Adresse).

## Hilfe

Eine Frage oder ein Problem? Fragen Sie im [Forum der Gladys-Community](https://community.gladysassistant.com) oder eröffnen Sie ein Issue im [GitHub-Repository](https://github.com/prohand/gladys-jetkvm/issues).
