# Bingo musical

Bingo musical multijoueur, de 5 à 30 joueurs. Chaque joueur reçoit sur son téléphone une carte de 5 × 5 chansons. L'animateur tire les chansons au hasard et les fait jouer sur Spotify. Les joueurs cochent les chansons qu'ils reconnaissent, et l'app vérifie chaque BINGO.

C'est une app web autonome : de simples fichiers, hébergés gratuitement par GitHub Pages, sans serveur.

- **Spotify** : connexion « Authorization Code + PKCE ». Aucun Client Secret n'est utilisé ni stocké.
- **Synchronisation** : l'écran de l'animateur sert de salle. Les téléphones s'y relient avec un code de 5 lettres, par un relais public et gratuit (MQTT par WebSocket sécurisé, `broker.hivemq.com`). Ça passe par les mêmes réseaux qu'un site web ordinaire.

## Mise en ligne (une seule fois)

### 1. GitHub Pages

1. Dans GitHub Desktop, faites **Commit to main**, puis **Publish repository** (ou **Push origin**). Pour GitHub Pages gratuit, le dépôt doit être **public** : décochez « Keep this code private ».
2. Sur github.com, ouvrez le dépôt, puis **Settings → Pages**.
3. Sous « Build and deployment », choisissez **Deploy from a branch**, la branche **main** et le dossier **/ (root)**, puis **Save**.
4. Après une ou deux minutes, l'adresse de l'app s'affiche, par exemple `https://votre-nom.github.io/Bingo/`.

### 2. App Spotify

1. Ouvrez <https://developer.spotify.com/dashboard> et choisissez votre app, ou créez-en une avec **Web API** coché.
2. Dans **Settings → Redirect URIs**, ajoutez **exactement** l'adresse du site (la page des joueurs, pas `animer.html`), avec la barre oblique finale, par exemple `https://votre-nom.github.io/Bingo/`, puis **Save**. L'écran Animateur affiche l'adresse exacte à copier.
3. Copiez le **Client ID**. Collez-le dans `config.js` (`SPOTIFY_CLIENT_ID = '...'`) ou directement dans l'écran Animateur, section Spotify.
4. Une app Spotify « Personal » ne fonctionne que pour son propriétaire et 5 utilisateurs ajoutés dans **User Management**. Seul l'animateur se connecte à Spotify, alors c'est suffisant. Le propriétaire de l'app doit être **Premium**.

## Les deux pages

- **Page des joueurs** : `https://votre-nom.github.io/Bingo/`. Les joueurs y tapent le code de la salle, ou attendent simplement : dès que l'animateur ouvre une salle, ils y sont conduits automatiquement. Si leur salle est fermée ou ne répond plus, ils reviennent sur cette page, qui attend la prochaine salle.
- **Espace animateur** : `https://votre-nom.github.io/Bingo/animer.html`, protégé par un mot de passe. Un petit lien « Espace animateur » est au bas de la page des joueurs.

### Régler le mot de passe animateur (une seule fois)

1. Ouvrez `animer.html`. Comme aucun mot de passe n'est réglé, la page vous propose d'en choisir un.
2. Elle génère une ligne qui commence par `export const HOST_PASSWORD = {`. Copiez-la.
3. Dans `config.js`, remplacez la ligne `export const HOST_PASSWORD = null;` par la ligne copiée.
4. Dans GitHub Desktop, faites **Commit to main**, puis **Push origin**.

La ligne contient une empreinte du mot de passe (PBKDF2), jamais le mot de passe lui-même. Pour le changer, remettez `null`, publiez, et recommencez.

**À savoir :** sur un site sans serveur, ce contrôle se fait dans le navigateur. Il garde les joueurs hors de l'écran animateur, mais quelqu'un qui sait programmer pourrait le contourner sur son propre appareil. Votre compte Spotify, lui, reste protégé par Spotify : seules les personnes de la liste « User Management » de votre app peuvent s'y connecter.

## Jouer une partie

1. **Animateur** : ouvrez `animer.html`, entrez le mot de passe, puis **Connecter Spotify**. La salle s'ouvre toute seule.
2. Ouvrez Spotify sur l'appareil qui fera jouer la musique (ordinateur branché sur les haut-parleurs, téléphone, haut-parleur Connect). Choisissez-le dans **Appareil** (bouton **Actualiser**).
3. Ajoutez au moins 25 chansons, idéalement 45 ou plus pour des cartes plus variées :
   - **Importer une de mes playlists** : vos chansons arrivent avec leur piste exacte. C'est le plus simple et le plus fiable.
   - **Taper une liste** (`Titre - Artiste`) : l'app cherche chaque chanson sur Spotify. Vérifiez les versions trouvées.
4. Cliquez sur **Afficher en grand** : les joueurs scannent le code QR, ou ouvrent la page des joueurs (ils y sont conduits automatiquement, ou tapent le code).
5. Choisissez la façon de gagner (une ligne, les 4 coins, carte pleine), puis **Démarrer la partie**.
6. **Tirer une chanson** : elle joue tout de suite sur Spotify. L'option **Début** permet de sauter les longues intros. Les joueurs ne voient jamais le titre tiré.
7. Quand un joueur appuie sur BINGO, l'app vérifie que toutes ses cases cochées ont vraiment joué. Le gagnant est annoncé à tous.
8. **Nouvelle partie** : chaque joueur reçoit une nouvelle carte.

### Bon à savoir

- Gardez l'onglet de l'animateur ouvert pendant la partie : c'est lui, la salle. S'il se ferme ou se recharge, la partie est gardée, et les téléphones se reconnectent tout seuls.
- Le bouton **Créer une playlist Spotify** crée une playlist privée avec toutes les chansons de la partie, pratique pour vérifier la liste avant la soirée.
- Le relais public est gratuit mais sans garantie. S'il ne répond plus, mettez une autre adresse dans `config.js` (par exemple `wss://broker.emqx.io:8084/mqtt`). Ce fichier sert à tout le monde, animateur et joueurs.
- Le relais utilise le port 8884. Quelques réseaux d'entreprise ou d'école le bloquent : passez alors en données cellulaires.
- Les messages de la salle passent par un relais public. Le code de salle les sépare des autres salles, mais ils ne sont pas chiffrés de bout en bout. Pas de souci pour un bingo, mais n'y mettez rien de confidentiel.
- Attribution Spotify : les règles de design de Spotify (<https://developer.spotify.com/documentation/design>) demandent d'afficher le logo Spotify près du contenu Spotify. Téléchargez le logo officiel sur cette page et ajoutez-le près de la mention « Musique fournie par Spotify » dans `index.html`.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | Page des joueurs (accueil, attente, carte) |
| `animer.html` | Espace animateur (mot de passe, salle, Spotify) |
| `style.css` | Apparence |
| `config.js` | Client ID Spotify et réglages |
| `js/spotify.js` | Connexion PKCE et appels à la Web API (tier Personal) |
| `js/host.js` | Écran animateur : salle, tirage, vérification des bingos |
| `js/player.js` | Écran joueur : carte, cases, BINGO |
| `js/relay.js` | Liaison animateur ↔ téléphones par le relais MQTT |
| `js/auth.js` | Mot de passe animateur |
| `js/lobby.js` | Attente d'une salle et saisie du code |
| `js/main-player.js`, `js/main-host.js` | Démarrage de chaque page |
| `js/common.js` | Règles du bingo et petits outils |
