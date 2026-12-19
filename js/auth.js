// Mot de passe de l'espace animateur.
// Le mot de passe n'est jamais stocké : config.js garde seulement une empreinte PBKDF2 (sel + 310 000 tours).
// Limite à connaître : sur un site statique, ce contrôle se fait dans le navigateur. Il tient les joueurs
// hors de l'écran animateur, mais une personne qui sait programmer pourrait le contourner sur son propre
// appareil. Spotify reste protégé par la liste « User Management » de votre app Spotify.
import { HOST_PASSWORD } from '../config.js';

const ITER = 310000;
const enc = new TextEncoder();
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const KEY = 'bm.auth';

async function derive(pw, salt, iter) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: iter }, key, 256);
  return b64(bits);
}
async function token() {
  const d = await crypto.subtle.digest('SHA-256', enc.encode('bingo-session|' + HOST_PASSWORD.hash));
  return b64(d);
}

export const configured = () => !!(HOST_PASSWORD && HOST_PASSWORD.salt && HOST_PASSWORD.hash);

export async function isAuthed() {
  if (!configured()) return false;
  const t = await token();
  try { return sessionStorage.getItem(KEY) === t || localStorage.getItem(KEY) === t; } catch { return false; }
}

export async function login(pw, remember) {
  if (!configured()) return false;
  const ok = (await derive(pw, HOST_PASSWORD.salt, HOST_PASSWORD.iter || ITER)) === HOST_PASSWORD.hash;
  if (ok) {
    const t = await token();
    try { sessionStorage.setItem(KEY, t); if (remember) localStorage.setItem(KEY, t); } catch { }
  }
  return ok;
}

export function logout() {
  try { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); } catch { }
}

// Produit la ligne à coller dans config.js.
export async function makeConfigLine(pw) {
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await derive(pw, salt, ITER);
  return `export const HOST_PASSWORD = { salt: '${salt}', hash: '${hash}', iter: ${ITER} };`;
}
