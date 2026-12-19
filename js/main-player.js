// Page des joueurs (index.html).
const q = new URLSearchParams(location.search);

async function route() {
  if (q.has('code') || q.has('error')) {
    // Retour de la connexion Spotify : c'est pour l'espace animateur.
    location.replace('animer.html' + location.search);
  } else if (q.get('salle')) {
    (await import('./player.js')).initPlayer(q.get('salle'));
  } else {
    (await import('./lobby.js')).initLobby(q);
  }
}
route().catch(err => {
  console.error(err);
  document.body.insertAdjacentHTML('beforeend', '<p class="wrap">Une erreur a empêché l’app de démarrer. Rechargez la page.</p>');
});
