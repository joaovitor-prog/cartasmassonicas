// Testa as regras do jogo (o mesmo código que roda no navegador do anfitrião).
// Uso: npm test
import { Room } from '../public/js/engine/game.js';
import * as admin from '../public/js/engine/admin.js';

let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok    ' : '  FALHA ') + msg); if (!cond) fails++; };
const throws = (fn, part, msg) => { try { fn(); ok(false, msg + ' (não deu erro)'); } catch (e) { ok(e.message.includes(part), `${msg}: "${e.message}"`); } };

const room = new Room('TESTE');
const toasts = [];
room.onToast = m => toasts.push(m);
const names = ['Botura', 'Pedrão', 'Greg', 'Thiaz', 'João Vitor'];
const ps = names.map(n => room.addPlayer(n));
const [host] = ps;
const view = p => room.view(p.id);

console.log('\nLobby');
ok(room.hostId === host.id, 'quem cria é o anfitrião');
ok(room.addPlayer('Botura').name === 'Botura 2', 'nome repetido ganha número');
room.removePlayer(room.players[5].id);
throws(() => room.handle(ps[1].id, { t: 'start' }), 'anfitrião', 'só o anfitrião começa');
room.handle(ps[3].id, { t: 'prefs', veto: ['sexo'], protect: true });
room.handle(host.id, { t: 'settings', settings: { mode: 'caos', handSize: 7, target: 30, timer: 0 } });
ok(view(ps[2]).settings.mode === 'caos' && view(ps[2]).settings.handSize === 7, 'regras valem para todos');
ok(view(ps[1]).catalog && view(ps[1]).catalog.packs.length >= 2, 'convidados recebem os pacotes do anfitrião');

room.handle(host.id, { t: 'start' });
ok(room.phase === 'playing', 'partida começou');
ok(ps.every(p => view(p).me.hand.length === 7), 'mãos com 7 cartas');
const allHands = ps.flatMap(p => p.hand);
ok(!allHands.some(c => c.cat === 'sexo'), 'categoria vetada não aparece');
ok(!allHands.some(c => /thiaz/i.test(c.text)), 'jogador protegido não aparece nas cartas');

for (let n = 1; n <= 8; n++) {
  const r = room.round;
  const judge = room.player(r.judgeId);
  const pick = r.q.pick;
  console.log(`\nRodada ${r.n}, juiz ${judge.name}${r.event ? ', evento ' + r.event : ''}`);
  console.log(`  P: ${r.q.text}`);
  if (n === 1) throws(() => room.handle(judge.id, { t: 'play', cards: judge.hand.slice(0, pick).map(c => c.uid) }), 'Grão-Mestre não joga', 'juiz não joga');
  for (const p of ps) {
    if (p === judge) continue;
    const cards = p.hand.slice(0, pick).map(c => c.uid);
    if (n === 1 && p === ps.find(x => x !== judge)) throws(() => room.handle(p.id, { t: 'play', cards: ['inventada'] }), 'não está na sua mão', 'carta inventada recusada');
    room.handle(p.id, { t: 'play', cards });
    if (n === 1 && p === ps.find(x => x !== judge)) throws(() => room.handle(p.id, { t: 'play', cards }), 'já jogou', 'jogada duplicada recusada');
  }
  ok(room.phase === 'judging', 'todos jogaram, julgamento');
  const v = view(ps.find(p => p !== judge));
  if (n === 1) {
    ok(v.round.subs.every(s => s.cards === null && s.author === null), 'respostas ocultas e anônimas antes de virar');
    throws(() => room.handle(ps.find(p => p !== judge).id, { t: 'reveal', sub: '*' }), 'Só o Grão-Mestre', 'só o juiz revela');
    throws(() => room.handle(judge.id, { t: 'pick', sub: room.round.subs[0].id }), 'Revele', 'não escolhe antes de virar tudo');
  }
  room.handle(judge.id, { t: 'reveal', sub: '*' });
  const subs = view(judge).round.subs;
  ok(subs.every(s => s.revealed && s.cards && !s.author), 'cartas viradas, autoria ainda escondida');
  const win = subs[subs.length - 1];
  console.log(`  R: ${win.cards.join(' | ')}`);
  room.handle(judge.id, { t: 'pick', sub: win.id });
  ok(room.phase === 'result' && view(ps[0]).round.subs.find(s => s.id === win.id).author, `vencedor revelado: ${view(ps[0]).round.subs.find(s => s.id === win.id).author}`);
  if (n === 2) {
    console.log('\nQueda de conexão');
    const r2 = ps[2];
    room.setConnected(r2.id, false);
    ok(room.players.includes(r2) && r2.hand.length > 0, `${r2.name} caiu e manteve a cadeira e a mão`);
    room.setConnected(r2.id, true);
  }
  room.handle(judge.id, { t: 'next' });
}

console.log('\nJogador desconectado não trava a rodada');
{
  const r = room.round;
  const judge = room.player(r.judgeId);
  const off = ps.find(p => p !== judge);
  room.setConnected(off.id, false);
  for (const p of ps) if (p !== judge && p !== off) room.handle(p.id, { t: 'play', cards: p.hand.slice(0, r.q.pick).map(c => c.uid) });
  ok(room.phase === 'judging', 'rodada seguiu sem quem caiu');
  room.setConnected(off.id, true);
}

console.log('\nJuiz some por mais de 30 s');
{
  room.handle(room.player(room.round.judgeId).id, { t: 'reveal', sub: '*' });
  const judge = room.player(room.round.judgeId);
  const n = room.round.n;
  room.setConnected(judge.id, false);
  judge.lastSeen = Date.now() - 31000;
  room.tick(Date.now());
  ok(room.round.judgeId !== judge.id && room.phase === 'playing', `rodada ${n} anulada, novo juiz ${room.player(room.round.judgeId).name}`);
  room.setConnected(judge.id, true);
}

console.log('\nRelógio');
{
  room.settings.timer = 45;
  const r = room.round;
  r.deadline = Date.now() - 1;
  room.tick(Date.now());
  ok(room.phase === 'judging' && r.subs.some(s => s.auto), 'quem não jogou a tempo jogou no automático');
}

console.log('\nRenegar a mão e fim de jogo');
{
  room.handle(room.player(room.round.judgeId).id, { t: 'reveal', sub: '*' });
  room.handle(room.round.judgeId, { t: 'pick', sub: room.round.subs[0].id });
  room.handle(host.id, { t: 'next' });
  const p = ps.find(x => x.id !== room.round.judgeId);
  const before = p.hand.map(c => c.uid).join();
  room.handle(p.id, { t: 'mulligan' });
  ok(p.hand.map(c => c.uid).join() !== before && p.hand.length === 7, 'mão trocada');
  throws(() => room.handle(p.id, { t: 'mulligan' }), 'já renegou', 'só uma vez por partida');
  room.handle(host.id, { t: 'end' });
  ok(room.phase === 'over' && room.winnerId, 'partida encerrada com vencedor');
  ok(admin.stats().players.length === 5 && admin.stats().matches.length === 1, 'estatísticas gravadas');
  room.handle(host.id, { t: 'restart' });
  ok(room.phase === 'lobby' && ps.every(x => x.score === 0), 'reiniciada com placar zerado');
}

console.log('\nOficina');
{
  const before = admin.catalog().totals.a;
  const c = admin.createCard({ type: 'a', text: 'Uma carta de teste', cat: 'absurdo', i: 1 });
  ok(admin.catalog().totals.a === before + 1 && c.pack === 'casa', 'carta criada no pacote da casa');
  admin.deleteCard(c.id);
  const baseCard = admin.listCards().find(x => x.builtin && x.type === 'a');
  admin.updateCard(baseCard.id, { text: 'Texto editado' });
  ok(admin.listCards().find(x => x.id === baseCard.id).text === 'Texto editado', 'carta original editada');
  admin.updateCard(baseCard.id, { restore: true });
  ok(admin.listCards().find(x => x.id === baseCard.id).text === baseCard.text, 'carta original restaurada');
  const n = admin.importData([{ type: 'q', text: 'Pergunta importada ____.', cat: 'grupo', i: 2 }, { type: 'x' }], 'teste.json');
  ok(n === 1, 'importação ignora carta inválida');
  ok(admin.catalog().totals.q >= 150 && admin.catalog().totals.a >= 300, `banco: ${admin.catalog().totals.q} perguntas, ${admin.catalog().totals.a} respostas`);
}

console.log(fails ? `\n${fails} falha(s)\n` : '\nTudo certo.\n');
process.exit(fails ? 1 : 0);
