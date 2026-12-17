// Conexão com o servidor do jogo (WebSocket).
// O servidor guarda a sala e valida cada jogada; aqui só mandamos ações e recebemos
// a visão de cada um. Se a conexão cair, reconecta sozinho e volta pra mesma cadeira.
import * as store from './engine/store.js';
import { HTTP_URL, WS_URL } from './config.js';

const WAKE_MS = 3500;       // depois disso, avisa que o servidor está acordando
const WAKE_TEXT = 'Acordando o servidor. Na primeira partida do dia isso leva até um minuto…';
const GIVE_UP_MS = 150000;  // sem conseguir falar com o servidor por 2,5 min: desiste

let app = { onMessage() {}, onStatus() {} };
let ws = null;
let want = null;        // primeira mensagem a mandar quando abrir (create/join/resume)
let inRoom = false;     // já tem cadeira numa sala
let stopped = true;     // o jogador saiu ou cancelou: não reconectar
let tries = 0, retryT = null, pingT = null, wakeT = null, since = 0;
let pendingCreate = null;
let roleV = null;

export function init(handlers) { app = handlers; }
export const role = () => roleV;

// Começa a acordar o servidor do Render assim que a página abre.
export function warmUp() { fetch(HTTP_URL + '/health', { cache: 'no-store' }).catch(() => {}); }

export function send(msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
  else app.onMessage({ t: 'error', msg: 'Sem conexão com o servidor. Tentando de novo…' });
}

// Sair, cancelar ou ser removido: para de reconectar.
export function close() {
  stopped = true; inRoom = false; want = null; roleV = null;
  clearTimeout(retryT); clearTimeout(wakeT); clearInterval(pingT);
  if (pendingCreate) { pendingCreate.reject(new Error('Cancelado.')); pendingCreate = null; }
  if (ws) { const w = ws; ws = null; try { w.close(); } catch {} }
  app.onStatus(null);
}

function status(t) { app.onStatus(t); }

function connect() {
  if (stopped) return;
  clearTimeout(wakeT);
  const w = new WebSocket(WS_URL);
  ws = w;
  if (!since) since = Date.now();
  wakeT = setTimeout(() => {
    if (ws === w && w.readyState !== 1 && !inRoom) status(WAKE_TEXT);
  }, WAKE_MS);

  w.onopen = () => {
    if (ws !== w) return;
    clearTimeout(wakeT);
    tries = 0; since = 0;
    const s = store.session.get();
    if (inRoom && s) w.send(JSON.stringify({ t: 'resume', code: s.code, pid: s.pid, secret: s.secret }));
    else if (want) w.send(JSON.stringify(want));
    clearInterval(pingT);
    pingT = setInterval(() => { if (w.readyState === 1) w.send('{"t":"ping"}'); }, 20000);
  };

  w.onmessage = ev => {
    if (ws !== w) return;
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (m.t === 'pong') return;
    if (m.t === 'joined') {
      inRoom = true; want = null; roleV = m.host ? 'host' : 'guest';
      status(null);
      if (pendingCreate) { pendingCreate.resolve(); pendingCreate = null; }
    }
    if (m.t === 'record') return mergeRecord(m);
    if (m.t === 'not-found') {
      close();
      return app.onMessage({ t: 'error', msg: 'Sala não encontrada. Confira o código com quem criou a sala.' });
    }
    if (m.t === 'resume-failed' || m.t === 'closed' || m.t === 'kicked') { const keep = m; close(); return app.onMessage(keep); }
    if (m.t === 'replaced') { close(); return app.onMessage({ t: 'error', msg: 'Você abriu a sala em outra aba ou aparelho. Esta aqui foi desconectada.' }); }
    if (m.t === 'error' && !inRoom) {
      // erro antes de entrar (nome inválido, sala cheia…): não insiste
      const err = new Error(m.msg);
      if (pendingCreate) { pendingCreate.reject(err); pendingCreate = null; close(); return; }
      close();
    }
    app.onMessage(m);
  };

  w.onclose = () => {
    if (ws !== w) return;
    clearTimeout(wakeT); clearInterval(pingT);
    ws = null;
    if (stopped) return;
    if (since && Date.now() - since > GIVE_UP_MS && !inRoom) {
      const err = new Error('Não consegui falar com o servidor. Confira a internet e tente de novo.');
      if (pendingCreate) { pendingCreate.reject(err); pendingCreate = null; }
      close();
      return app.onMessage({ t: 'error', msg: err.message });
    }
    tries++;
    if (inRoom) status(tries > 3 ? 'Sem conexão com o servidor. Tentando de novo…' : 'Reconectando…');
    else if (Date.now() - since > WAKE_MS) status(WAKE_TEXT);
    retryT = setTimeout(connect, Math.min(5000, 600 * tries));
  };
  w.onerror = () => {};
}

function start(first, text, resuming) {
  close();
  stopped = false; want = first; since = 0; tries = 0; inRoom = !!resuming;
  status(text);
  connect();
}

// Mensagens começam com o que a Oficina deste aparelho tem: a sala usa essas cartas.
function myCards() {
  const d = store.data;
  return { customCards: d.customCards, overrides: d.overrides, packs: d.packs, disabledCats: d.disabledCats };
}

export function createRoom(name) {
  start({ t: 'create', name, db: myCards() }, 'Abrindo a sala…');
  return new Promise((resolve, reject) => { pendingCreate = { resolve, reject }; });
}

export function joinRoom(code, name) {
  start({ t: 'join', code: code.toUpperCase(), name }, 'Procurando a sala…');
}

export function resume() {
  const s = store.session.get();
  if (!s) return false;
  start(null, 'Voltando para a sala…', true);
  return true;
}

// Estatísticas da partida que você hospedou: somadas às deste aparelho.
function mergeRecord(m) {
  const d = store.data;
  for (const [k, s] of Object.entries(m.stats || {})) {
    const cur = d.stats[k] = d.stats[k] || { name: s.name, games: 0, wins: 0, points: 0, roundsWon: 0, judged: 0, lastPlayed: 0 };
    cur.name = s.name;
    for (const f of ['games', 'wins', 'points', 'roundsWon', 'judged']) cur[f] = (cur[f] || 0) + (s[f] || 0);
    cur.lastPlayed = Math.max(cur.lastPlayed || 0, s.lastPlayed || 0);
  }
  for (const [id, n] of Object.entries(m.cardWins || {})) d.cardWins[id] = (d.cardWins[id] || 0) + n;
  if (Array.isArray(m.matches) && m.matches.length) d.matches = [...m.matches, ...d.matches].slice(0, 80);
  store.flush();
}
