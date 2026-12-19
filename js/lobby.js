// Accueil des joueurs : attend qu'une salle s'ouvre (annonce sur le relais) ou accepte un code tapé à la main.
import { $ } from './common.js';
import { openRelay, LOBBY } from './relay.js';

const CODE_RE = /^[A-Z0-9]{5}$/;

export function initLobby(q) {
  $('vLobby').hidden = false;
  const fermee = (q.get('fermee') || '').toUpperCase(), absente = (q.get('absente') || '').toUpperCase(), retire = (q.get('retire') || '').toUpperCase();
  const exclude = fermee || retire; // on ne renvoie pas quelqu'un dans une salle fermée ou d'où il a été retiré
  const n = $('lbNotice');
  if (fermee) n.textContent = 'La salle ' + fermee + ' a été fermée par l’animateur.';
  else if (absente) n.textContent = 'La salle ' + absente + ' ne répond pas : l’animateur l’a peut-être fermée, ou son écran est éteint.';
  else if (retire) n.textContent = 'L’animateur vous a retiré de la salle ' + retire + '.';
  n.hidden = !(fermee || absente || retire);
  if (fermee || absente || retire) history.replaceState(null, '', location.pathname);

  let info = null, stay = false, timer = null, relayOk = false;
  const t0 = Date.now();

  function update() {
    clearInterval(timer);
    const code = info && info.open && CODE_RE.test(String(info.code || '')) ? info.code : '';
    if (code && code !== exclude) {
      $('lbTitle').textContent = 'Salle ' + code + ' ouverte';
      $('lbJoin').href = '?salle=' + code;
      $('lbJoin').textContent = 'Rejoindre la salle ' + code;
      $('lbActions').hidden = false;
      $('lbStay').hidden = stay;
      if (stay) { $('lbText').textContent = 'Touchez « Rejoindre » quand vous êtes prêt.'; return; }
      let s = 3;
      const tick = () => {
        if (s <= 0) { clearInterval(timer); location.href = '?salle=' + code; return; }
        $('lbText').textContent = 'On vous y conduit dans ' + s + ' s…'; s--;
      };
      tick(); timer = setInterval(tick, 1000);
    } else {
      $('lbTitle').textContent = 'En attente d’une salle…';
      $('lbText').textContent = 'Gardez cette page ouverte : dès que l’animateur ouvre une salle, vous y serez conduit automatiquement.';
      $('lbActions').hidden = true;
    }
  }

  $('lbStay').onclick = () => { stay = true; update(); };
  $('homeJoin').onsubmit = e => {
    e.preventDefault();
    const c = $('homeCode').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (CODE_RE.test(c)) location.href = '?salle=' + c;
    else $('homeCode').setCustomValidity('Le code a 5 caractères.'), $('homeCode').reportValidity();
  };
  $('homeCode').oninput = () => $('homeCode').setCustomValidity('');

  openRelay({
    topics: [LOBBY],
    onStatus: ok => { relayOk = ok; $('lbConn').textContent = ok ? '' : 'Connexion au relais…'; },
    onMessage: d => { info = d; update(); }
  });
  setInterval(() => {
    if (!relayOk && Date.now() - t0 > 15000) $('lbConn').textContent = 'Le relais ne répond pas sur ce réseau. Essayez en données cellulaires ou sur un autre Wi-Fi. Vous pouvez aussi taper le code à droite.';
  }, 3000);
  update();
}
