// Operações da Oficina, direto no armazenamento deste aparelho.
import * as deck from './deck.js';
import { data as db, save, flush, token, replaceAll } from './store.js';

const cleanText = t => String(t || '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 220);
const changed = () => { deck.invalidate(); save(); };

function validate(body, partial) {
  const c = {};
  if (!partial || 'text' in body) { c.text = cleanText(body.text); if (c.text.length < 3) throw new Error('O texto da carta é curto demais.'); }
  if (!partial || 'type' in body) { if (!['q', 'a'].includes(body.type)) throw new Error('Tipo inválido.'); c.type = body.type; }
  if (!partial || 'cat' in body) { if (!deck.CAT_IDS.includes(body.cat)) throw new Error('Categoria inválida.'); c.cat = body.cat; }
  if (!partial || 'i' in body) { const i = parseInt(body.i, 10); if (![1, 2, 3].includes(i)) throw new Error('Intensidade deve ser 1, 2 ou 3.'); c.i = i; }
  if (c.type === 'q' && c.text && !/_{3,}/.test(c.text)) c.text += ' ____.';
  return c;
}

export const catalog = () => deck.catalog();

export function listCards() {
  return deck.allCards({ includeDeleted: true }).map(c => ({ id: c.id, type: c.type, text: c.text, cat: c.cat, i: c.i, pack: c.pack, builtin: c.builtin, edited: c.edited, deleted: c.deleted, personal: c.personal, wins: db.cardWins[c.id] || 0 }));
}

function ensureCasa() {
  if (!db.packs.find(p => p.id === 'casa')) db.packs.push({ id: 'casa', name: 'Cartas da Casa', enabled: true });
}

export function createCard(body) {
  const c = validate(body);
  const pack = db.packs.find(p => p.id === body.pack && !p.builtin) ? body.pack : 'casa';
  if (pack === 'casa') ensureCasa();
  const card = { id: 'c' + c.type + token(5), ...c, pack, createdAt: Date.now() };
  db.customCards.push(card);
  changed();
  return card;
}

export function updateCard(id, body) {
  const custom = db.customCards.find(c => c.id === id);
  const base = deck.BASE.find(c => c.id === id);
  if (!custom && !base) throw new Error('Carta não encontrada.');
  if (body.restore && base) { delete db.overrides[id]; return changed(); }
  const c = validate({ type: (custom || base).type, ...body }, true);
  delete c.type;
  if (custom) {
    Object.assign(custom, c);
    if (body.pack && db.packs.find(p => p.id === body.pack && !p.builtin)) custom.pack = body.pack;
    if (body.pack === 'casa') { ensureCasa(); custom.pack = 'casa'; }
  } else db.overrides[id] = { ...(db.overrides[id] || {}), ...c, deleted: false };
  changed();
}

export function deleteCard(id) {
  if (db.customCards.some(c => c.id === id)) db.customCards = db.customCards.filter(c => c.id !== id);
  else if (deck.BASE.some(c => c.id === id)) db.overrides[id] = { ...(db.overrides[id] || {}), deleted: true };
  else throw new Error('Carta não encontrada.');
  changed();
}

export function createPack(name) {
  const n = cleanText(name).slice(0, 40);
  if (n.length < 2) throw new Error('Dê um nome ao pacote.');
  const pack = { id: 'p' + token(4), name: n, enabled: true };
  db.packs.push(pack);
  changed();
  return pack;
}

export function updatePack(id, body) {
  const pack = db.packs.find(p => p.id === id);
  if (!pack) throw new Error('Pacote não encontrado.');
  if ('name' in body) { const n = cleanText(body.name).slice(0, 40); if (n.length >= 2) pack.name = n; }
  if ('enabled' in body) pack.enabled = !!body.enabled;
  changed();
}

export function deletePack(id) {
  const pack = db.packs.find(p => p.id === id);
  if (!pack) throw new Error('Pacote não encontrado.');
  if (pack.builtin) throw new Error('Pacotes que vêm com o jogo não podem ser apagados. Desative se quiser.');
  db.packs = db.packs.filter(p => p.id !== id);
  db.customCards = db.customCards.filter(c => c.pack !== id);
  changed();
}

export function setDisabledCats(list) {
  db.disabledCats = (Array.isArray(list) ? list : []).filter(c => deck.CAT_IDS.includes(c));
  changed();
}

export function resetStats() { db.stats = {}; db.matches = []; db.cardWins = {}; changed(); }

export const exportData = () => ({ format: 'caos-massonico', version: 2, packs: db.packs, customCards: db.customCards, overrides: db.overrides, disabledCats: db.disabledCats });

// Aceita um backup completo (vindo de "Baixar backup") ou uma lista simples de cartas.
export function importData(json, fileName) {
  if (json && json.format === 'caos-massonico') {
    const packs = (json.packs || []).filter(p => p && p.id && !db.packs.some(x => x.id === p.id) && !p.builtin);
    db.packs.push(...packs.map(p => ({ id: String(p.id), name: cleanText(p.name).slice(0, 40), enabled: p.enabled !== false })));
    let n = 0;
    for (const raw of json.customCards || []) {
      if (db.customCards.some(c => c.id === raw.id)) continue;
      try { const c = validate(raw); db.customCards.push({ id: String(raw.id || 'c' + c.type + token(5)), ...c, pack: db.packs.some(p => p.id === raw.pack) ? raw.pack : 'casa', createdAt: Date.now() }); n++; } catch {}
    }
    if (db.customCards.some(c => c.pack === 'casa')) ensureCasa();
    Object.assign(db.overrides, json.overrides || {});
    changed();
    return n;
  }
  const cards = Array.isArray(json) ? json : (json && json.cards) || [];
  const pack = createPack(String(fileName || 'Pacote importado').replace(/\.json$/i, ''));
  let n = 0;
  for (const raw of cards.slice(0, 3000)) {
    try { const c = validate(raw); db.customCards.push({ id: 'c' + c.type + token(5), ...c, pack: pack.id, createdAt: Date.now() }); n++; } catch {}
  }
  changed();
  return n;
}

export function stats() {
  const map = deck.byId();
  const top = Object.entries(db.cardWins).sort((a, b) => b[1] - a[1]).slice(0, 15)
    .map(([id, n]) => ({ text: (map.get(id) || {}).text || '(carta apagada)', wins: n })).filter(x => x.wins > 0);
  return { players: Object.values(db.stats).sort((a, b) => b.wins - a.wins || b.points - a.points), matches: db.matches.slice(0, 30), topCards: top };
}

export { flush, replaceAll };
