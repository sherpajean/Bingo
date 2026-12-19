// Page de l'animateur (animer.html), protégée par mot de passe.
import { $, toast } from './common.js';
import * as auth from './auth.js';

const q = new URLSearchParams(location.search);

async function start() {
  $('vLogin').hidden = $('vSetPw').hidden = true;
  $('logoutBtn').hidden = !auth.configured();
  $('logoutBtn').onclick = () => { auth.logout(); location.replace('animer.html'); };
  (await import('./host.js')).initHost({ callback: q.has('code') || q.has('error') });
}

async function boot() {
  if (!auth.configured()) {
    $('vSetPw').hidden = false;
    $('skipPw').onclick = start;
    $('setPwForm').onsubmit = async e => {
      e.preventDefault();
      const a = $('newPw').value, b = $('newPw2').value;
      if (a.length < 8) { $('setPwErr').textContent = 'Au moins 8 caractères.'; return; }
      if (a !== b) { $('setPwErr').textContent = 'Les deux mots de passe ne sont pas pareils.'; return; }
      $('setPwErr').textContent = 'Calcul…';
      $('pwLine').textContent = await auth.makeConfigLine(a);
      $('newPw').value = $('newPw2').value = '';
      $('setPwErr').textContent = '';
      $('setPwForm').hidden = true; $('setPwOut').hidden = false;
    };
    $('pwCopy').onclick = async () => {
      try { await navigator.clipboard.writeText($('pwLine').textContent); toast('Ligne copiée.'); }
      catch { toast('Sélectionnez la ligne et copiez-la à la main.'); }
    };
    return;
  }
  if (await auth.isAuthed()) return start();
  $('vLogin').hidden = false;
  $('loginPw').focus();
  let fails = 0;
  $('loginForm').onsubmit = async e => {
    e.preventDefault();
    const btn = e.submitter || $('loginForm').querySelector('button');
    btn.disabled = true; $('loginErr').textContent = '';
    const ok = await auth.login($('loginPw').value, $('loginRemember').checked);
    if (ok) { $('loginPw').value = ''; start(); return; }
    fails++;
    $('loginErr').textContent = 'Mot de passe incorrect.';
    // Ralentit les essais à répétition.
    setTimeout(() => { btn.disabled = false; $('loginPw').select(); }, Math.min(8000, 800 * fails));
  };
}
boot().catch(err => {
  console.error(err);
  document.body.insertAdjacentHTML('beforeend', '<p class="wrap">Une erreur a empêché l’app de démarrer. Rechargez la page.</p>');
});
