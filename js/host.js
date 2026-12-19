// Écran de l'animateur : il tient la partie et sert de « serveur » aux joueurs via un relais public (MQTT).
import { $, esc, MODES, missing, wins, shuffle, roomCode, store, toast, plural } from './common.js';
import { MAX_PLAYERS, MIN_PLAYERS } from '../config.js';
import { openRelay, roomTopic, LOBBY } from './relay.js';
import * as sp from './spotify.js';

const KEY = 'bm.host';
const blank = () => ({
  code: roomCode(), status: 'setup', round: 1, mode: 'line', startSec: 0, autoPlay: true, deviceId: '',
  songs: [], drawn: [], current: null, winners: [], players: {}
});

let S = store.get(KEY) || blank();
let SM = new Map();
let relay = null, relayOk = false, relayDetail = 'start';
const seen = {}; // id du joueur -> dernière nouvelle (ms)
const ONLINE_MS = 30000;
const onlineIds = () => playerIds().filter(id => Date.now() - (seen[id] || 0) < ONLINE_MS);
const sendTo = (pid, obj) => relay?.send(roomTopic(S.code) + '/p/' + pid, obj);
let spUser = null, spDevices = [], busy = false, playlistLink = null, notMatched = [];

const save = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => store.set(KEY, S), 150); }; })();
const songsChanged = () => { SM = new Map(S.songs.map(s => [s.id, s])); };
const drawnSet = () => new Set(S.drawn);
const searchUrl = s => 'https://open.spotify.com/search/' + encodeURIComponent((s.t + ' ' + (s.a || '')).trim());
const openUrl = s => s.url || searchUrl(s);
const siteDir = () => location.origin + location.pathname.replace(/[^/]*$/, '');
const joinUrl = () => siteDir() + '?salle=' + S.code;
const hashStr = s => { let h = 7; for (const c of s) h = (h * 31 + c.codePointAt(0)) | 0; return 'x' + (h >>> 0).toString(36); };

/* ================= Joueurs et cartes ================= */
const playerIds = () => Object.keys(S.players);
const roundPlayers = () => playerIds().map(id => [id, S.players[id]]).filter(([, p]) => p.cells && p.round === S.round);

function ensureCard(pid) {
  const p = S.players[pid];
  if (!p || S.songs.length < 25 || S.status === 'ended' || p.round === S.round) return;
  p.cells = shuffle(S.songs.map(s => s.id)).slice(0, 25);
  p.round = S.round; p.marked = []; p.claim = false;
}
const dealAll = () => playerIds().forEach(ensureCard);

function stateFor(pid) {
  const p = S.players[pid];
  const out = {
    t: 'state', status: S.status, mode: S.mode, round: S.round, ready: S.songs.length >= 25,
    drawnCount: S.drawn.length, winners: S.winners.map(w => w.name),
    youWon: S.winners.some(w => w.pid === pid), name: p?.name || ''
  };
  if (p?.cells && p.round === S.round) {
    out.card = p.cells.map(id => { const s = SM.get(id); return [s?.t || '?', s?.a || '']; });
    out.marked = p.marked || [];
    if (S.status === 'ended') { const d = drawnSet(); out.played = p.cells.map(id => d.has(id) ? 1 : 0); }
  }
  return out;
}

const broadcast = (() => {
  let t;
  return () => {
    clearTimeout(t);
    t = setTimeout(() => {
      for (const pid of playerIds()) sendTo(pid, stateFor(pid));
    }, 60);
  };
})();

function onUp(d) {
  const pid = String(d.pid || '').slice(0, 40);
  if (!pid || !/^[a-z0-9]+$/.test(pid)) return;
  const known = !!S.players[pid];
  if (known || d.t === 'join') { const wasOff = Date.now() - (seen[pid] || 0) >= ONLINE_MS; seen[pid] = Date.now(); if (wasOff && known) renderPlayers(); }
  if (d.t === 'join') {
    const name = String(d.name || '').replace(/\s+/g, ' ').trim().slice(0, 30) || 'Joueur';
    if (!known) {
      if (playerIds().length >= MAX_PLAYERS) { sendTo(pid, { t: 'full' }); return; }
      S.players[pid] = { name, cells: null, marked: [], claim: false, round: 0 };
      toast(name + ' a rejoint la partie');
    } else S.players[pid].name = name;
    ensureCard(pid);
    save(); render();
    sendTo(pid, stateFor(pid));
    return;
  }
  const p = S.players[pid];
  if (!p) { if (d.t === 'ping') sendTo(pid, { t: 'unknown' }); return; }
  if (d.t === 'ping') { sendTo(pid, stateFor(pid)); return; }
  if ((d.t === 'mark' || d.t === 'bingo') && Array.isArray(d.marked) && p.round === S.round && S.status === 'playing') {
    p.marked = [...new Set(d.marked.filter(i => Number.isInteger(i) && i >= 0 && i < 25))].slice(0, 25);
    save(); renderPlayers();
  }
  if (d.t === 'bingo') {
    if (S.status !== 'playing' || !p.cells || p.round !== S.round) return;
    if (S.winners.some(w => w.pid === pid)) return;
    if (wins(p.marked, drawnSet(), p.cells, S.mode)) {
      S.winners.push({ pid, name: p.name, n: S.drawn.length });
      toast('BINGO! ' + p.name + ' gagne', 6000);
      save(); render(); broadcast();
    } else {
      p.claim = true; save(); renderPlayers();
      sendTo(pid, { t: 'nope' });
    }
  }
}

/* ================= Relais ================= */
function openRoom() {
  relayOk = false; relayDetail = 'start'; renderPeer();
  const code = S.code;
  relay = openRelay({
    topics: [roomTopic(code) + '/up'],
    // Si cet écran disparaît sans prévenir, l'accueil des joueurs apprend que la salle ne répond plus.
    will: { topic: LOBBY, obj: { open: false, code } },
    onStatus: (ok, detail) => {
      relayOk = ok; relayDetail = detail; renderPeer();
      if (ok) { relay.send(LOBBY, { open: true, code, at: Date.now() }, true); broadcast(); }
    },
    onMessage: onUp
  });
}

/* ================= Spotify ================= */
async function spRefresh() {
  if (!sp.isLoggedIn()) { spUser = null; spDevices = []; renderSpotify(); return; }
  try {
    spUser = await sp.me();
    await loadDevices(true);
  } catch (e) { spFail(e); }
  renderSpotify();
}
async function loadDevices(silent) {
  try {
    spDevices = await sp.devices();
    if (!silent && !spDevices.length) toast('Aucun appareil trouvé. Ouvrez Spotify sur l’ordinateur ou le haut-parleur, puis Actualiser.');
  } catch (e) { if (!silent) spFail(e); }
  renderDevices();
}
function spFail(e) {
  toast(e?.message || 'Erreur Spotify', 7000);
  if (e?.auth) { spUser = null; renderSpotify(); }
}

async function playSong(s) {
  if (!s) return;
  if (!s.uri || !sp.isLoggedIn()) {
    toast(s.uri ? 'Connectez Spotify pour jouer d’ici, ou utilisez « Ouvrir dans Spotify ».' : 'Cette chanson n’a pas de piste Spotify : utilisez « Ouvrir dans Spotify ».');
    return;
  }
  try { await sp.play(s.uri, S.deviceId, (S.startSec || 0) * 1000); }
  catch (e) {
    if (e.status === 404 && S.deviceId) { S.deviceId = ''; save(); renderDevices(); }
    spFail(e);
  }
}

/* ================= Actions de jeu ================= */
function pool() {
  const d = drawnSet(), rp = roundPlayers();
  let ids;
  if (rp.length) { const u = new Set(); rp.forEach(([, p]) => p.cells.forEach(id => u.add(id))); ids = [...u]; }
  else ids = S.songs.map(s => s.id);
  return ids.filter(id => SM.has(id) && !d.has(id));
}

function draw() {
  const p = pool();
  if (S.status !== 'playing' || !p.length) return;
  const id = p[Math.floor(Math.random() * p.length)];
  S.drawn.push(id); S.current = id;
  save(); render(); broadcast();
  if (S.autoPlay) playSong(SM.get(id));
}

function setSongs(list) {
  S.songs = list;
  songsChanged();
  if (S.status !== 'playing') {
    if (roundPlayers().length) S.round++;
    if (S.status === 'ended') { S.status = 'setup'; S.drawn = []; S.current = null; S.winners = []; }
    dealAll();
  }
  save(); render(); broadcast();
}
function addSongs(list) {
  const seen = new Set(S.songs.map(s => s.id)), add = [];
  for (const s of list) if (!seen.has(s.id)) { seen.add(s.id); add.push(s); }
  setSongs(S.songs.concat(add));
  return add.length;
}

function parseLines(txt) {
  const out = [];
  for (let line of String(txt).split('\n')) {
    line = line.trim(); if (!line) continue;
    const parts = line.split(/\s+[-–—]\s+/);
    const t = parts[0].trim().slice(0, 90), a = parts.slice(1).join(' - ').trim().slice(0, 80);
    if (t) out.push({ t, a });
  }
  return out;
}

const SAMPLE = `Dancing Queen - ABBA
Billie Jean - Michael Jackson
Bohemian Rhapsody - Queen
Hotel California - Eagles
Sweet Caroline - Neil Diamond
Africa - Toto
Take On Me - a-ha
I Will Survive - Gloria Gaynor
Livin' on a Prayer - Bon Jovi
Uptown Funk - Mark Ronson
Rolling in the Deep - Adele
Hey Ya! - OutKast
Wonderwall - Oasis
September - Earth, Wind & Fire
Mr. Brightside - The Killers
Happy - Pharrell Williams
Girls Just Want to Have Fun - Cyndi Lauper
Stayin' Alive - Bee Gees
Thriller - Michael Jackson
Blinding Lights - The Weeknd
My Heart Will Go On - Céline Dion
Pour que tu m'aimes encore - Céline Dion
Total Eclipse of the Heart - Bonnie Tyler
Summer of '69 - Bryan Adams
Ironic - Alanis Morissette
Alors on danse - Stromae
Papaoutai - Stromae
Dernière danse - Indila
Désenchantée - Mylène Farmer
Ça plane pour moi - Plastic Bertrand
Les Champs-Élysées - Joe Dassin
L'Aventurier - Indochine
Je l'aime à mourir - Francis Cabrel
La Bohème - Charles Aznavour
Dégénérations - Mes Aïeux
Les étoiles filantes - Les Cowboys Fringants
Tassez-vous de d'là - Les Colocs
Le Blues du businessman - Claude Dubois
Lindberg - Robert Charlebois
La complainte du phoque en Alaska - Beau Dommage
Le Petit Roi - Jean-Pierre Ferland
Les Yeux du cœur - Gerry Boulet
Câline de blues - Offenbach
Mon pays - Gilles Vigneault`;

/* ================= Affichage ================= */
function renderPeer() {
  $('hCode').textContent = S.code;
  const n = onlineIds().length;
  $('hPeer').textContent = relayOk ? 'Salle ouverte · ' + plural(n, 'joueur') + ' en ligne'
    : relayDetail === 'load' ? 'Le relais n’a pas pu se charger. Vérifiez la connexion Internet et rechargez la page.'
    : relayDetail === 'start' ? 'Ouverture de la salle…' : 'Relais injoignable, nouvel essai…';
}

function renderSpotify() {
  const needCid = !sp.clientIdFromConfig();
  $('spCid').hidden = !needCid || (sp.isLoggedIn() && !!spUser);
  $('redirUri').textContent = sp.redirectUri();
  if (needCid && !$('cidInput').value) $('cidInput').value = sp.clientId();
  const ok = sp.isLoggedIn();
  $('spStatus').textContent = ok ? (spUser ? 'Connecté : ' + (spUser.display_name || spUser.id) : 'Connecté') : 'Non connecté';
  $('spLogin').textContent = ok ? 'Déconnecter' : 'Connecter Spotify';
  $('spLogin').className = ok ? 'ghost sm' : 'pri';
  $('plLoad').disabled = $('plImport').disabled = $('txtFind').disabled = !ok || busy || S.status === 'playing';
  $('mkPlaylist').disabled = !ok || busy || !S.songs.some(s => s.uri);
  renderDevices();
}

function renderDevices() {
  const sel = $('devSel');
  const opts = ['<option value="">Appareil actif de Spotify</option>']
    .concat(spDevices.filter(d => d.id).map(d => '<option value="' + esc(d.id) + '">' + esc(d.name) + ' (' + esc(d.type) + ')' + (d.is_active ? ' · actif' : '') + '</option>'));
  sel.innerHTML = opts.join('');
  sel.value = spDevices.some(d => d.id === S.deviceId) ? S.deviceId : '';
  sel.disabled = $('devRefresh').disabled = !sp.isLoggedIn();
}

function renderPlayers() {
  const d = drawnSet(), ids = playerIds(), online = new Set(onlineIds());
  $('hPCount').textContent = 'Joueurs (' + ids.length + '/' + MAX_PLAYERS + ')';
  $('hPWarn').innerHTML = ids.length < MIN_PLAYERS
    ? '<span class="warn">Il faut au moins ' + MIN_PLAYERS + ' joueurs.</span> Affichez le code en grand pour qu’ils rejoignent.'
    : ids.length >= MAX_PLAYERS ? '<span class="warn">Partie complète.</span>' : '';
  $('hPlayers').innerHTML = ids.length ? ids
    .sort((a, b) => S.players[a].name.localeCompare(S.players[b].name))
    .map(pid => {
      const p = S.players[pid], has = p.cells && p.round === S.round;
      const won = S.winners.some(w => w.pid === pid);
      const v = has ? new Set((p.marked || []).filter(i => d.has(p.cells[i]))).size : 0;
      const tag = won ? '<span class="tag w">Gagnant</span>'
        : !online.has(pid) ? '<span class="tag off">Hors ligne</span>'
        : !has ? '<span class="tag">Sans carte</span>'
        : p.claim ? '<span class="tag">Faux bingo</span>'
        : S.status === 'playing' ? '<span class="tag">Il manque ' + missing(p.marked, d, p.cells, S.mode) + '</span>' : '<span class="tag">Prêt</span>';
      return '<tr><td><b>' + esc(p.name) + '</b></td><td>' + (has ? (p.marked || []).length : '–') + '</td><td>' + (has ? v : '–') + '</td><td>' + tag + '</td><td><button class="ghost sm kill" data-p="' + esc(pid) + '">Retirer</button></td></tr>';
    }).join('') : '<tr><td colspan="5" class="small">Personne encore.</td></tr>';
}

function render() {
  const st = S.status, d = drawnSet(), p = pool(), cur = SM.get(S.current), n = S.songs.length;
  $('topInfo').textContent = (st === 'playing' ? 'Partie en cours' : st === 'ended' ? 'Partie terminée' : 'Inscriptions ouvertes') + ' · ' + MODES[S.mode];
  renderPeer();

  $('nowLbl').textContent = cur ? 'Chanson n° ' + S.drawn.length + ' · ' + plural(p.length, 'restante') : st === 'playing' ? 'Aucune chanson tirée · ' + p.length + ' sur les cartes' : 'Aucune chanson tirée';
  $('nowT').textContent = cur ? cur.t : st === 'playing' ? 'À vous de jouer' : 'Prêt à jouer';
  $('nowA').textContent = cur ? (cur.a || '') : st === 'playing' ? 'Cliquez sur « Tirer une chanson ».' : 'Démarrez la partie, puis tirez la première chanson.';
  $('nowOpen').hidden = !cur;
  if (cur) $('nowOpen').href = openUrl(cur);
  $('drawBtn').disabled = st !== 'playing' || !p.length;
  $('replayBtn').disabled = !cur;
  $('pauseBtn').disabled = !sp.isLoggedIn();
  $('undoBtn').disabled = st !== 'playing' || !S.drawn.length;
  $('startSel').value = String(S.startSec || 0);
  $('autoPlay').checked = !!S.autoPlay;

  const sb = $('startBtn');
  sb.textContent = st === 'playing' ? 'Terminer la partie' : st === 'ended' ? 'Nouvelle partie' : 'Démarrer la partie';
  sb.disabled = n < 25;
  $('flowHelp').textContent = n < 25 ? 'Ajoutez au moins 25 chansons (section Chansons).'
    : st === 'setup' ? 'Les joueurs prennent leur carte maintenant. Démarrez quand tout le monde est prêt.'
    : st === 'playing' ? 'Tirez une chanson : elle joue sur Spotify, les joueurs cochent. Chaque bingo est vérifié automatiquement.'
    : 'Nouvelle partie : chaque joueur reçoit une nouvelle carte.';
  $('hWinners').innerHTML = S.winners.length ? '<p><b>Gagnant' + (S.winners.length > 1 ? 's' : '') + ' :</b> ' + S.winners.map(w => esc(w.name) + ' <span class="small">(après ' + w.n + ' chansons)</span>').join(', ') + '</p>' : '';
  $('hHist').innerHTML = S.drawn.length ? S.drawn.map((id, i) => [id, i]).reverse().map(([id, i]) => {
    const s = SM.get(id);
    return '<li><span class="num">' + (i + 1) + '</span><span class="ti">' + esc(s?.t || '?') + '<small>' + esc(s?.a || '') + '</small></span><button class="ghost sm" data-play="' + esc(id) + '">▶</button></li>';
  }).join('') : '<li class="small">Rien encore.</li>';

  document.querySelectorAll('#segMode button').forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.v === S.mode)); b.disabled = st === 'playing'; });
  const withUri = S.songs.filter(s => s.uri).length;
  $('songCount').innerHTML = '<b>' + n + '</b> chanson' + (n > 1 ? 's' : '') + (n ? ' (' + withUri + ' avec piste Spotify)' : '')
    + (n < 25 ? ' — <span class="warn">il en faut au moins 25.</span>' : n < 45 ? ' — avec 45 ou plus, les cartes se ressemblent moins.' : '')
    + (st === 'playing' ? ' Liste verrouillée pendant la partie.' : '')
    + (playlistLink && /^https:\/\//.test(playlistLink) ? ' <a href="' + esc(playlistLink) + '" target="_blank" rel="noopener">Ouvrir la playlist créée</a>' : '');
  const onCards = new Set(); roundPlayers().forEach(([, pl]) => pl.cells.forEach(id => onCards.add(id)));
  $('hSongs').innerHTML = S.songs.map(s => '<li class="' + (d.has(s.id) ? 'done ' : '') + (s.uri ? '' : 'nomatch') + '"><span class="ti">' + esc(s.t)
    + '<small>' + esc(s.a || '') + (s.uri ? '' : ' · pas trouvée sur Spotify') + (onCards.size && !onCards.has(s.id) ? ' · sur aucune carte' : '') + '</small></span>'
    + '<button class="ghost sm" data-play="' + esc(s.id) + '" aria-label="Jouer ' + esc(s.t) + '">▶</button>'
    + (st === 'playing' ? '' : '<button class="ghost sm" data-del="' + esc(s.id) + '" aria-label="Retirer ' + esc(s.t) + '">✕</button>') + '</li>').join('');
  $('clrSongs').disabled = st === 'playing' || !n;
  renderPlayers();
  renderSpotify();
}

/* ================= Événements ================= */
function bind() {
  $('drawBtn').onclick = draw;
  $('replayBtn').onclick = () => playSong(SM.get(S.current));
  $('pauseBtn').onclick = async () => { try { await sp.pause(S.deviceId); } catch (e) { spFail(e); } };
  $('undoBtn').onclick = () => { S.drawn.pop(); S.current = S.drawn[S.drawn.length - 1] || null; save(); render(); broadcast(); };
  $('startBtn').onclick = () => {
    if (S.status === 'playing') { S.status = 'ended'; }
    else if (S.status === 'ended') { S.status = 'setup'; S.round++; S.drawn = []; S.current = null; S.winners = []; dealAll(); }
    else {
      if (playerIds().length < MIN_PLAYERS && $('startBtn').dataset.ok !== '1') {
        $('startBtn').dataset.ok = '1'; $('startBtn').textContent = 'Démarrer quand même';
        toast('Moins de ' + MIN_PLAYERS + ' joueurs. Cliquez encore pour démarrer quand même.');
        setTimeout(() => { delete $('startBtn').dataset.ok; render(); }, 4000);
        return;
      }
      delete $('startBtn').dataset.ok;
      dealAll(); S.status = 'playing'; S.drawn = []; S.current = null; S.winners = [];
      Object.values(S.players).forEach(p => { if (p.round === S.round) { p.marked = []; p.claim = false; } });
    }
    save(); render(); broadcast();
  };
  $('devSel').onchange = e => { S.deviceId = e.target.value; save(); };
  $('devRefresh').onclick = () => loadDevices(false);
  $('startSel').onchange = e => { S.startSec = Number(e.target.value) || 0; save(); };
  $('autoPlay').onchange = e => { S.autoPlay = e.target.checked; save(); };
  $('segMode').onclick = e => { const b = e.target.closest('button'); if (!b || S.status === 'playing') return; S.mode = b.dataset.v; save(); render(); broadcast(); };

  document.addEventListener('click', e => {
    const pl = e.target.closest('[data-play]'); if (pl) { playSong(SM.get(pl.dataset.play)); return; }
    const del = e.target.closest('[data-del]'); if (del && S.status !== 'playing') { setSongs(S.songs.filter(s => s.id !== del.dataset.del)); return; }
    const k = e.target.closest('.kill');
    if (k) {
      if (k.dataset.ok !== '1') { k.dataset.ok = '1'; k.textContent = 'Confirmer'; setTimeout(() => { if (k.isConnected) { delete k.dataset.ok; k.textContent = 'Retirer'; } }, 3000); return; }
      const pid = k.dataset.p;
      sendTo(pid, { t: 'removed' }); delete seen[pid];
      delete S.players[pid]; S.winners = S.winners.filter(w => w.pid !== pid);
      save(); render(); broadcast();
    }
  });

  $('cidSave').onclick = () => { const v = $('cidInput').value.trim(); if (!/^[0-9a-f]{32}$/i.test(v)) { toast('Un Client ID a 32 caractères (chiffres et lettres a à f).'); return; } sp.setClientId(v); toast('Client ID enregistré.'); };
  $('spLogin').onclick = async () => {
    if (sp.isLoggedIn()) { sp.logout(); spUser = null; spDevices = []; render(); return; }
    const v = $('cidInput').value.trim(); if (v && !sp.clientIdFromConfig()) sp.setClientId(v);
    try { await sp.login(); } catch (e) { toast(e.message, 7000); }
  };
  $('plLoad').onclick = async () => {
    busy = true; renderSpotify();
    try {
      const pls = await sp.myPlaylists();
      $('plSel').innerHTML = '<option value="">Choisir une playlist…</option>' + pls.map(p => '<option value="' + esc(p.id) + '">' + esc(p.name) + (p.total != null ? ' (' + p.total + ')' : '') + '</option>').join('');
      toast(plural(pls.length, 'playlist') + ' trouvée' + (pls.length > 1 ? 's' : '') + '.');
    } catch (e) { spFail(e); }
    busy = false; renderSpotify();
  };
  $('plImport').onclick = async () => {
    const id = $('plSel').value || sp.parsePlaylistId($('plUrl').value);
    if (!id) { toast('Choisissez une playlist ou collez son lien (open.spotify.com/playlist/…).'); return; }
    busy = true; $('plImport').textContent = 'Import…'; renderSpotify();
    try {
      const songs = await sp.playlistSongs(id);
      const added = addSongs(songs);
      toast(plural(added, 'chanson') + ' ajoutée' + (added > 1 ? 's' : '') + (songs.length - added ? ' (' + (songs.length - added) + ' déjà dans la liste)' : '') + '.');
      $('plUrl').value = '';
    } catch (e) { spFail(e); }
    busy = false; $('plImport').textContent = 'Importer'; render();
  };
  $('txtSample').onclick = () => { $('txtSongs').value = SAMPLE; };
  $('txtFind').onclick = async () => {
    const lines = parseLines($('txtSongs').value);
    if (!lines.length) { toast('Écrivez une chanson par ligne : Titre - Artiste.'); return; }
    busy = true; renderSpotify();
    const found = []; notMatched = [];
    for (let i = 0; i < lines.length; i++) {
      $('txtFind').textContent = 'Recherche ' + (i + 1) + '/' + lines.length + '…';
      const { t, a } = lines[i];
      try {
        const s = await sp.findTrack(t, a);
        if (s) found.push(s); else { notMatched.push(t); found.push({ id: hashStr((t + '|' + a).toLowerCase()), t, a, uri: '', url: '' }); }
      } catch (e) { spFail(e); if (e.auth || e.quota) break; }
    }
    const added = addSongs(found);
    $('txtFind').textContent = 'Trouver sur Spotify et ajouter';
    busy = false; render();
    toast(plural(added, 'chanson') + ' ajoutée' + (added > 1 ? 's' : '') + (notMatched.length ? '. Pas trouvées : ' + notMatched.join(', ') : '. Vérifiez les versions dans la liste.'), 8000);
    if (added) $('txtSongs').value = '';
  };
  $('mkPlaylist').onclick = async () => {
    const uris = S.songs.filter(s => s.uri).map(s => s.uri);
    if (!uris.length) return;
    busy = true; $('mkPlaylist').textContent = 'Création…'; renderSpotify();
    try {
      const p = await sp.createPlaylist('Bingo musical ' + new Date().toLocaleDateString('fr-CA'), uris);
      playlistLink = p.external_urls?.spotify || null;
      toast('Playlist privée créée dans votre Spotify (' + uris.length + ' chansons).');
    } catch (e) { spFail(e); }
    busy = false; $('mkPlaylist').textContent = 'Créer une playlist Spotify de ces chansons'; render();
  };
  $('clrSongs').onclick = () => {
    const b = $('clrSongs');
    if (b.dataset.ok !== '1') { b.dataset.ok = '1'; b.textContent = 'Confirmer : tout vider'; setTimeout(() => { delete b.dataset.ok; b.textContent = 'Vider la liste'; }, 3000); return; }
    delete b.dataset.ok; b.textContent = 'Vider la liste'; setSongs([]);
  };
  $('hReset').onclick = () => {
    const b = $('hReset');
    if (b.dataset.ok !== '1') { b.dataset.ok = '1'; b.textContent = 'Confirmer : fermer la salle'; setTimeout(() => { delete b.dataset.ok; b.textContent = 'Fermer la salle et tout effacer'; }, 3000); return; }
    for (const pid of playerIds()) sendTo(pid, { t: 'closed' });
    relay?.send(LOBBY, { open: false, closed: S.code, at: Date.now() }, true);
    const old = relay; setTimeout(() => old?.close(), 1500);
    const keep = { songs: S.songs, mode: S.mode, startSec: S.startSec, autoPlay: S.autoPlay, deviceId: S.deviceId };
    S = Object.assign(blank(), keep); songsChanged(); store.set(KEY, S);
    delete b.dataset.ok; b.textContent = 'Fermer la salle et tout effacer';
    render(); setTimeout(openRoom, 1800);
    toast('Salle fermée. Une nouvelle salle s’ouvre : les joueurs en attente y seront conduits.');
  };

  $('hCopy').onclick = async () => { try { await navigator.clipboard.writeText(joinUrl()); toast('Lien copié : ' + joinUrl()); } catch { toast(joinUrl(), 8000); } };
  let qrFor = '';
  $('hShowCode').onclick = () => {
    $('ovUrl').textContent = siteDir().replace(/^https?:\/\//, '');
    $('ovCode').textContent = S.code;
    if (qrFor !== S.code && typeof QRCode !== 'undefined') { $('qr').innerHTML = ''; new QRCode($('qr'), { text: joinUrl(), width: 600, height: 600, correctLevel: QRCode.CorrectLevel.M }); qrFor = S.code; }
    $('bigCode').hidden = false;
  };
  $('ovClose').onclick = () => { $('bigCode').hidden = true; };
  document.addEventListener('keydown', e => { if (e.key === 'Escape') $('bigCode').hidden = true; });
}

export async function initHost({ callback } = {}) {
  $('vHost').hidden = false;
  songsChanged();
  bind();
  if (callback) {
    try { await sp.handleCallback(); toast('Spotify connecté.'); }
    catch (e) { toast(e.message, 8000); }
  }
  render();
  openRoom();
  spRefresh();
  window.addEventListener('beforeunload', () => store.set(KEY, S));
  // Met à jour « en ligne / hors ligne » (les téléphones donnent signe de vie toutes les 10 s).
  setInterval(() => { renderPeer(); renderPlayers(); }, 10000);
}
