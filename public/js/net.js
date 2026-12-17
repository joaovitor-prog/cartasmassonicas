// Conexão peer-to-peer (WebRTC via PeerJS).
// Quem cria a sala vira o anfitrião: o navegador dele roda as regras (engine/game.js)
// e os convidados se conectam direto nele. O servidor público do PeerJS só apresenta
// os aparelhos um ao outro; as jogadas não passam por ele.
import { Room } from './engine/game.js';
import * as store from './engine/store.js';
import { ICE_SERVERS, PEER_SERVER } from './config.js';

const PREFIX = 'caosmassonico-';
const CODE_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PEER_OPTS = { debug: 1, ...PEER_SERVER, config: { iceServers: ICE_SERVERS } };
const DEAD_MS = 20000;

let app = { onMessage() {}, onStatus() {} };
let current = null; // { role, send, close }

export function init(handlers) { app = handlers; }
export const role = () => (current ? current.role : null);
export function send(msg) {
  if (!current) return app.onMessage({ t: 'error', msg: 'Você não está numa sala.' });
  current.send(msg);
}
export function close() { if (current) current.close(); current = null; }

function newCode() {
  let c = '';
  for (let i = 0; i < 5; i++) c += CODE_ALPHA[store.randomInt(CODE_ALPHA.length)];
  return c;
}

function needPeer() {
  if (!globalThis.Peer) throw new Error('Não deu pra carregar o PeerJS. Confira a internet e recarregue a página.');
}

// ============================================================== ANFITRIÃO
class Hub {
  constructor(peer, room) {
    this.peer = peer;
    this.room = room;
    this.conns = new Set();
    this.local = null;
    let pending = false;
    room.onChange = () => {
      if (pending) return;
      pending = true;
      setTimeout(() => { pending = false; if (this.closed) return; this.broadcast(); this.persist(); }, 0);
    };
    room.onToast = msg => { for (const c of this.conns) c.send({ t: 'toast', msg }); };
    room.onKick = pid => {
      for (const c of [...this.conns]) if (c.pid === pid) { c.send({ t: 'kicked' }); setTimeout(() => c.drop(), 300); }
    };
    room.onClose = () => this.shutdown();
    peer.on('connection', dc => this.accept(dc));
    peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => { try { peer.reconnect(); } catch {} }, 1500); });
    peer.on('error', e => console.warn('[hub]', e.type, e.message));
    this.timer = setInterval(() => this.tick(), 1000);
    this.wake();
    document.addEventListener('visibilitychange', this.onVis = () => { if (!document.hidden) this.wake(); });
    window.addEventListener('pagehide', this.onHide = () => store.saveRoom(room.code, room.toJSON()));
  }

  async wake() {
    try { this.lock = await navigator.wakeLock.request('screen'); } catch {}
  }

  persist() {
    clearTimeout(this.pt);
    this.pt = setTimeout(() => store.saveRoom(this.room.code, this.room.toJSON()), 500);
  }

  broadcast() {
    for (const c of this.conns) if (c.pid) c.send({ t: 'state', state: this.room.view(c.pid) });
  }

  tick() {
    const now = Date.now();
    for (const c of [...this.conns]) if (!c.isLocal && now - c.lastMsg > DEAD_MS) c.drop();
    try { this.room.tick(now); } catch (e) { console.error('[tick]', e); }
  }

  attach(c, player) {
    for (const o of this.conns) if (o !== c && o.pid === player.id) o.drop(true);
    c.pid = player.id;
    this.room.setConnected(player.id, true);
    c.send({ t: 'joined', code: this.room.code, pid: player.id, secret: player.secret, host: player.id === this.room.hostId });
    this.room.onChange();
  }

  detach(c) {
    if (!this.conns.has(c)) return;
    this.conns.delete(c);
    if (c.pid && ![...this.conns].some(o => o.pid === c.pid)) this.room.setConnected(c.pid, false);
  }

  handle(c, msg) {
    c.lastMsg = Date.now();
    if (!msg || typeof msg.t !== 'string') return;
    const now = Date.now();
    c.bucket = Math.min(30, c.bucket + (now - c.bucketAt) / 100);
    c.bucketAt = now;
    if (c.bucket < 1) return c.send({ t: 'error', msg: 'Calma. Muitas ações seguidas.' });
    c.bucket--;
    try {
      if (msg.t === 'ping') return c.send({ t: 'pong' });
      if (msg.t === 'resume') {
        const p = this.room.player(String(msg.pid || ''));
        if (!p || !msg.secret || p.secret !== msg.secret || String(msg.code || '').toUpperCase() !== this.room.code) return c.send({ t: 'resume-failed' });
        return this.attach(c, p);
      }
      if (msg.t === 'join') {
        if (c.pid) throw new Error('Você já está na sala.');
        const p = this.room.addPlayer(msg.name);
        this.room.onToast(`${p.name} entrou na loja.`);
        return this.attach(c, p);
      }
      if (!c.pid) throw new Error('Entre na sala primeiro.');
      this.room.handle(c.pid, msg);
      if (msg.t === 'leave') c.drop();
    } catch (e) {
      c.send({ t: 'error', msg: e.message || 'Erro inesperado.' });
    }
  }

  accept(dc) {
    const c = {
      dc, pid: null, isLocal: false, lastMsg: Date.now(), bucket: 30, bucketAt: Date.now(),
      send: m => { if (dc.open) try { dc.send(m); } catch {} },
      drop: () => { this.detach(c); try { dc.close(); } catch {} },
    };
    this.conns.add(c);
    dc.on('data', m => this.handle(c, m));
    dc.on('close', () => this.detach(c));
    dc.on('error', () => this.detach(c));
  }

  addLocal(onMessage) {
    const c = { isLocal: true, pid: null, lastMsg: Date.now(), bucket: 30, bucketAt: Date.now(), send: m => setTimeout(() => onMessage(m), 0), drop: () => {} };
    this.conns.add(c);
    this.local = c;
    return c;
  }

  shutdown() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.pt);
    this.room.onChange = () => {};
    for (const c of this.conns) if (!c.isLocal) c.send({ t: 'closed' });
    clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.onVis);
    window.removeEventListener('pagehide', this.onHide);
    try { this.lock && this.lock.release(); } catch {}
    store.dropRoom(this.room.code);
    setTimeout(() => { try { this.peer.destroy(); } catch {} }, 500);
    if (this.local) this.local.send({ t: 'closed', self: true });
  }
}

function openPeer(id) {
  return new Promise((resolve, reject) => {
    needPeer();
    const peer = new globalThis.Peer(id, PEER_OPTS);
    const fail = e => { peer.off('open', ok); try { peer.destroy(); } catch {} reject(e); };
    const ok = () => { peer.off('error', fail); resolve(peer); };
    peer.once('open', ok);
    peer.once('error', fail);
  });
}

function hostLink(hub) {
  const local = hub.addLocal(app.onMessage);
  current = {
    role: 'host',
    send: m => hub.handle(local, m),
    close: () => {},
  };
  return local;
}

export async function createRoom(name) {
  app.onStatus('Abrindo a sala…');
  let peer, code;
  for (let attempt = 0; attempt < 5; attempt++) {
    code = newCode();
    try { peer = await openPeer(PREFIX + code); break; } catch (e) { if (e.type !== 'unavailable-id') { app.onStatus(null); throw friendly(e); } }
  }
  if (!peer) { app.onStatus(null); throw new Error('Não consegui reservar um código de sala. Tente de novo.'); }
  const room = new Room(code);
  const hub = new Hub(peer, room);
  const local = hostLink(hub);
  const p = room.addPlayer(name);
  hub.attach(local, p);
  app.onStatus(null);
}

// Anfitrião voltando depois de um F5 ou de fechar a aba.
async function resumeHost(s) {
  const snap = store.loadRoom(s.code);
  if (!snap) throw new Error('Essa sala não está mais salva neste aparelho.');
  app.onStatus('Recuperando a sala…');
  let peer = null;
  for (let attempt = 0; attempt < 12 && !peer; attempt++) {
    try { peer = await openPeer(PREFIX + s.code); } catch (e) {
      if (e.type !== 'unavailable-id') { app.onStatus(null); throw friendly(e); }
      await new Promise(r => setTimeout(r, 2500)); // o servidor ainda guarda o id da aba anterior
    }
  }
  if (!peer) { app.onStatus(null); throw new Error('A sala parece estar aberta em outra aba ou aparelho.'); }
  const room = new Room(snap.code, snap);
  const now = Date.now();
  for (const p of room.players) { p.connected = false; p.lastSeen = now; }
  if (room.round && room.round.deadline) room.round.deadline = Math.max(room.round.deadline, now + 45000);
  if (room.round && room.round.resultUntil) room.round.resultUntil = now + 5000;
  const hub = new Hub(peer, room);
  const local = hostLink(hub);
  hub.handle(local, { t: 'resume', code: s.code, pid: s.pid, secret: s.secret });
  app.onStatus(null);
}

// ============================================================== CONVIDADO
function guestLink(code, first) {
  let peer = null, dc = null, closed = false, pingT = null, retryT = null, everOpen = false, tries = 0;

  const status = t => app.onStatus(t);
  const cleanup = () => { clearInterval(pingT); clearTimeout(retryT); };

  const connect = () => {
    if (closed) return;
    if (!peer || peer.destroyed) return start();
    if (peer.disconnected) { try { peer.reconnect(); } catch {} retryT = setTimeout(connect, 2000); return; }
    dc = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
    const thisDc = dc;
    const openTimeout = setTimeout(() => { if (!thisDc.open) { try { thisDc.close(); } catch {} retry(); } }, 12000);
    dc.on('open', () => {
      clearTimeout(openTimeout);
      everOpen = true; tries = 0;
      status(null);
      const s = store.session.get();
      if (s && s.code === code && s.role === 'guest') thisDc.send({ t: 'resume', code, pid: s.pid, secret: s.secret });
      else if (first) thisDc.send(first);
      first = null;
      clearInterval(pingT);
      pingT = setInterval(() => { if (thisDc.open) thisDc.send({ t: 'ping' }); }, 5000);
    });
    dc.on('data', m => {
      if (m && m.t === 'pong') return;
      if (m && m.t === 'closed') { closed = true; cleanup(); try { peer.destroy(); } catch {} }
      app.onMessage(m);
    });
    dc.on('close', () => { clearTimeout(openTimeout); if (thisDc === dc) retry(); });
    dc.on('error', () => {});
  };

  const retry = () => {
    if (closed) return;
    clearInterval(pingT);
    tries++;
    status(tries > 3 ? 'O anfitrião está offline. Tentando reconectar…' : 'Reconectando…');
    clearTimeout(retryT);
    retryT = setTimeout(connect, Math.min(6000, 1000 * tries));
  };

  const start = () => {
    needPeer();
    peer = new globalThis.Peer(undefined, PEER_OPTS);
    peer.on('open', connect);
    peer.on('disconnected', () => { if (!closed) setTimeout(() => { try { peer.reconnect(); } catch {} }, 1500); });
    peer.on('error', e => {
      if (e.type === 'peer-unavailable') {
        if (!everOpen && first) {
          closed = true; cleanup(); status(null);
          try { peer.destroy(); } catch {}
          current = null;
          return app.onMessage({ t: 'error', msg: 'Sala não encontrada. Confira o código ou peça pro anfitrião abrir o jogo.' });
        }
        return retry();
      }
      if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) return retry();
      console.warn('[peer]', e.type, e.message);
    });
  };

  status(first ? 'Procurando a sala…' : 'Reconectando…');
  start();
  current = {
    role: 'guest',
    send: m => { if (dc && dc.open) dc.send(m); else app.onMessage({ t: 'error', msg: 'Sem conexão com o anfitrião. Tentando de novo…' }); },
    close: () => { closed = true; cleanup(); try { peer.destroy(); } catch {} status(null); },
  };
}

export function joinRoom(code, name) {
  close();
  guestLink(code.toUpperCase(), { t: 'join', code: code.toUpperCase(), name });
}

export async function resume() {
  const s = store.session.get();
  if (!s) return false;
  close();
  if (s.role === 'host') {
    try { await resumeHost(s); } catch (e) { store.session.clear(); app.onMessage({ t: 'error', msg: e.message }); return false; }
  } else guestLink(s.code, null);
  return true;
}

function friendly(e) {
  const map = {
    'browser-incompatible': 'Este navegador não suporta o jogo. Use Chrome, Safari ou Firefox atualizados.',
    network: 'Sem conexão com o servidor de apresentação. Confira a internet.',
    'server-error': 'O servidor de apresentação não respondeu. Tente de novo em alguns segundos.',
  };
  return new Error(map[e.type] || e.message || 'Falha na conexão.');
}
