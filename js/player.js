// Écran du joueur : se connecte à la salle de l'animateur et affiche sa carte.
import { $, esc, MODES, randomId, store, toast } from './common.js';
import { PEER_PREFIX } from '../config.js';

let code = '', pid = '', name = '';
let peer = null, conn = null, connected = false, dialTimer = null, misses = 0, everConnected = false, stopped = false;
let lastSeen = 0, last = null, gridKey = '', localMarked = null, markRound = null, wakeLock = null;

function show(part) { for (const id of ['pJoin', 'pMsg', 'pCard']) $(id).hidden = id !== part; }
function msg(t, p) { show('pMsg'); $('pMsgT').textContent = t; $('pMsgP').textContent = p; }
const setConn = t => { $('pConn').textContent = t; };

function send(o) { if (conn && connected) { try { conn.send(o); } catch { } } }

function dial() {
  clearTimeout(dialTimer);
  if (stopped || !peer || peer.destroyed || peer.disconnected) return;
  const c = peer.connect(PEER_PREFIX + code, { reliable: true });
  conn = c;
  c.on('open', () => {
    if (conn !== c) return;
    connected = true; everConnected = true; misses = 0; lastSeen = Date.now(); setConn('');
    send({ t: 'join', pid, name });
    if (localMarked && last && last.status === 'playing') send({ t: 'mark', marked: [...localMarked] });
  });
  c.on('data', onData);
  c.on('close', () => {
    if (conn !== c) return;
    connected = false;
    if (stopped) return;
    setConn('Connexion avec l’animateur perdue. Reconnexion…');
    dialTimer = setTimeout(dial, 3000);
  });
  c.on('error', () => { });
}

function connect() {
  if (typeof Peer === 'undefined') { msg('Connexion impossible', 'Le relais n’a pas pu se charger. Vérifiez votre connexion Internet et rechargez la page.'); return; }
  if (!last) msg('Connexion…', 'On rejoint la salle ' + code + '.');
  peer = new Peer({ debug: 1 });
  peer.on('open', dial);
  peer.on('disconnected', () => { setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 2000); });
  peer.on('error', e => {
    if (e.type === 'peer-unavailable') {
      misses++;
      if (!everConnected && misses >= 3) msg('Salle introuvable', 'Vérifiez le code « ' + code + ' » avec l’animateur. Si la salle est la bonne, son écran est peut-être fermé : on réessaie tout seul.');
      else setConn('L’animateur n’est pas joignable pour l’instant. Nouvel essai…');
      dialTimer = setTimeout(dial, 4000);
    } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
      setConn('Réseau instable. Reconnexion…');
      setTimeout(() => { if (peer.destroyed) connect(); else if (peer.disconnected) peer.reconnect(); else dial(); }, 4000);
    } else if (e.type === 'browser-incompatible') {
      msg('Navigateur non compatible', 'Ouvrez le lien dans Chrome, Safari, Firefox ou Edge.');
    }
  });
  keepAwake();
}

async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* pas grave */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && wakeLock?.released !== false) keepAwake(); });

function onData(d) {
  lastSeen = Date.now();
  if (!d || typeof d !== 'object') return;
  if (d.t === 'full') { stopped = true; msg('Partie complète', 'Les 30 places sont prises. Attendez la prochaine partie.'); return; }
  if (d.t === 'removed') { stopped = true; store.del('bm.joined.' + code); msg('Vous avez été retiré', 'L’animateur vous a retiré de la partie.'); return; }
  if (d.t === 'closed') { msg('Salle fermée', 'L’animateur a fermé cette salle. Demandez-lui le nouveau code.'); return; }
  if (d.t === 'nope') { $('pFb').textContent = 'Pas encore de bingo valide. Une case cochée n’a peut-être pas encore joué.'; return; }
  if (d.t === 'state') { last = d; render(); }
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
    if (!connected) { toast('Pas de connexion avec l’animateur pour l’instant.'); return; }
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

  // Sans nouvelles de l'animateur depuis 25 s : on recompose.
  setInterval(() => {
    if (connected && !stopped && Date.now() - lastSeen > 25000) {
      connected = false; const c = conn; conn = null; try { c?.close(); } catch { }
      setConn('L’animateur ne répond plus. Reconnexion…'); dial();
    }
  }, 5000);
  if (name && store.get('bm.joined.' + code)) connect();
  else { show('pJoin'); $('pName').value = name; }
}
