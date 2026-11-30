# JetKVM

Surveillez vos KVM IP [JetKVM](https://jetkvm.com) depuis Gladys, sur votre réseau local : température du SoC, durée de fonctionnement, mémoire et stockage libres, versions du firmware et — avec le mot de passe — la connexion à JetKVM Cloud et la synchronisation de l'heure. Gladys prévient vos scènes quand un JetKVM passe hors ligne, redémarre ou reçoit une mise à jour.

Tout reste sur votre réseau : pas de compte, pas de cloud. L'intégration reproduit l'intégration Home Assistant communautaire [HomeAssistant-JetKVM](https://github.com/Poshy163/HomeAssistant-JetKVM) et lit les mêmes sources.

## Prérequis

Le firmware JetKVM n'a pas d'API publique. Comme l'intégration Home Assistant, Gladys lit une petite API locale (port 8800) installée par le script `api-setup.sh`. Installez-le une fois sur chaque JetKVM :

1. Dans l'interface web du JetKVM, ouvrez **Settings → Advanced**, activez le **Developer mode** et collez votre clé SSH publique.
2. Depuis un ordinateur de votre réseau, connectez-vous au JetKVM et lancez le script :

   ```bash
   ssh root@<ip-du-jetkvm>
   wget --no-check-certificate -qO- https://raw.githubusercontent.com/Poshy163/HomeAssistant-JetKVM/main/api-setup.sh | sh
   ```

3. Vérifiez que `http://<ip-du-jetkvm>:8800/device_info` répond dans votre navigateur.

Le script survit aux redémarrages. Pour le retirer plus tard, lancez la même commande en remplaçant `sh` par `sh -s -- --uninstall`. Lisez le script avant de le lancer : il vient d'un projet tiers, ni de JetKVM ni de Gladys.

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis le store des intégrations externes.
2. Cherchez **JetKVM** et cliquez sur **Installer**.
3. Attendez que le conteneur démarre : l'intégration apparaît dans la liste.

## Configuration

Ouvrez l'onglet **Configuration** de l'intégration :

- **Adresses des JetKVM** : l'adresse IP ou le nom d'hôte de chaque JetKVM, séparés par des virgules (`192.168.1.50, jetkvm-bureau.local`). Donnez si possible une adresse fixe à vos JetKVM dans votre box.
- **Port de l'API** : le port de l'API `api-setup.sh`, 8800 sauf si vous l'avez changé.
- **Mot de passe du JetKVM** (facultatif) : le mot de passe de l'interface web du JetKVM. Il donne l'état de la connexion à JetKVM Cloud et de la synchronisation de l'heure (métriques Prometheus du JetKVM). Sans lui, tout le reste fonctionne. Il ne quitte jamais votre réseau et n'apparaît jamais dans les logs.
- **Intervalle de rafraîchissement** : fréquence de lecture de chaque JetKVM, en secondes (une minute minimum).

Enregistrez, puis cliquez sur **Tester la connexion** : pour chaque adresse, l'intégration indique si le JetKVM répond, avec son nom, sa version et sa température. Les JetKVM apparaissent ensuite dans l'onglet **Découverte** : ajoutez-les.

## Appareils

Chaque JetKVM devient un appareil Gladys avec ces fonctionnalités :

| Fonctionnalité           | Unité | Détail                                       |
| ------------------------ | ----- | -------------------------------------------- |
| Température              | °C    | Température du SoC                           |
| Durée de fonctionnement  | s     | Temps depuis le dernier redémarrage          |
| Mémoire libre            | Mo    | Mémoire vive disponible                      |
| Stockage libre           | Mo    | Espace disponible sur le système de fichiers |
| Version de l'application | texte | Version de l'application JetKVM              |
| Version du système       | texte | Version du système JetKVM                    |

La carte de l'appareil porte un badge : **local** quand le JetKVM répond, **injoignable** sinon, avec un point orange quand le JetKVM refuse le mot de passe.

Le flux vidéo du JetKVM (WebRTC) n'est pas disponible dans Gladys : utilisez pour cela l'interface web du JetKVM.

## Scènes et tableaux de bord

**Déclencheurs de scène**

- **JetKVM en ligne ou hors ligne** : un JetKVM ne répond plus, ou répond de nouveau. Filtrez sur le JetKVM et sur le nouvel état ; la scène reçoit `status` (`online` ou `offline`) et `host`.
- **JetKVM redémarré** : la durée de fonctionnement d'un JetKVM est revenue à zéro. La scène reçoit `uptime_seconds`.
- **Firmware JetKVM mis à jour** : la version de l'application ou du système a changé. La scène reçoit `app_version`, `previous_app_version`, `system_version` et `previous_system_version`.

Les déclencheurs sont évalués à chaque lecture du JetKVM (intervalle de rafraîchissement de la configuration).

**Action de scène**

- **Lire un JetKVM** : lit maintenant le JetKVM choisi et donne aux actions suivantes `online`, `temperature`, `uptime_seconds` et `app_version`. Un JetKVM injoignable n'est pas une erreur : `online` vaut alors faux, testez-le dans une condition.

**Widget de tableau de bord**

- **État du JetKVM** : la connexion, la température en direct, la mémoire et le stockage utilisés, la durée de fonctionnement, les versions du firmware, le lien Ethernet et — avec le mot de passe — l'état de JetKVM Cloud et de l'heure d'un JetKVM, avec un bouton **Actualiser**. Choisissez le JetKVM dans les réglages du widget (le premier par défaut).

## Dépannage

- **« Aucun JetKVM ne répond »** : vérifiez l'adresse, que `api-setup.sh` est installé (`http://<ip-du-jetkvm>:8800/device_info` doit répondre) et que Gladys peut joindre le réseau du JetKVM.
- **« Mot de passe refusé »** : ressaisissez le mot de passe de l'interface web du JetKVM, ou laissez le champ vide.
- **Un JetKVM a changé d'adresse** : mettez à jour la liste des adresses ; l'appareil garde son historique (il est identifié par son numéro de série, pas par son adresse).

## Aide

Une question ou un problème ? Posez-la sur le [forum de la communauté Gladys](https://community.gladysassistant.com) ou ouvrez une issue sur le [dépôt GitHub](https://github.com/prohand/gladys-jetkvm/issues).
