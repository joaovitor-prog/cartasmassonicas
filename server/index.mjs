// Servidor do Caos Entre Amigos: serve a página e mantém as salas por WebSocket.
// As regras são as mesmas do navegador (public/js/engine/game.js): o servidor só
// guarda as salas, valida cada jogada e manda para cada jogador a visão dele.
//
//   npm start            -> http://localhost:3000 (página + servidor)
//   PORT=8080 npm start  -> outra porta
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import { Room } from '../public/js/engine/game.js';
import * as deck from '../public/js/engine/deck.js';
import { data as liveDb, randomInt } from '../public/js/engine/store.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', 'public');
const SAVE_FILE = path.join(HERE, '..', 'data', 'rooms.json');
const PORT = parseInt(process.env.PORT, 10) || 3000;
const CODE_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_ROOMS = 300;
const IDLE_ROOM_MS = 6 * 60 * 60 * 1000; // sala sem ninguém por 6 h é apagada
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ============================================================== cartas de cada sala
// Cada sala usa as cartas da Oficina de quem a criou. O motor lê um banco global
// (store.data); antes de mexer numa sala, o banco dela é colocado no lugar.
let owner = null;
function enter(entry) {
  if (owner === entry) return;
  if (owner) Object.assign(owner.db, liveDb);
  for (const k of Object.keys(liveDb)) delete liveDb[k];
  Object.assign(liveDb, entry.db);
  owner = entry;
  deck.invalidate();
}
function run(entry, fn) {
  enter(entry);
  try { return fn(); } finally { Object.assign(entry.db, liveDb); }
}

const arr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const str = (v, max) => String(v == null ? '' : v).slice(0, max);
function cleanCard(c) {
  return {
    id: str(c.id, 40), type: c.type === 'q' ? 'q' : 'a', text: str(c.text, 400), cat: str(c.cat, 40),
    i: Math.max(1, Math.min(3, parseInt(c.i, 10) || 1)), pack: str(c.pack, 40),
  };
}
// O que o criador manda da Oficina dele. Só cartas e pacotes: estatísticas começam zeradas.
function roomDb(input) {
  const d = input && typeof input === 'object' ? input : {};
  const packs = arr(d.packs, 40).map(p => ({ id: str(p.id, 40), name: str(p.name, 60), builtin: !!p.builtin, enabled: p.enabled !== false }));
  for (const id of ['base', 'brutal']) if (!packs.some(p => p.id === id)) packs.push({ id, name: id === 'base' ? 'Pacote Base' : 'Sem Misericórdia', builtin: true, enabled: true });
  const overrides = {};
  if (d.overrides && typeof d.overrides === 'object') {
    for (const [id, o] of Object.entries(d.overrides).slice(0, 2000)) {
      if (!o || typeof o !== 'object') continue;
      overrides[str(id, 40)] = o.deleted ? { deleted: true } : { ...(o.text ? { text: str(o.text, 400) } : {}), ...(o.cat ? { cat: str(o.cat, 40) } : {}), ...(o.i ? { i: Math.max(1, Math.min(3, parseInt(o.i, 10) || 1)) } : {}) };
    }
  }
  return {
    version: 2,
    customCards: arr(d.customCards, 3000).map(cleanCard).filter(c => c.id && c.text),
    overrides,
    packs,
    disabledCats: arr(d.disabledCats, 40).map(c => str(c, 40)),
    stats: {}, cardWins: {}, matches: [],
  };
}

// ============================================================== salas
const rooms = new Map(); // code -> entry { room, db, conns:Set, sent }

function newCode() {
  for (let t = 0; t < 50; t++) {
    let c = '';
    for (let i = 0; i < 5; i++) c += CODE_ALPHA[randomInt(CODE_ALPHA.length)];
    if (!rooms.has(c)) return c;
  }
  throw new Error('Não consegui gerar um código de sala. Tente de novo.');
}

function open(code, snapshot, db, sent) {
  const entry = { code, db, conns: new Set(), sent: sent || { stats: {}, cardWins: {}, matches: 0 }, pending: false, lastActive: Date.now() };
  entry.room = run(entry, () => new Room(code, snapshot));
  const room = entry.room;
  room.onChange = () => {
    if (entry.pending) return;
    entry.pending = true;
    setImmediate(() => { entry.pending = false; if (rooms.get(code) === entry) broadcast(entry); });
  };
  room.onToast = msg => { for (const c of entry.conns) c.send({ t: 'toast', msg }); };
  room.onKick = pid => {
    for (const c of [...entry.conns]) if (c.pid === pid) { c.send({ t: 'kicked' }); detach(c); setTimeout(() => c.ws.close(4000, 'kicked'), 300); }
  };
  room.onClose = () => closeRoom(entry);
  rooms.set(code, entry);
  return entry;
}

function broadcast(entry) {
  run(entry, () => {
    for (const c of entry.conns) if (c.pid) c.send({ t: 'state', state: entry.room.view(c.pid) });
  });
  deliverRecords(entry);
}

function closeRoom(entry) {
  if (rooms.get(entry.code) !== entry) return;
  deliverRecords(entry);
  rooms.delete(entry.code);
  for (const c of entry.conns) { c.send({ t: 'closed', self: c.pid === entry.closer }); c.room = null; c.pid = null; }
  entry.conns.clear();
  if (owner === entry) owner = null;
  log('sala encerrada', entry.code);
}

// Estatísticas da partida vão para o aparelho de quem hospeda (lá fica a página de Estatísticas).
const NUM = ['games', 'wins', 'points', 'roundsWon', 'judged'];
function deliverRecords(entry) {
  const { db, sent, room } = entry;
  const stats = {};
  for (const [k, s] of Object.entries(db.stats)) {
    const was = sent.stats[k] || {};
    const d = { name: s.name, lastPlayed: s.lastPlayed };
    let any = false;
    for (const f of NUM) { d[f] = (s[f] || 0) - (was[f] || 0); if (d[f]) any = true; }
    if (any) stats[k] = d;
  }
  const cardWins = {};
  for (const [id, n] of Object.entries(db.cardWins)) { const d = n - (sent.cardWins[id] || 0); if (d) cardWins[id] = d; }
  const fresh = db.matches.length; // o motor coloca as novas no começo
  const matches = db.matches.slice(0, Math.max(0, fresh - sent.matches));
  if (!Object.keys(stats).length && !Object.keys(cardWins).length && !matches.length) return;
  const hosts = [...entry.conns].filter(c => c.pid && c.pid === room.hostId);
  if (!hosts.length) return; // fica guardado até quem hospeda voltar
  hosts[0].send({ t: 'record', stats, cardWins, matches });
  entry.sent = { stats: JSON.parse(JSON.stringify(db.stats)), cardWins: { ...db.cardWins }, matches: fresh };
}

function detach(c) {
  const entry = c.room;
  if (!entry) return;
  entry.conns.delete(c);
  const pid = c.pid;
  c.room = null; c.pid = null;
  if (pid && rooms.get(entry.code) === entry && ![...entry.conns].some(o => o.pid === pid)) {
    run(entry, () => entry.room.setConnected(pid, false));
  }
}

function attach(c, entry, player) {
  for (const o of [...entry.conns]) if (o !== c && o.pid === player.id) { o.send({ t: 'replaced' }); detach(o); o.ws.close(4001, 'replaced'); }
  if (c.room && c.room !== entry) detach(c);
  c.room = entry; c.pid = player.id;
  entry.conns.add(c);
  run(entry, () => entry.room.setConnected(player.id, true));
  c.send({ t: 'joined', code: entry.code, pid: player.id, secret: player.secret, host: player.id === entry.room.hostId });
  entry.room.onChange();
}

function handle(c, msg) {
  if (!msg || typeof msg.t !== 'string') return;
  const now = Date.now();
  c.bucket = Math.min(30, c.bucket + (now - c.bucketAt) / 100);
  c.bucketAt = now;
  if (c.bucket < 1) return c.send({ t: 'error', msg: 'Calma. Muitas ações seguidas.' });
  c.bucket--;
  if (msg.t === 'ping') return c.send({ t: 'pong', now });

  if (msg.t === 'create') {
    if (rooms.size >= MAX_ROOMS) throw new Error('O servidor está cheio de salas. Tente de novo mais tarde.');
    const entry = open(newCode(), null, roomDb(msg.db));
    const p = run(entry, () => entry.room.addPlayer(msg.name));
    log('sala criada', entry.code);
    return attach(c, entry, p);
  }
  if (msg.t === 'join' || msg.t === 'resume') {
    const code = str(msg.code, 8).toUpperCase();
    const entry = rooms.get(code);
    if (msg.t === 'resume') {
      const p = entry && entry.room.player(str(msg.pid, 40));
      if (!p || !msg.secret || p.secret !== msg.secret) return c.send({ t: 'resume-failed' });
      entry.lastActive = now;
      return attach(c, entry, p);
    }
    if (!entry) return c.send({ t: 'not-found' });
    if (c.pid && c.room === entry) throw new Error('Você já está na sala.');
    const p = run(entry, () => entry.room.addPlayer(msg.name));
    entry.room.onToast(`${p.name} entrou na sala.`);
    entry.lastActive = now;
    return attach(c, entry, p);
  }

  const entry = c.room;
  if (!entry || !c.pid || rooms.get(entry.code) !== entry) throw new Error('Entre na sala primeiro.');
  entry.lastActive = now;
  if (msg.t === 'leave') entry.closer = c.pid;
  run(entry, () => entry.room.handle(c.pid, msg));
  if (msg.t === 'leave') detach(c);
}

// ============================================================== persistência entre reinícios
function saveAll() {
  try {
    const out = [...rooms.values()].map(e => ({ code: e.code, room: e.room.toJSON(), db: e.db, sent: e.sent }));
    fs.mkdirSync(path.dirname(SAVE_FILE), { recursive: true });
    fs.writeFileSync(SAVE_FILE, JSON.stringify(out));
  } catch (e) { log('não salvou as salas', e.message); }
}
function loadAll() {
  try {
    const list = JSON.parse(fs.readFileSync(SAVE_FILE, 'utf8'));
    const now = Date.now();
    for (const s of list) {
      const e = open(s.code, s.room, s.db, s.sent);
      for (const p of e.room.players) { p.connected = false; p.lastSeen = now; }
      const r = e.room.round;
      if (r && r.deadline) r.deadline = Math.max(r.deadline, now + 45000);
      if (r && r.resultUntil) r.resultUntil = now + 5000;
    }
    log(`${list.length} sala(s) recuperada(s)`);
  } catch {}
}

// ============================================================== HTTP
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
  }
  let p;
  try { p = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end(); }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Não encontrado'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': p.includes('/vendor/') ? 'public, max-age=86400' : 'no-cache' });
    res.end(buf);
  });
});

// ============================================================== WebSocket
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 * 1024 });
wss.on('connection', ws => {
  const c = {
    ws, room: null, pid: null, bucket: 30, bucketAt: Date.now(), alive: true,
    send: m => { if (ws.readyState === 1) try { ws.send(JSON.stringify(m)); } catch {} },
  };
  ws.on('pong', () => { c.alive = true; });
  ws.on('message', (raw, isBinary) => {
    c.alive = true;
    if (isBinary) return;
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    try { handle(c, msg); } catch (e) { c.send({ t: 'error', msg: e.message || 'Erro inesperado.' }); }
  });
  ws.on('close', () => detach(c));
  ws.on('error', () => {});
  ws.client = c;
});

// Conexões mortas caem em até 30 s; o relógio das salas anda a cada segundo.
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.client && ws.client.alive === false) { ws.terminate(); continue; }
    if (ws.client) ws.client.alive = false;
    try { ws.ping(); } catch {}
  }
}, 15000);
setInterval(() => {
  const now = Date.now();
  for (const entry of [...rooms.values()]) {
    try { run(entry, () => entry.room.tick(now)); } catch (e) { console.error('[tick]', entry.code, e); }
    if (!entry.conns.size && now - entry.lastActive > IDLE_ROOM_MS) { rooms.delete(entry.code); if (owner === entry) owner = null; log('sala apagada por inatividade', entry.code); }
  }
}, 1000);
setInterval(saveAll, 30000);

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { saveAll(); process.exit(0); });

loadAll();
server.listen(PORT, () => log(`Caos Entre Amigos em http://localhost:${PORT} (WebSocket em /ws)`));
