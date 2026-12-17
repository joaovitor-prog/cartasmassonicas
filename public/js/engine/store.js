// Persistência local (localStorage) e utilidades de sorteio com Web Crypto.
// Roda no navegador e no Node (testes), onde vira memória.

const mem = new Map();
const LS = globalThis.localStorage || {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
  key: i => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
};

export const randomInt = n => {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0] % n;
};
export const token = (bytes = 9) => {
  const b = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const uid = () => token(6);
export const shuffle = arr => { for (let i = arr.length - 1; i > 0; i--) { const j = randomInt(i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };

// Hash curto e estável (FNV-1a) para gerar ids das cartas a partir do texto.
export const hash = s => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
};

const KEY = 'caos.db';
const DEFAULTS = () => ({
  version: 2,
  customCards: [],
  overrides: {},
  packs: [
    { id: 'base', name: 'Pacote Base', builtin: true, enabled: true },
    { id: 'brutal', name: 'Sem Misericórdia', builtin: true, enabled: true },
  ],
  disabledCats: [],
  stats: {},
  cardWins: {},
  matches: [],
});

function read(key, fallback) {
  try { const v = LS.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
}
function write(key, value) {
  try { LS.setItem(key, JSON.stringify(value)); } catch (e) { console.warn('[store] sem espaço', e); }
}

export const data = Object.assign(DEFAULTS(), read(KEY, {}));
for (const p of DEFAULTS().packs) if (!data.packs.find(x => x.id === p.id)) data.packs.push(p);
{ const b = data.packs.find(x => x.id === 'base'); if (b && b.name === 'Massônico Base') b.name = 'Pacote Base'; }

let timer = null;
export function save() { clearTimeout(timer); timer = setTimeout(flush, 300); }
export function flush() { clearTimeout(timer); timer = null; write(KEY, data); }
export function replaceAll(next) { Object.keys(data).forEach(k => delete data[k]); Object.assign(data, DEFAULTS(), next); flush(); }

// Salas hospedadas neste aparelho: guardadas para sobreviver a um F5 do anfitrião.
const roomKey = code => 'caos.room.' + code;
export const saveRoom = (code, snapshot) => write(roomKey(code), snapshot);
export const loadRoom = code => read(roomKey(code), null);
export const dropRoom = code => LS.removeItem(roomKey(code));

// Sessão do jogador: sessionStorage (por aba) com cópia em localStorage (sobrevive a fechar a aba).
const SS = globalThis.sessionStorage || LS;
export const session = {
  get() {
    try { return JSON.parse(SS.getItem('caos.session') || LS.getItem('caos.session') || 'null'); } catch { return null; }
  },
  set(v) { const s = JSON.stringify(v); SS.setItem('caos.session', s); LS.setItem('caos.session', s); },
  clear() { SS.removeItem('caos.session'); LS.removeItem('caos.session'); },
};
