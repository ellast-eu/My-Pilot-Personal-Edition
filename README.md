# My Pilot Personal Edition

Pilotage des activités personnelles, dérivé de PST·PILOT, avec le Cristallisoir intégré pour faire mûrir les idées jusqu'aux projets.

- **Pilotage** : la journée, le prochain jour, les activités, le journal, les contacts — le moteur de My Pilot Pro 1.16-public (ex-PST·PILOT), réglé pour la vie hors travail (catégories Projet, Maison, Formation, Démarche, Loisir ; modules professionnels désactivés).
- **Idées** : boîte à idées en bulles ou en tableau, regroupement automatique en méta-idées, cristallisation par Claude, puis conversion en activité du pilotage avec ses tâches.
- **Application de bureau** (.deb, .exe) : fonctionne seule, sans navigateur ni réseau, avec sa propre base ; elle se synchronise fiche par fiche avec le serveur.
- **Données** : une base SQLite, avec un historique des versions, des instantanés quotidiens et une réplication continue vers un stockage distant.
- **Claude** : via Claude Code connecté à votre compte claude.ai, donc décompté de l'abonnement Pro, sans compte API.

## Aide

L'application contient son aide : bouton **Aide** en haut à droite, ou touche **F1** (rubrique de l'onglet affiché). Le contenu est dans [web/pilot/aide.js](web/pilot/aide.js) : une rubrique = un objet ; à compléter à chaque nouvelle fonction.

## Démarrer

Prérequis : Docker avec Compose, ou Podman avec `podman compose` / `podman-compose`. Dans ce README, `docker compose …` s'écrit aussi `scripts/compose.sh …`, qui utilise le moteur présent sur la machine.

```sh
cp .env.example .env        # renseigner au minimum APP_PASSWORD
docker compose up -d --build
```

Ouvrir http://localhost:8080. Le premier lancement crée une base vide avec le profil personnel.

Pour reprendre des données PST·PILOT existantes : bouton **Options** du bandeau, « Importer un fichier (remplacer) » puis choisir le `pstp-data.json`. Les réglages et catégories du fichier sont conservés ; seuls les modules professionnels sont coupés au premier import (réactivables dans les paramètres).

Sans Docker, pour développer : `cd server && npm start` (Node 22.13 ou plus récent), puis http://localhost:8080.

## Application de bureau et synchronisation

L'application de bureau embarque le même serveur et sa propre base SQLite : elle fonctionne sans connexion. Le serveur Docker sert de point de synchronisation entre les appareils (2 ou 3 machines) et garde la sauvegarde distante.

**Installer**
- Linux (Debian, Ubuntu, Mint…) : `sudo apt install ./my-pilot-personal-edition_X.Y.Z_amd64.deb`
- Windows : lancer `my-pilot-personal-edition-X.Y.Z-setup.exe`. L'installateur n'est pas signé : Windows SmartScreen demande une confirmation (« Informations complémentaires », puis « Exécuter quand même »).

Les données restent dans le dossier de l'utilisateur (`~/.config/My Pilot Personal Edition/data` sous Linux, `%APPDATA%\My Pilot Personal Edition\data` sous Windows) ; menu **Fichier → Ouvrir le dossier des données**. Désinstaller l'application ne les supprime pas.

**Relier une application au serveur**
1. Sur le serveur : définir `SYNC_TOKEN` dans `.env` (par exemple `openssl rand -hex 32`), puis `docker compose up -d`. Le serveur doit être joignable en HTTPS depuis les appareils (proxy ou VPN, voir plus bas).
2. Dans l'application : **Options → Synchronisation → Configurer**, saisir l'adresse du serveur et le jeton, puis « Enregistrer et synchroniser ».

**Comment ça fusionne** : chaque activité, note, contact, point de vigilance, idée… est une fiche avec sa date de modification. Deux appareils qui modifient des fiches différentes, même hors ligne, retrouvent les deux changements. Si la même fiche a changé des deux côtés, la plus récente l'emporte et l'autre version va dans le **journal des conflits** (Options), d'où on peut la remettre en place. Les réglages globaux (paramètres, carte Pause, réglages des idées) sont chacun une fiche.

**Construire les paquets** (Node 22 ou plus récent) : `cd desktop && npm ci && npm run dist`. Le .deb et le .exe arrivent dans `dist/desktop/`. Depuis Linux, l'installateur Windows est construit sans wine.

## Réglages depuis l'application

Onglet **Options → Réglages du serveur** (ou **Réglages de l'application** dans l'application de bureau) : mot de passe et identifiant de l'interface web, jeton de synchronisation (avec un bouton pour en générer un), jeton Claude Code, et rythmes des sauvegardes. Les changements s'appliquent sans redémarrage.

- Une valeur saisie dans l'application est enregistrée dans la base de cette machine (jamais synchronisée) et l'emporte sur le fichier `.env` ; la case « Revenir à la valeur du fichier .env » annule la saisie.
- Les secrets ne sont jamais réaffichés. Un jeton de synchronisation généré s'affiche une seule fois : le copier aussitôt pour le saisir dans les applications.
- Au premier accès à un serveur sans mot de passe, l'application demande d'en choisir un avant d'aller plus loin (on peut remettre à plus tard seulement depuis `localhost`).
- Restent dans `.env`, car Docker les lit avant le démarrage : `PORT`, `BIND_ADDR`, `INSTALL_CLAUDE` et la réplication Litestream.

## Claude Code et l'abonnement claude.ai

Les cristallisations d'idées passent par Claude Code (`claude -p`, mode non interactif). Connecté à un compte claude.ai Pro ou Max, son usage est décompté des mêmes limites que claude.ai, sans facturation à part. La mise en place dépend de l'endroit où tourne My Pilot Personal Edition.

### Dans l'application de bureau

Rien à mettre dans un fichier : l'application utilise le Claude Code installé sur la même machine.

1. Installer Claude Code sur la machine (voir la documentation de Claude Code).
2. Dans un terminal, lancer `claude`, puis `/login` et se connecter avec le compte claude.ai. À faire une seule fois.
3. Dans l'application : **Options → Idées et Claude → Connexion à Claude**, mode « Automatique » ou « Claude Code sur le serveur », puis « Tester la connexion ».

### Sur le serveur Docker

Le conteneur n'a pas de navigateur pour se connecter : on lui donne un jeton longue durée, à placer dans le fichier **`.env` du serveur**.

1. **Sur un ordinateur où Claude Code est installé et connecté** (le vôtre, pas le serveur), lancer :
   ```sh
   claude setup-token
   ```
   La commande affiche un jeton (une longue chaîne). Le copier.
2. **Sur le serveur**, dans le dossier du projet (celui qui contient `docker-compose.yml`), ouvrir le fichier `.env`. Il a été créé à l'installation par `cp .env.example .env` ; s'il n'existe pas, le créer de la même façon.
3. Dans `.env`, la ligne existe déjà, vide, dans la section « Claude Code ». La compléter :
   ```sh
   CLAUDE_CODE_OAUTH_TOKEN=le_jeton_copié
   ```
4. Appliquer : `docker compose up -d` (le conteneur redémarre avec le jeton).

   Plus simple : coller le jeton dans **Options → Réglages du serveur → Modifier les réglages**, champ « Jeton Claude Code ». Pas de fichier à éditer ni de redémarrage.
5. Dans l'interface web du serveur : **Options → Idées et Claude → Connexion à Claude**, puis « Tester la connexion ».

Le jeton donne accès à votre abonnement : comme `SYNC_TOKEN` et `APP_PASSWORD`, il reste dans `.env`, qui n'est jamais versionné ni inclus dans les archives du projet.

Autre possibilité, sans jeton : se connecter directement dans le conteneur avec `docker compose exec -it app claude`, puis `/login`. La connexion est gardée dans le volume `claude-config`.

### Dans les deux cas

Le pont retire toujours `ANTHROPIC_API_KEY` de l'environnement de Claude Code, pour ne jamais basculer sur la facturation API par accident. Les demandes passent une par une, sans outils : Claude ne peut ni lire ni modifier de fichiers.

Si Claude Code n'est pas disponible, le mode copier-coller via une conversation claude.ai reste utilisable.

## Accès à distance

Le port est lié à `127.0.0.1` par défaut : rien n'est joignable de l'extérieur tant qu'on ne l'a pas décidé. Deux façons d'ouvrir l'accès :

- **VPN** (Tailscale, WireGuard) : seuls vos appareils y accèdent.
- **Caddy, en HTTPS public** : nécessaire pour qu'une autre personne rejoigne un espace partagé hébergé par votre serveur.

### Avec Caddy

1. Un nom de domaine qui pointe vers le serveur (enregistrement DNS A/AAAA, par exemple `pilot.ellast.eu`), et les ports 80 et 443 ouverts.
2. Dans `.env` : `PILOT_DOMAIN=pilot.ellast.eu`, `TRUST_PROXY=1`, un `APP_PASSWORD` solide et un `SYNC_TOKEN` (`openssl rand -hex 32`).
3. `docker compose --profile caddy up -d`. Caddy obtient et renouvelle seul le certificat ([deploy/Caddyfile](deploy/Caddyfile)).

L'authentification reste celle de l'application ; Caddy ne fait que le HTTPS et les en-têtes de sécurité. **N'ajoutez aucune authentification dans le proxy** (`basic_auth` de Caddy, `auth_basic` de Nginx, portail SSO…) : elle intercepterait le jeton de synchronisation, et l'application de bureau afficherait « une authentification « Basic » est configurée dans le proxy ».

Deux accès distincts :
- **navigateur** : page de connexion (`/connexion/`) avec l'identifiant et le mot de passe de l'interface. Elle ouvre une session de 30 jours (cookie `HttpOnly`, `SameSite=Strict`, `Secure` en HTTPS), qui se ferme partout si le mot de passe change. Aucune fenêtre d'identification du navigateur : cela fonctionne aussi avec un navigateur d'entreprise qui bloque l'authentification « Basic ». Bouton **Se déconnecter** dans Options → Réglages du serveur ;
- **applications de bureau** : le **jeton de synchronisation**, jamais le mot de passe. Il doit être défini sur le serveur (`SYNC_TOKEN` ou Options → Réglages) et saisi à l'identique dans chaque application (Options → Synchronisation). En cas de refus, l'application en donne le motif exact : pas de jeton sur le serveur, jeton différent, authentification d'un proxy, page web à la place de l'API, essais trop nombreux.

Protections de l'application :
- **mot de passe obligatoire** : avec `TRUST_PROXY=1`, le serveur refuse de démarrer sans `APP_PASSWORD`, sinon le premier visiteur pourrait le choisir ;
- **essais en série freinés** : après 5 échecs (mot de passe, jeton, invitation) depuis une même adresse, attente croissante de 1 à 60 s ; au 20ᵉ, adresse bloquée 15 min. Les échecs apparaissent dans `docker compose logs app` ;
- **seules routes sans mot de passe** : `/api/health` (répond `{"ok":true}`, rien d'autre), la page `/connexion/`, la page `/rejoindre/` qui explique les liens d'invitation, et les routes des espaces, protégées par les jetons de membre ;
- les scripts peuvent toujours s'authentifier en « Basic » (`curl -u identifiant:motdepasse`).

## Application Android

`android/` contient l'application Android complète, comme l'application de bureau : **l'interface est embarquée** (pilotage, aide, Cristallisoir), **les données sont sur le téléphone** (base SQLite), l'application **fonctionne sans réseau** et **se synchronise avec votre serveur** par le jeton, exactement comme un ordinateur.

Comment : l'application de bureau lance un serveur Node.js local ; Android ne sait pas exécuter Node.js. L'APK embarque donc le code du serveur lui-même — `server/src/db.js`, `sync.js`, `fusion.js`, `espaces.js`, `veilles.js`, `settings.js`, sans copie ni réécriture — exécuté dans la page par `android/web/serveur-local.js`. Seul ce qui dépend de la plateforme change : `plateforme.js` (base SQLite du téléphone, par un pont Java) et `chiffre.js` ont une variante Android. Synchronisation, espaces, veilles et Claude passent par le pont réseau Java ; les notifications, par un pont vers celles du système.

- **Premier lancement** : l'application s'ouvre vide, sans rien demander. Pour retrouver vos données : Options › Fichier › Synchronisation › Configurer, puis l'adresse du serveur (la racine, `https://…`) et le jeton (`SYNC_TOKEN`). Tout arrive à la première synchronisation.
- **Hors ligne** : on travaille normalement ; ce qui a été modifié part au retour du réseau (toutes les 30 s, après chaque modification, et au retour dans l'application). Fusion champ par champ et journal des conflits, comme sur l'ordinateur.
- **Espaces partagés** : comme sur l'ordinateur — créer, inviter, rejoindre, « mon autre appareil ». `espaces.js` du serveur s'exécute tel quel ; seul le chiffrement a sa variante Android (`android/web/chiffre.js`, bibliothèques noble, licence MIT), aux formats identiques : un espace chiffré par le téléphone s'ouvre sur l'ordinateur, et inversement.
- **Claude** : Claude Code ne fonctionne pas sur Android ; les demandes partent vers votre serveur, qui les exécute avec votre abonnement, avec le même jeton que la synchronisation. Il faut un serveur en **0.24 ou plus récent** (le jeton n'y ouvre que `/api/claude` et `/api/claude/status`, en plus de la synchronisation).
- **Veilles** : le téléphone peut en exécuter (« Cet appareil (modèle) » dans la fenêtre de la veille), quand l'application tourne ; `veilles.js` du serveur s'exécute tel quel, ses requêtes passent par le pont réseau Java, qui refuse le réseau local et n'accepte que `https://`. Les opérations par Claude passent par votre serveur. Les identifiants France Travail se saisissent dans Options › Réglages. Pour une veille qui doit tourner même téléphone éteint, choisir le serveur.
- **Notifications** : nouveautés des espaces partagés et fiches de veille, quand l'application est en arrière-plan ; les toucher ouvre l'onglet concerné. Android 13+ demande l'autorisation une fois, application ouverte, dès qu'il y a de quoi notifier. Elles viennent de l'application elle-même : tant qu'Android la garde en mémoire, pas après qu'il l'a fermée.
- **Pas sur Android** : instantanés de la base (export JSON et copie sur le serveur à la place).
- Exports : Android demande où enregistrer le fichier. Imports : sélecteur de fichiers du système. Bouton Retour : ferme d'abord la fenêtre ouverte. Liens extérieurs : dans le navigateur.
- Android 6 minimum. Installation hors Play Store : autoriser « Installer des applications inconnues » pour l'application qui ouvre l'APK.

Construction, sans Android Studio ni Gradle, avec les outils Android de Debian / Ubuntu :

```bash
sudo apt install aapt apksigner zipalign android-sdk-platform-23 dalvik-exchange openjdk-17-jdk-headless
ANDROID_KEYSTORE=~/cles/mypilot.p12 ANDROID_KEYSTORE_PASS=… android/build.sh
# → dist/my-pilot-personal-edition-v<VERSION>.apk
```

`server/test/android.test.js` fait tourner le code du serveur sur la plateforme Android (pont simulé) — synchronisation, hors ligne, fusion, chiffrement croisé avec Node.js, espace partagé entre un téléphone et un ordinateur : un changement du serveur qui casserait l'application Android se voit dans les tests. `android/web/vendor/regrouper-noble.sh` régénère les bibliothèques de chiffrement (versions figées).

**La clé de signature ne se perd pas** : une mise à jour doit être signée avec la même clé, sinon Android refuse de l'installer par-dessus. Elle reste hors du dépôt (`*.p12` est ignoré par git).

## Démarrage automatique (systemd)

Deux unités prêtes dans [deploy/systemd](deploy/systemd), à copier dans `/etc/systemd/system/`. Le dépôt est supposé dans `/opt/my-pilot-personal-edition` (sinon : `sudo systemctl edit <unité>`, puis `WorkingDirectory=…`).

**Avec Podman ou Docker** (installation habituelle) : l'unité lance la pile compose au démarrage de la machine. Le moteur est détecté par `scripts/compose.sh` (`podman compose`, `podman-compose`, puis `docker compose` ; `COMPOSE=…` pour l'imposer).

- **Podman « rootless »** (conteneurs lancés sous votre compte, sans `sudo`) : installer un **service utilisateur**. Les conteneurs et le volume de la base appartiennent à votre compte : un service système, lancé en root, démarrerait une autre pile, avec une base vide.

  ```bash
  mkdir -p ~/.config/systemd/user
  cp deploy/systemd/my-pilot-personal-edition.service ~/.config/systemd/user/
  systemctl --user daemon-reload
  systemctl --user enable --now my-pilot-personal-edition
  sudo loginctl enable-linger "$USER"     # démarrage au boot sans ouvrir de session
  ```

  Avec le Caddy fourni en rootless, autoriser les ports 80 et 443 : `net.ipv4.ip_unprivileged_port_start=80` dans `/etc/sysctl.d/`.
- **Podman en root ou Docker** : **service système**.

  ```bash
  sudo cp deploy/systemd/my-pilot-personal-edition.service /etc/systemd/system/
  sudo systemctl daemon-reload
  sudo systemctl enable --now my-pilot-personal-edition
  ```

Les profils (Caddy, réplication) se choisissent dans `.env` : `COMPOSE_PROFILES=caddy` ou `COMPOSE_PROFILES=caddy,replication`.

**Mise à jour** : `git pull`, puis `systemctl --user reload my-pilot-personal-edition` (ou `sudo systemctl reload …`). Le rechargement **reconstruit l'image** puis remplace le conteneur ; un simple redémarrage, lui, reprend l'image existante : sans reconstruction, c'est l'ancienne version qui tourne.

**Sans Docker** (Node.js 22 ou plus récent) : service durci, sous un utilisateur dédié `mypilot`, données dans `/var/lib/my-pilot-personal-edition`, configuration dans `/etc/my-pilot-personal-edition.env` (format systemd : pas de commentaire en fin de ligne).

```bash
sudo useradd --system --home /var/lib/my-pilot-personal-edition --shell /usr/sbin/nologin mypilot
sudo install -m 600 deploy/systemd/my-pilot-personal-edition.env.example /etc/my-pilot-personal-edition.env
sudo nano /etc/my-pilot-personal-edition.env
sudo cp deploy/systemd/my-pilot-personal-edition-node.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now my-pilot-personal-edition-node
journalctl -u my-pilot-personal-edition-node -f
```

Un plantage est relancé après 5 s ; une configuration incorrecte (`TRUST_PROXY=1` sans mot de passe) arrête le service avec le code 78 et son motif dans le journal, sans relance en boucle.

## Espaces partagés (0.8)

Partager avec une personne qui a sa propre installation, chiffré de bout en bout. Conception : [docs/PARTAGE.md](docs/PARTAGE.md).

- L'espace est hébergé par **votre serveur** (celui de votre synchronisation privée), qui doit être joignable en HTTPS (Caddy ci-dessus).
- Tout se gère dans l'**application de bureau**, Options, bloc **Partage** :
  - **votre nom affiché** ;
  - **créer un espace** ;
  - **inviter** : un lien à usage unique, valable 7 jours, à transmettre par le canal de votre choix ;
  - **rejoindre un espace** à partir d'un lien reçu ;
  - **membres** : liste avec empreintes, retrait d'un membre.
- Pour vos propres autres appareils : une invitation « mon autre appareil » (rôle propriétaire).
- Le serveur ne voit jamais le contenu : seulement des fiches chiffrées, leur nombre, leur taille et leurs dates.

Dans l'onglet **Idées** (0.8.0) :
- **partager** une idée depuis sa fenêtre, ou la **déposer directement** dans un espace depuis la boîte à idées ;
- **filtrer** : Toutes, Mes idées, ou un espace ;
- **Reçues** : ce que les autres membres ont fait. Une pastille sur l'onglet Idées compte les nouveautés, et une notification du système apparaît si l'application est en arrière-plan.

Dans l'onglet **Activités** (0.9.0) :
- **partager** une activité depuis sa fenêtre : ses notes et tâches suivent ;
- **attribuer** une tâche à un membre (champ « Pour ») ;
- **Reçues — activités partagées** en tête de l'onglet.

En 0.10.0 :
- **fusion champ par champ** : deux personnes, ou deux appareils, qui modifient deux champs différents d'une même fiche gardent chacune leur modification ;
- **nouvelle clé de chiffrement** quand un membre est retiré ;
- **invitation en lecture seule**.

Pour essayer sans toucher à vos données : `node scripts/banc-partage.mjs --pret` lance un serveur hôte et deux appareils (« Stella » et « Paul ») sur votre machine, à ouvrir dans le navigateur.

## Veilles

Onglet **Veilles** :
- chaque veille réunit des flux RSS ou Atom, des filtres (mots-clés, ancienneté) et un rythme (toutes les N heures, chaque jour, chaque semaine) ;
- elle produit une fiche quand elle trouve du nouveau ;
- « Tester » fait un essai à blanc ;
- chaque élément d'une fiche peut devenir une idée ou une activité.

Une veille est exécutée par l'instance choisie dans sa fenêtre :
- **le serveur**, qui tourne même quand vos appareils sont éteints ;
- **un appareil** (ordinateur ou téléphone), seulement quand l'application y est ouverte.

Les flux du réseau local sont refusés par défaut : `VEILLES_RESEAU_LOCAL=1` dans le `.env` (ou dans l'environnement de l'application) pour les autoriser.

Sources : flux RSS et Atom, CISA KEV (failles exploitées), NVD (CVE récentes, filtre de score CVSS), offres France Travail (identifiants gratuits sur francetravail.io, dans Options › Réglages). Claude peut noter, résumer, proposer une action et faire la synthèse de chaque fiche, dans un plafond d'appels quotidien, et poser des questions de révision chaque semaine. Historique et choix : [docs/INCUBATION.md](docs/INCUBATION.md).

## Sauvegardes

Trois niveaux, détaillés dans [docs/SAUVEGARDES.md](docs/SAUVEGARDES.md) :

| Niveau | Où | Rythme | Restauration |
|---|---|---|---|
| Historique des versions | dans la base | toutes les 5 min pendant la saisie, et à chaque « Enregistrer » | Options, « Historique des versions » |
| Instantanés | volume `pilot-data`, dossier `snapshots` | quotidien, et à la demande | `scripts/restore.sh snapshot FICHIER.db` |
| Réplication distante | S3 compatible ou SFTP, via Litestream | continu (quelques secondes) | `scripts/restore.sh replica [horodatage]` |

## Versions

Le projet suit le [versionnage sémantique](https://semver.org/lang/fr/) ; voir [CHANGELOG.md](CHANGELOG.md) et [docs/VERSIONS.md](docs/VERSIONS.md). Publier une version : `scripts/release.sh 0.2.0`, qui produit aussi l'archive `dist/my-pilot-personal-edition-v0.2.0.zip` (dossier `my-pilot-personal-edition-v0.2.0/` à l'extraction). Après `git push`, le workflow GitHub **Releases** crée la release correspondante, avec les notes du CHANGELOG et l'archive du code.

## Organisation du dépôt

```
server/        API et stockage (Node, node:sqlite, aucune dépendance)
desktop/       application de bureau (Electron) et construction des paquets
web/pilot/     PST·PILOT adapté : index.html généré + perso.js (couche personnelle)
web/cristallisoir/  le Cristallisoir (onglet Idées)
web/rejoindre/ page publique qui explique les liens d’invitation
vendor/        My Pilot Pro d'origine (ex-PST·PILOT), non modifié
scripts/       construction du pilotage, publication, restauration, banc d’essai du partage
deploy/        Caddy (HTTPS public) et modèles Litestream
docs/          architecture, sauvegardes, versions
```

`web/pilot/index.html` est généré : modifier `scripts/build_pilot.py` ou `web/pilot/perso.js`, puis `python3 scripts/build_pilot.py`.

## Licence

**GNU General Public License v3 ou ultérieure** (`GPL-3.0-or-later`), comme My Pilot Professional Edition dont la perso dérive : texte intégral dans [LICENSE](LICENSE).

Ce programme est un logiciel libre : vous pouvez l'utiliser, l'étudier, le redistribuer et le modifier. La contrepartie est le partage : **toute version modifiée que vous distribuez doit l'être sous la même licence, avec son code source** — pour les paquets `.deb` et `.exe` et pour l'APK Android, le code source correspondant est ce dépôt, à la version de la release.

Il est distribué dans l'espoir qu'il sera utile, mais **sans aucune garantie**, sans même la garantie implicite de qualité marchande ou d'adéquation à un usage particulier.

L'avis de licence figure en tête de chaque fichier source (`SPDX-License-Identifier: GPL-3.0-or-later`) et dans la fenêtre **À propos** de l'application.

© 2026 Stella Caltagirone
