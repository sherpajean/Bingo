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
2. Dans **Settings → Redirect URIs**, ajoutez **exactement** l'adresse de l'app, avec la barre oblique finale, par exemple `https://votre-nom.github.io/Bingo/`, puis **Save**. L'écran Animateur affiche l'adresse exacte à copier.
3. Copiez le **Client ID**. Collez-le dans `config.js` (`SPOTIFY_CLIENT_ID = '...'`) ou directement dans l'écran Animateur, section Spotify.
4. Une app Spotify « Personal » ne fonctionne que pour son propriétaire et 5 utilisateurs ajoutés dans **User Management**. Seul l'animateur se connecte à Spotify, alors c'est suffisant. Le propriétaire de l'app doit être **Premium**.

## Jouer une partie

1. **Animateur** : ouvrez l'adresse de l'app, puis **J'anime → Ouvrir une salle**, et **Connecter Spotify**.
2. Ouvrez Spotify sur l'appareil qui fera jouer la musique (ordinateur branché sur les haut-parleurs, téléphone, haut-parleur Connect). Choisissez-le dans **Appareil** (bouton **Actualiser**).
3. Ajoutez au moins 25 chansons, idéalement 45 ou plus pour des cartes plus variées :
   - **Importer une de mes playlists** : vos chansons arrivent avec leur piste exacte. C'est le plus simple et le plus fiable.
   - **Taper une liste** (`Titre - Artiste`) : l'app cherche chaque chanson sur Spotify. Vérifiez les versions trouvées.
4. Cliquez sur **Afficher en grand** : les joueurs scannent le code QR, ou vont sur l'adresse et tapent le code de la salle.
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
| `index.html`, `style.css` | Les écrans (accueil, joueur, animateur) |
| `config.js` | Client ID Spotify et réglages |
| `js/spotify.js` | Connexion PKCE et appels à la Web API (tier Personal) |
| `js/host.js` | Écran animateur : salle, tirage, vérification des bingos |
| `js/player.js` | Écran joueur : carte, cases, BINGO |
| `js/relay.js` | Liaison animateur ↔ téléphones par le relais MQTT |
| `js/common.js` | Règles du bingo et petits outils |
