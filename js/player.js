// Écran du joueur : se connecte à la salle de l'animateur et affiche sa carte.
import { $, esc, MODES, randomId, store, toast } from './common.js';
import { openRelay, roomTopic, LOBBY } from './relay.js';

let code = '', pid = '', name = '';
let relay = null, relayOk = false, relayOkSince = 0, lobby = null, stopped = false, gotState = false, joinedAt = 0, lastPing = 0;
let lastSeen = 0, last = null, gridKey = '', localMarked = null, markRound = null, wakeLock = null;

function show(part) { for (const id of ['pJoin', 'pMsg', 'pCard']) $(id).hidden = id !== part; }
function msg(t, p) { show('pMsg'); $('pMsgT').textContent = t; $('pMsgP').textContent = p; }
const setConn = t => { $('pConn').textContent = t; };
const send = o => relay?.send(roomTopic(code) + '/up', { ...o, pid });

function join() {
  joinedAt = Date.now(); lastPing = Date.now();
  send({ t: 'join', name });
  if (localMarked && last && last.status === 'playing') send({ t: 'mark', marked: [...localMarked] });
}

// Retour à l'accueil des joueurs, qui attend la prochaine salle ou un code.
function leave(why) {
  stopped = true;
  relay?.close();
  location.replace('./?' + why + '=' + encodeURIComponent(code));
}

function connect() {
  if (typeof mqtt === 'undefined') { msg('Connexion impossible', 'Le relais n’a pas pu se charger. Vérifiez votre connexion Internet et rechargez la page.'); return; }
  if (!last) msg('Connexion…', 'On rejoint la salle ' + code + '.');
  const t0 = Date.now();
  relay = openRelay({
    topics: [roomTopic(code) + '/p/' + pid, LOBBY],
    onStatus: ok => {
      if (ok && !relayOk) relayOkSince = Date.now();
      relayOk = ok;
      if (ok) { setConn(''); join(); }
      else if (!stopped) setConn('Connexion au relais perdue. Reconnexion…');
    },
    onMessage: (d, topic) => { if (topic === LOBBY) { lobby = d; return; } onData(d); }
  });
  // Surveillance : relais injoignable, salle introuvable, animateur silencieux.
  setInterval(() => {
    if (stopped) return;
    const now = Date.now();
    if (!relayOk) {
      if (!gotState && now - t0 > 15000) msg('Connexion impossible', 'Le relais ne répond pas sur ce réseau. Essayez en données cellulaires ou sur un autre Wi-Fi. On réessaie tout seul.');
      return;
    }
    if (now - lastPing > 10000) { lastPing = now; send({ t: gotState ? 'ping' : 'join', name }); }
    const silent = gotState ? now - lastSeen > 25000 : now - joinedAt > 12000;
    const hostHere = lobby && lobby.open && lobby.code === code; // l'accueil dit que cette salle est ouverte
    if (silent && !hostHere && now - relayOkSince > 4000) { leave('absente'); return; }
    if (!gotState && silent) msg('L’animateur ne répond pas', 'La salle « ' + code + ' » est annoncée ouverte, mais son écran ne répond pas encore. On attend…');
    else if (gotState && silent) setConn('L’animateur ne répond plus (écran fermé ou en veille ?). On attend son retour…');
    else if (gotState) setConn('');
  }, 3000);
  keepAwake();
}

async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* pas grave */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (wakeLock?.released !== false) keepAwake();
  if (relayOk && gotState) { lastPing = Date.now(); send({ t: 'ping' }); } // rattrape l'état au retour sur l'onglet
});

function onData(d) {
  lastSeen = Date.now();
  if (!d || typeof d !== 'object') return;
  if (d.t === 'full') { stopped = true; msg('Partie complète', 'Les 30 places sont prises. Attendez la prochaine partie.'); return; }
  if (d.t === 'removed') { store.del('bm.joined.' + code); leave('retire'); return; }
  if (d.t === 'unknown') { if (gotState) { gotState = false; send({ t: 'join', name }); } return; }
  if (d.t === 'closed') { leave('fermee'); return; }
  if (d.t === 'nope') { $('pFb').textContent = 'Pas encore de bingo valide. Une case cochée n’a peut-être pas encore joué.'; return; }
  if (d.t === 'state') { gotState = true; setConn(''); last = d; render(); }
}

function render() {
  const d = last;
  if (!d.ready) return msg('En attente de l’animateur', 'Il choisit les chansons. Votre carte arrive toute seule.');
  if (!d.card) return msg(d.status === 'ended' ? 'Partie terminée' : 'Carte en préparation',
    d.status === 'ended' ? 'Une nouvelle carte vous attend à la prochaine partie.' : 'Un instant…');
  show('pCard');
  if (markRound !== d.round || !localMarked) { localMarked = new Set(d.marked || []); markRound = d.round; }
  $('pMe').textContent = d.name;
  $('pInfo').textContent = 'Salle ' + code + ' · Pour gagner : ' + MODES[d.mode] + ' · Chansons jouées : ' + d.drawnCount;

  const g = $('grid'), key = d.round + '|' + d.card.map(c => c[0]).join('|');
  if (key !== gridKey) {
    gridKey = key;
    g.innerHTML = d.card.map(([t, a], i) => '<button class="cell" data-i="' + i + '" aria-pressed="false"><b>' + esc(t) + '</b><span>' + esc(a) + '</span></button>').join('');
  }
  const reveal = d.status === 'ended' && d.played;
  g.querySelectorAll('.cell').forEach(b => {
    const i = +b.dataset.i, on = localMarked.has(i);
    b.setAttribute('aria-pressed', String(on));
    b.disabled = d.status !== 'playing';
    b.classList.toggle('played', !!(reveal && d.played[i]));
    b.classList.toggle('bad', !!(reveal && on && !d.played[i]));
  });

  const bn = $('pBanner');
  bn.className = 'banner';
  if (d.youWon) { bn.classList.add('win'); bn.textContent = 'BINGO validé! Bravo, vous avez gagné.'; bn.hidden = false; }
  else if (d.winners.length) { bn.textContent = 'Gagnant' + (d.winners.length > 1 ? 's' : '') + ' : ' + d.winners.join(', ') + '. ' + (d.status === 'playing' ? 'La partie continue.' : 'La partie est terminée.'); bn.hidden = false; }
  else if (d.status === 'setup') { bn.textContent = 'Votre carte est prête. La musique commence bientôt!'; bn.hidden = false; }
  else if (d.status === 'ended') { bn.textContent = 'Partie terminée. Les cases encadrées sont les chansons qui ont joué.'; bn.hidden = false; }
  else bn.hidden = true;
  $('bingoBtn').disabled = d.status !== 'playing' || d.youWon;
  if (d.status !== 'playing') $('pFb').textContent = '';
}

export function initPlayer(rawCode) {
  code = String(rawCode).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  document.title = 'Salle ' + code + ' · Bingo musical';
  $('vPlay').hidden = false;
  $('topInfo').textContent = 'Salle ' + code;
  pid = store.get('bm.pid.' + code) || randomId();
  store.set('bm.pid.' + code, pid);
  name = store.get('bm.name', '');

  $('grid').onclick = e => {
    const b = e.target.closest('.cell');
    if (!b || b.disabled || !localMarked) return;
    const i = +b.dataset.i;
    localMarked.has(i) ? localMarked.delete(i) : localMarked.add(i);
    b.setAttribute('aria-pressed', String(localMarked.has(i)));
    $('pFb').textContent = '';
    send({ t: 'mark', marked: [...localMarked] });
  };
  $('bingoBtn').onclick = () => {
    if (!relayOk) { toast('Pas de connexion avec l’animateur pour l’instant.'); return; }
    $('pFb').textContent = 'BINGO envoyé à l’animateur…';
    send({ t: 'bingo', marked: [...localMarked || []] });
  };
  $('pJoinCode').textContent = code;
  $('pJoinForm').onsubmit = e => {
    e.preventDefault();
    name = $('pName').value.replace(/\s+/g, ' ').trim().slice(0, 30);
    if (!name) return;
    store.set('bm.name', name);
    store.set('bm.joined.' + code, true);
    connect();
  };

  // Nom déjà connu (partie précédente, ou arrivé de l'accueil) : on entre directement.
  if (name) connect();
  else { show('pJoin'); $('pName').value = name; }
}
