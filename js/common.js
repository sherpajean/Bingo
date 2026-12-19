export const $ = id => document.getElementById(id);

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const MODES = { line: 'Une ligne', corners: 'Les 4 coins', full: 'Carte pleine' };

// Les 12 lignes gagnantes d'une carte 5 × 5 (cases numérotées 0 à 24, ligne par ligne).
export const LINES = (() => {
  const L = [];
  for (let i = 0; i < 5; i++) {
    L.push([0, 1, 2, 3, 4].map(j => i * 5 + j));
    L.push([0, 1, 2, 3, 4].map(j => j * 5 + i));
  }
  L.push([0, 6, 12, 18, 24], [4, 8, 12, 16, 20]);
  return L;
})();

// Nombre de cases qui manquent pour gagner, en ne comptant que les cases cochées ET jouées.
export function missing(marked, drawnSet, cells, mode) {
  const ok = new Set((marked || []).filter(i => drawnSet.has(cells[i])));
  if (mode === 'full') return 25 - ok.size;
  if (mode === 'corners') return [0, 4, 20, 24].filter(i => !ok.has(i)).length;
  return Math.min(...LINES.map(l => l.filter(i => !ok.has(i)).length));
}
export const wins = (marked, drawnSet, cells, mode) => missing(marked, drawnSet, cells, mode) === 0;

export function shuffle(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const randomId = (n = 12) => {
  const abc = 'abcdefghijkmnopqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(n)), b => abc[b % abc.length]).join('');
};

// Code de salle lisible : sans 0/O ni 1/I/L.
export const roomCode = () => {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(5)), b => abc[b % abc.length]).join('');
};

export const store = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage plein ou bloqué */ } },
  del(k) { try { localStorage.removeItem(k); } catch { } }
};

let tt;
export function toast(m, ms = 3500) {
  const t = $('toast');
  t.textContent = m;
  t.hidden = false;
  clearTimeout(tt);
  tt = setTimeout(() => { t.hidden = true; }, ms);
}

export const plural = (n, w) => n + ' ' + w + (n > 1 ? 's' : '');
