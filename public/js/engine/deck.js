// Catálogo de cartas: pacotes do jogo + edições da Oficina + cartas criadas neste aparelho.
import base from './cards/base.js';
import brutal from './cards/brutal.js';
import CATS from './cards/categories.js';
import ROSTER from './roster.js';
import { data as db, hash } from './store.js';

export { CATS, ROSTER };
export const CAT_IDS = CATS.map(c => c.id);
export const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const BUILTIN = { base, brutal };
const BLANK = /_{3,}/g;
const ROSTER_RX = ROSTER.map(r => ({ key: r.key, rx: new RegExp('(^|[^a-z0-9])' + r.key.replace(/ /g, '\\s+') + '($|[^a-z0-9])') }));

export function analyze(card) {
  const t = norm(card.text);
  card.pick = card.type === 'q' ? Math.max(1, Math.min(3, (card.text.match(BLANK) || []).length)) : 0;
  card.names = ROSTER_RX.filter(r => r.rx.test(t)).map(r => r.key);
  card.dynamic = /\{P2?\}/.test(card.text);
  card.personal = card.cat === 'grupo' || card.names.length > 0 || card.dynamic;
  return card;
}

export const BASE = [];
for (const [pack, blocks] of Object.entries(BUILTIN)) {
  for (const b of blocks) {
    for (const type of ['q', 'a']) {
      for (const text of b[type] || []) BASE.push({ id: `b${type}${hash(text)}`, type, text, cat: b.cat, i: b.i, pack, builtin: true });
    }
  }
}

export function allCards({ includeDeleted = false } = {}) {
  const out = [];
  for (const c of BASE) {
    const o = db.overrides[c.id];
    if (o && o.deleted && !includeDeleted) continue;
    out.push(analyze({ ...c, ...(o || {}), edited: !!o && !o.deleted, deleted: !!(o && o.deleted) }));
  }
  for (const c of db.customCards) out.push(analyze({ ...c, builtin: false }));
  return out;
}

let cache = null;
export function byId() {
  if (cache) return cache;
  cache = new Map();
  for (const c of allCards({ includeDeleted: true })) cache.set(c.id, c);
  return cache;
}
export function invalidate() { cache = null; }

export function catalog() {
  const cards = allCards();
  const count = {};
  for (const c of cards) { count[c.cat] = count[c.cat] || { q: 0, a: 0 }; count[c.cat][c.type]++; }
  return {
    cats: CATS.map(c => ({ ...c, count: count[c.id] || { q: 0, a: 0 }, disabled: db.disabledCats.includes(c.id) })),
    packs: db.packs.map(p => ({ ...p, count: cards.filter(c => c.pack === p.id).length })),
    roster: ROSTER.map(r => r.name),
    totals: { q: cards.filter(c => c.type === 'q').length, a: cards.filter(c => c.type === 'a').length, personal: cards.filter(c => c.personal).length },
  };
}

export function buildPools(settings, players) {
  const vetoed = new Set();
  for (const p of players) for (const c of p.prefs.veto || []) vetoed.add(c);
  const protectedKeys = new Set(players.filter(p => p.prefs.protect).map(p => norm(p.name)));
  const enabledPacks = new Set(db.packs.filter(p => p.enabled !== false).map(p => p.id));
  const cats = new Set(settings.cats.filter(c => !vetoed.has(c) && !db.disabledCats.includes(c)));
  const ok = c => cats.has(c.cat) && enabledPacks.has(c.pack) && settings.packs.includes(c.pack)
    && c.i >= settings.minI && c.i <= settings.maxI && !c.names.some(n => protectedKeys.has(n));
  const cards = allCards().filter(ok);
  return {
    q: cards.filter(c => c.type === 'q').map(c => c.id),
    a: cards.filter(c => c.type === 'a').map(c => c.id),
    personal: new Set(cards.filter(c => c.personal).map(c => c.id)),
    cats: [...cats],
  };
}

export function fill(text, names) {
  if (!/\{P2?\}/.test(text)) return text;
  let pool = [...names];
  if (pool.length < 2) pool = pool.concat(ROSTER.map(r => r.name).filter(n => !pool.includes(n)));
  const pick = () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0] || 'alguém';
  const p1 = pick();
  const p2 = pick();
  return text.replace(/\{P2\}/g, p2).replace(/\{P\}/g, p1);
}
