// Spotify Web API (tier Personal) : connexion Authorization Code + PKCE, sans Client Secret.
// Seuls les points d'accès de la spec Personal sont utilisés :
//   /me, /me/playlists, /playlists/{id}/items, /search,
//   /me/player/devices, /me/player/play, /me/player/pause
import { SPOTIFY_CLIENT_ID } from '../config.js';
import { store } from './common.js';

const AUTH = 'https://accounts.spotify.com/authorize';
const TOKEN = 'https://accounts.spotify.com/api/token';
const API = 'https://api.spotify.com/v1';
// Seulement les permissions nécessaires : lire/contrôler la lecture, lire vos playlists, créer une playlist privée.
const SCOPES = 'user-read-playback-state user-modify-playback-state playlist-read-private playlist-modify-private';
const K = { tok: 'bm.sp.token', ver: 'bm.sp.verifier', state: 'bm.sp.state', cid: 'bm.sp.clientId', cache: 'bm.sp.search' };

export class SpotifyError extends Error {
  constructor(msg, extra = {}) { super(msg); Object.assign(this, extra); }
}

// Toujours l'adresse du dossier du site (ex. https://nom.github.io/Bingo/) : la page joueurs renvoie ensuite vers animer.html.
export const redirectUri = () => location.origin + location.pathname.replace(/[^/]*$/, '');
export const clientId = () => SPOTIFY_CLIENT_ID || store.get(K.cid, '') || '';
export const clientIdFromConfig = () => !!SPOTIFY_CLIENT_ID;
export const setClientId = v => store.set(K.cid, String(v).trim());

const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function login() {
  const cid = clientId();
  if (!/^[0-9a-f]{32}$/i.test(cid)) throw new SpotifyError('Collez d’abord un Client ID Spotify valide (32 caractères) dans Réglages.');
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(64)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  store.set(K.ver, verifier);
  store.set(K.state, state);
  const p = new URLSearchParams({
    client_id: cid, response_type: 'code', redirect_uri: redirectUri(),
    code_challenge_method: 'S256', code_challenge: challenge, scope: SCOPES, state
  });
  location.assign(AUTH + '?' + p);
}

// À appeler au chargement : termine la connexion si Spotify vient de nous renvoyer ici.
export async function handleCallback() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return false;
  history.replaceState(null, '', redirectUri() + 'animer.html');
  const expected = store.get(K.state);
  store.del(K.state);
  if (q.get('error')) {
    throw new SpotifyError(q.get('error') === 'access_denied'
      ? 'Vous avez refusé la connexion à Spotify.'
      : 'Spotify a refusé la connexion : ' + q.get('error'));
  }
  if (!expected || q.get('state') !== expected) throw new SpotifyError('Réponse de Spotify inattendue. Reconnectez-vous.');
  await tokenRequest({
    grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirectUri(),
    client_id: clientId(), code_verifier: store.get(K.ver, '')
  });
  store.del(K.ver);
  return true;
}

async function tokenRequest(params) {
  let r;
  try {
    r = await fetch(TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params)
    });
  } catch { throw new SpotifyError('Impossible de joindre Spotify. Vérifiez votre connexion Internet.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const d = j.error_description || j.error || r.status;
    if (String(d).includes('redirect_uri')) throw new SpotifyError('Redirect URI refusée. Ajoutez exactement ' + redirectUri() + ' dans les réglages de votre app Spotify.', { auth: true });
    throw new SpotifyError('Connexion Spotify refusée (' + d + ').', { auth: true });
  }
  const old = store.get(K.tok) || {};
  const tok = { access: j.access_token, refresh: j.refresh_token || old.refresh, exp: Date.now() + ((j.expires_in || 3600) - 60) * 1000 };
  store.set(K.tok, tok);
  return tok;
}

export const isLoggedIn = () => !!store.get(K.tok)?.refresh;
export function logout() { store.del(K.tok); }

let refreshing = null;
function refresh() {
  if (!refreshing) {
    refreshing = (async () => {
      const t = store.get(K.tok);
      if (!t?.refresh) throw new SpotifyError('Connectez-vous à Spotify.', { auth: true });
      try {
        return (await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: clientId() })).access;
      } catch (e) {
        if (e.auth) logout(); // le rafraîchissement a échoué : il faut se reconnecter
        throw new SpotifyError('Votre session Spotify a expiré. Reconnectez-vous.', { auth: true });
      }
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

async function accessToken() {
  const t = store.get(K.tok);
  if (!t) throw new SpotifyError('Connectez-vous à Spotify.', { auth: true });
  return Date.now() < t.exp ? t.access : refresh();
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function api(path, { method = 'GET', query, body } = {}, attempt = 0, refreshed = false) {
  const url = new URL(API + path);
  if (query) for (const [k, v] of Object.entries(query)) if (v != null && v !== '') url.searchParams.set(k, v);
  let r;
  try {
    r = await fetch(url, {
      method,
      headers: { Authorization: 'Bearer ' + await accessToken(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
  } catch (e) {
    if (e instanceof SpotifyError) throw e;
    throw new SpotifyError('Impossible de joindre Spotify. Vérifiez votre connexion Internet.');
  }
  if (r.status === 401 && !refreshed) { await refresh(); return api(path, { method, query, body }, attempt, true); }
  if (r.status === 401) { logout(); throw new SpotifyError('Votre session Spotify a expiré. Reconnectez-vous.', { auth: true }); }
  if (r.status === 429) {
    const j = await r.json().catch(() => ({}));
    const reason = j?.error?.reason || j?.reason;
    if (reason === 'QUOTA_EXCEEDED') throw new SpotifyError('Quota Spotify épuisé pour votre compte développeur. Attendez avant de réessayer.', { quota: true });
    if (attempt < 3) { await sleep(Math.min(30, Number(r.headers.get('Retry-After')) || 2) * 1000); return api(path, { method, query, body }, attempt + 1, refreshed); }
    throw new SpotifyError('Spotify limite les requêtes en ce moment. Attendez une minute.');
  }
  if ((r.status === 500 || r.status === 502 || r.status === 503) && attempt < 2) {
    await sleep(1500); return api(path, { method, query, body }, attempt + 1, refreshed);
  }
  const txt = await r.text();
  let j = null;
  try { j = txt ? JSON.parse(txt) : null; } catch { /* réponse vide ou non JSON */ }
  if (!r.ok) throw new SpotifyError(errorMessage(r.status, j, path), { status: r.status });
  return j;
}

function errorMessage(status, j, path) {
  const m = j?.error?.message ? ' (' + j.error.message + ')' : '';
  const reason = j?.error?.reason;
  const player = path.startsWith('/me/player');
  if (reason === 'NO_ACTIVE_DEVICE' || (player && status === 404))
    return 'Aucun appareil Spotify actif. Ouvrez Spotify sur l’ordinateur ou le haut-parleur qui joue la musique, puis choisissez-le dans « Appareil ».';
  if (reason === 'PREMIUM_REQUIRED') return 'Spotify Premium est requis pour lancer la musique.';
  switch (status) {
    case 400: return 'Spotify a refusé la demande' + m + '.';
    case 403: return player
      ? 'Lecture refusée (403) : le compte connecté doit être Premium, tout comme le propriétaire de l’app Spotify' + m + '.'
      : 'Accès refusé (403). Causes probables : votre compte n’est pas dans « User Management » de l’app Spotify, le propriétaire de l’app n’est pas Premium, ou une permission manque (déconnectez-vous puis reconnectez-vous)' + m + '.';
    case 404: return 'Introuvable (404). Les playlists éditoriales créées par Spotify ne peuvent pas être lues par l’API : copiez-la d’abord dans une playlist à vous' + m + '.';
    case 500: case 502: case 503: return 'Spotify a un problème temporaire (' + status + '). Réessayez dans un instant.';
    default: return 'Erreur Spotify ' + status + m + '.';
  }
}

// ---------- Fonctions de haut niveau ----------

export const toSong = t => ({
  id: t.uri, uri: t.uri, t: t.name,
  a: (t.artists || []).map(a => a.name).join(', '),
  url: t.external_urls?.spotify || ''
});

export const me = () => api('/me');

export async function myPlaylists() {
  const out = [];
  for (let offset = 0; offset < 200; offset += 50) {
    const p = await api('/me/playlists', { query: { limit: 50, offset } });
    for (const x of p?.items || []) if (x) out.push({ id: x.id, name: x.name, total: x.items?.total ?? x.tracks?.total ?? null });
    if (!p?.next) break;
  }
  return out;
}

export function parsePlaylistId(s) {
  s = String(s || '').trim();
  const m = s.match(/playlist[/:]([A-Za-z0-9]{16,})/);
  if (m) return m[1];
  return /^[A-Za-z0-9]{22}$/.test(s) ? s : null;
}

export async function playlistSongs(id) {
  const out = [], seen = new Set();
  for (let offset = 0; offset < 1000; offset += 50) {
    const p = await api('/playlists/' + encodeURIComponent(id) + '/items', { query: { limit: 50, offset, additional_types: 'track' } });
    for (const it of p?.items || []) {
      const t = it?.item || it?.track; // « item » est le champ actuel, « track » l'ancien
      if (t && (t.type === 'track' || !t.type) && !t.is_local && !it.is_local && t.uri && !seen.has(t.uri)) {
        seen.add(t.uri); out.push(toSong(t));
      }
    }
    if (!p?.next) break;
  }
  return out;
}

// Recherche d'une piste, avec cache pour ménager le quota.
export async function findTrack(title, artist) {
  const key = (title + '|' + (artist || '')).toLowerCase();
  const cache = store.get(K.cache, {});
  if (cache[key]) return cache[key];
  const clean = s => s.replace(/["]/g, '');
  const q = (artist ? `track:${clean(title)} artist:${clean(artist)}` : clean(title)).slice(0, 250);
  let r = await api('/search', { query: { q, type: 'track', limit: 5 } });
  let items = r?.tracks?.items || [];
  if (!items.length && artist) {
    r = await api('/search', { query: { q: (title + ' ' + artist).slice(0, 250), type: 'track', limit: 5 } });
    items = r?.tracks?.items || [];
  }
  const song = items[0] ? toSong(items[0]) : null;
  if (song) { cache[key] = song; const keys = Object.keys(cache); if (keys.length > 800) delete cache[keys[0]]; store.set(K.cache, cache); }
  return song;
}

export async function devices() { return (await api('/me/player/devices'))?.devices || []; }

export const play = (uri, deviceId, positionMs = 0) =>
  api('/me/player/play', { method: 'PUT', query: { device_id: deviceId || null }, body: { uris: [uri], position_ms: positionMs } });

export const pause = deviceId => api('/me/player/pause', { method: 'PUT', query: { device_id: deviceId || null } });

export async function createPlaylist(name, uris) {
  const p = await api('/me/playlists', { method: 'POST', body: { name, public: false, description: 'Chansons de la partie, créée par Bingo musical' } });
  for (let i = 0; i < uris.length; i += 100) {
    await api('/playlists/' + p.id + '/items', { method: 'POST', body: { uris: uris.slice(i, i + 100) } });
  }
  return p;
}
