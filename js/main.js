import { $, store } from './common.js';

const q = new URLSearchParams(location.search);

async function route() {
  if (q.has('code') || q.has('error')) {          // retour de la connexion Spotify
    (await import('./host.js')).initHost({ callback: true });
  } else if (q.get('salle')) {                     // lien d'un joueur : ?salle=CODE
    (await import('./player.js')).initPlayer(q.get('salle'));
  } else if (location.hash === '#animer') {
    (await import('./host.js')).initHost();
  } else {
    $('vHome').hidden = false;
    $('homeResume').hidden = !store.get('bm.host');
    $('homeJoin').onsubmit = e => {
      e.preventDefault();
      const c = $('homeCode').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (c.length === 5) location.href = location.pathname + '?salle=' + c;
    };
    $('homeHost').onclick = e => { e.preventDefault(); location.hash = 'animer'; location.reload(); };
  }
}

route().catch(err => {
  console.error(err);
  document.body.insertAdjacentHTML('beforeend', '<p class="wrap">Une erreur a empêché l’app de démarrer. Rechargez la page.</p>');
});
