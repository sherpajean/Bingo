// Réglages de l'app.
// Collez ici le Client ID de votre app Spotify (developer.spotify.com/dashboard).
// Le Client ID n'est pas secret : il peut être dans le code. Ne mettez JAMAIS le Client Secret ici.
// Laissé vide, l'animateur pourra le coller dans l'écran Réglages (gardé dans son navigateur).
export const SPOTIFY_CLIENT_ID = 'dafac55fbe814808b5f0049e1ad5b228';

// Relais public et gratuit (MQTT par WebSocket sécurisé) qui relie l'animateur et les téléphones.
// Autre relais public possible : 'wss://broker.emqx.io:8084/mqtt'. Animateur et joueurs utilisent tous ce même fichier.
export const RELAY_URL = 'wss://broker.hivemq.com:8884/mqtt';
// Préfixe des salles sur le relais. Changez-le pour séparer vos salles d'autres copies de l'app.
export const ROOM_PREFIX = 'bingo-musical-qc/v2/';

// Mot de passe de l'espace animateur (animer.html). Ne mettez JAMAIS le mot de passe lui-même ici :
// ouvrez animer.html, choisissez un mot de passe, et collez la ligne générée à la place de celle-ci.
export const HOST_PASSWORD = null;

export const MAX_PLAYERS = 30;
export const MIN_PLAYERS = 5;
