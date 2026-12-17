// Sobe o servidor de verdade e joga com vários clientes WebSocket.
// Uso: node test/server.test.mjs (também roda em npm test)
import { spawn } from 'child_process';
import WebSocket from 'ws';

const PORT = 3900 + Math.floor(Math.random() * 90);
const URL = `ws://localhost:${PORT}/ws`;
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ok    ' : '  FALHA ') + m); if (!c) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const srv = spawn(process.execPath, ['server/index.mjs'], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res, rej) => { srv.stdout.on('data', d => { if (String(d).includes('WebSocket')) res(); }); srv.on('exit', () => rej(new Error('servidor caiu'))); });

function client() {
  const c = { msgs: [], state: null };
  return new Promise(res => {
    const ws = new WebSocket(URL);
    c.ws = ws;
    c.send = m => ws.send(JSON.stringify(m));
    c.wait = async (pred, ms = 3000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) { const m = c.msgs.find(pred); if (m) return m; await sleep(20); }
      return null;
    };
    c.waitState = async (pred, ms = 3000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) { if (c.state && pred(c.state)) return c.state; await sleep(20); }
      return null;
    };
    ws.on('message', d => { const m = JSON.parse(d); c.msgs.push(m); if (m.t === 'state') c.state = m.state; });
    ws.on('open', () => res(c));
  });
}

try {
  const health = await fetch(`http://localhost:${PORT}/health`).then(r => r.json());
  ok(health.ok === true, 'servidor responde em /health');
  const page = await fetch(`http://localhost:${PORT}/`).then(r => r.text());
  ok(page.includes('Caos Entre Amigos'), 'servidor também entrega a página');

  console.log('\nSala');
  const host = await client();
  host.send({ t: 'create', name: 'Botura', db: { customCards: [{ id: 'cx1', type: 'q', text: 'Carta criada na Oficina: ____.', cat: 'grupo', i: 1, pack: 'base' }] } });
  const joined = await host.wait(m => m.t === 'joined');
  ok(joined && joined.host && /^[A-Z0-9]{5}$/.test(joined.code), 'criar sala devolve código e cadeira de anfitrião');
  const code = joined.code;

  const g1 = await client(), g2 = await client();
  g1.send({ t: 'join', code, name: 'Pedrão' });
  g2.send({ t: 'join', code, name: 'Greg' });
  const j1 = await g1.wait(m => m.t === 'joined');
  ok(j1 && !j1.host, 'convidado entra pelo código');
  await g2.wait(m => m.t === 'joined');
  ok(!!(await host.waitState(s => s.players.length === 3)), 'todo mundo vê os 3 na mesa');

  const lost = await client();
  lost.send({ t: 'join', code: 'ZZZZZ', name: 'X' });
  ok(!!(await lost.wait(m => m.t === 'not-found')), 'código errado avisa que a sala não existe');
  lost.send({ t: 'resume', code: 'ZZZZZ', pid: 'a', secret: 'b' });
  ok(!!(await lost.wait(m => m.t === 'resume-failed')), 'voltar para sala que não existe é recusado (sem loop)');

  g1.send({ t: 'start' });
  ok(!!(await g1.wait(m => m.t === 'error' && /anfitri/i.test(m.msg))), 'só o anfitrião começa');
  host.send({ t: 'settings', settings: { timer: 0 } });
  host.send({ t: 'start' });
  const st = await host.waitState(s => s.phase === 'playing');
  ok(!!st, 'partida começa');

  console.log('\nRodada');
  const all = [host, g1, g2];
  const judgeId = st.round.judgeId;
  const players = [];
  for (const c of all) { const s = await c.waitState(x => x.phase === 'playing'); if (s.me.id !== judgeId) players.push(c); }
  const judge = all.find(c => c.state.me.id === judgeId);
  for (const c of players) {
    const s = c.state;
    c.send({ t: 'play', cards: s.me.hand.slice(0, s.round.q.pick).map(x => x.uid) });
  }
  players[0].send({ t: 'play', cards: players[0].state.me.hand.slice(0, players[0].state.round.q.pick).map(x => x.uid) });
  ok(!!(await players[0].wait(m => m.t === 'error' && /já jogou/.test(m.msg))), 'jogada duplicada é recusada pelo servidor');
  const js = await judge.waitState(s => s.phase === 'judging' && s.round.subs);
  ok(!!js && js.round.subs.every(x => x.author === null), 'respostas chegam anônimas para o juiz');
  for (const sub of js.round.subs) judge.send({ t: 'reveal', sub: sub.id });
  const up = await judge.waitState(s => s.round.subs.every(x => x.revealed));
  judge.send({ t: 'pick', sub: up.round.subs[0].id });
  const res = await host.waitState(s => s.phase === 'result');
  ok(!!res && res.players.some(p => p.score === 1), 'vencedor da rodada ganha 1 ponto');

  console.log('\nQueda e volta');
  const seat = { code, pid: j1.pid, secret: j1.secret };
  const handBefore = g1.state.me.hand.map(c => c.uid).join();
  g1.ws.terminate();
  ok(!!(await host.waitState(s => s.players.some(p => p.id === seat.pid && !p.connected))), 'quem cai aparece offline');
  const back = await client();
  back.send({ t: 'resume', ...seat });
  ok(!!(await back.wait(m => m.t === 'joined' && m.pid === seat.pid)), 'volta pra mesma cadeira');
  const bs = await back.waitState(() => true);
  ok(bs.me.hand.map(c => c.uid).join() === handBefore, 'com a mesma mão');
  const thief = await client();
  thief.send({ t: 'resume', ...seat, secret: 'errado' });
  ok(!!(await thief.wait(m => m.t === 'resume-failed')), 'segredo errado não assume a cadeira de outro');

  console.log('\nAnfitrião sai e volta');
  const hostSeat = { code, pid: joined.pid, secret: joined.secret };
  host.ws.terminate();
  await sleep(300);
  const h2 = await client();
  h2.send({ t: 'resume', ...hostSeat });
  ok(!!(await h2.wait(m => m.t === 'joined' && m.host)), 'a sala continua sem o anfitrião e ele volta');

  console.log('\nFim e estatísticas');
  h2.send({ t: 'end' });
  ok(!!(await h2.waitState(s => s.phase === 'over')), 'anfitrião encerra a partida');
  const rec = await h2.wait(m => m.t === 'record');
  ok(!!rec && rec.matches.length === 1 && Object.keys(rec.stats).length === 3, 'estatísticas vão para o aparelho de quem hospeda');

  h2.send({ t: 'leave' });
  ok(!!(await back.wait(m => m.t === 'closed')), 'encerrar a sala avisa todo mundo');
  back.send({ t: 'resume', ...seat });
  ok(!!(await back.wait(m => m.t === 'resume-failed')), 'sala encerrada não volta');

  for (const c of [g2, back, thief, lost, h2]) c.ws.close();
} catch (e) {
  console.error(e); fails++;
} finally {
  srv.kill();
}

console.log(fails ? `\n${fails} falha(s).` : '\nServidor: tudo certo.');
process.exit(fails ? 1 : 0);
