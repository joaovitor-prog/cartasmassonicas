// Regras do jogo. Roda no navegador do anfitrião, que é a única fonte da verdade:
// toda jogada dos convidados é validada aqui antes de valer.
import * as deck from './deck.js';
import { data as dbData, save as dbSave, randomInt, token, uid, shuffle } from './store.js';
const db = { get data() { return dbData; }, save: dbSave };

const MAX_PLAYERS = 15;
const MIN_PLAYERS = 3;
const GHOST = 'ghost';
const RESULT_MS = 9000;          // tempo mostrando o vencedor antes da próxima rodada
const JUDGE_GRACE_MS = 30000;    // juiz desconectado por mais que isso: rodada anulada
const LOBBY_DROP_MS = 120000;    // desconectado no lobby: sai da sala

const MODES = {
  classico: { name: 'Clássico', minI: 1, maxI: 2, events: false, ghost: false, personal: 0.25 },
  caos: { name: 'Caos', minI: 1, maxI: 3, events: true, ghost: true, personal: 0.3 },
  exposed: { name: 'Exposed', minI: 1, maxI: 3, events: false, ghost: false, personal: 0.8 },
  sem_misericordia: { name: 'Sem Misericórdia', minI: 2, maxI: 3, events: true, ghost: false, personal: 0.45 },
  personalizado: { name: 'Personalizado' },
};

const EVENTS = {
  dobro: { name: 'Rodada dobrada', desc: 'Quem vencer leva 2 pontos.' },
  troca: { name: 'Troca de mãos', desc: 'Todo mundo passou a mão pro jogador ao lado.' },
  fantasma: { name: 'O Fantasma joga', desc: 'O Fantasma do Masson colocou uma carta na mesa.' },
  dedoduro: { name: 'Dedo-duro', desc: 'Depois da escolha, todas as autorias serão reveladas.' },
  roleta: { name: 'Roleta do Grão-Mestre', desc: 'O juiz desta rodada foi sorteado.' },
};

const clampInt = (v, lo, hi, d) => { v = parseInt(v, 10); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
const cleanName = n => String(n || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);

function defaultSettings() {
  return {
    mode: 'classico', handSize: 8, target: 7, timer: 90,
    packs: db.data.packs.filter(p => p.enabled !== false).map(p => p.id), cats: deck.CAT_IDS.slice(),
    minI: 1, maxI: 2, events: false, ghost: false, personal: 0.25,
  };
}

function sanitizeSettings(input, prev) {
  const s = { ...prev };
  if (!input || typeof input !== 'object') return s;
  if (MODES[input.mode]) s.mode = input.mode;
  if ('handSize' in input) s.handSize = clampInt(input.handSize, 4, 12, s.handSize);
  if ('target' in input) s.target = clampInt(input.target, 3, 20, s.target);
  if ('timer' in input) s.timer = [0, 45, 60, 90, 120, 180].includes(+input.timer) ? +input.timer : s.timer;
  if (Array.isArray(input.packs)) s.packs = input.packs.filter(p => db.data.packs.some(x => x.id === p)).slice(0, 30);
  if (Array.isArray(input.cats)) s.cats = input.cats.filter(c => deck.CAT_IDS.includes(c));
  if ('minI' in input) s.minI = clampInt(input.minI, 1, 3, s.minI);
  if ('maxI' in input) s.maxI = clampInt(input.maxI, 1, 3, s.maxI);
  if (s.minI > s.maxI) [s.minI, s.maxI] = [s.maxI, s.minI];
  if ('events' in input) s.events = !!input.events;
  if ('ghost' in input) s.ghost = !!input.ghost;
  if ('personal' in input) s.personal = Math.max(0, Math.min(1, Number(input.personal) || 0));
  if (s.mode !== 'personalizado') {
    const m = MODES[s.mode];
    Object.assign(s, { minI: m.minI, maxI: m.maxI, events: m.events, ghost: m.ghost, personal: m.personal });
    s.cats = deck.CAT_IDS.slice();
  }
  if (!s.packs.length) s.packs = ['base'];
  return s;
}

class Room {
  constructor(code, data) {
    this.code = code;
    this.sockets = new Map(); // pid -> Set<ws> (não persiste)
    this.onChange = () => {};
    this.onToast = () => {};
    this.onKick = () => {};
    this.onClose = () => {};
    Object.assign(this, {
      createdAt: Date.now(), lastActive: Date.now(), hostId: null, phase: 'lobby',
      settings: defaultSettings(), players: [], judgeId: null, round: null,
      piles: null, history: [], ghostScore: 0, gameNo: 0, winnerId: null,
    }, data || {});
  }

  // ------------------------------------------------------------ persistência
  toJSON() {
    const { sockets, onChange, onToast, onKick, onClose, ...rest } = this;
    return rest;
  }

  // ------------------------------------------------------------ jogadores
  player(pid) { return this.players.find(p => p.id === pid); }
  connected() { return this.players.filter(p => p.connected); }

  addPlayer(rawName) {
    if (this.players.length >= MAX_PLAYERS) throw new Error('A sala está cheia (15 jogadores).');
    let name = cleanName(rawName);
    if (!name) throw new Error('Escolha um nome para entrar.');
    const taken = n => this.players.some(p => deck.norm(p.name) === deck.norm(n));
    if (taken(name)) {
      let k = 2;
      while (taken(`${name} ${k}`)) k++;
      name = `${name} ${k}`.slice(0, 22);
    }
    const p = {
      id: uid(), secret: token(18), name,
      score: 0, connected: true, hand: [], prefs: { veto: [], protect: false },
      mulligan: true, joinedAt: Date.now(), lastSeen: Date.now(), roundsWon: 0, judged: 0,
    };
    this.players.push(p);
    if (!this.hostId) this.hostId = p.id;
    if (this.phase !== 'lobby' && this.phase !== 'over') this.deal(p);
    this.touch();
    return p;
  }

  removePlayer(pid, why) {
    const p = this.player(pid);
    if (!p) return;
    this.players = this.players.filter(x => x.id !== pid);
    if (this.piles) this.piles.aDiscard.push(...p.hand.map(c => c.id));
    if (this.round) {
      const sub = this.round.subs.find(s => s.pid === pid);
      if (sub && this.phase === 'playing') this.round.subs = this.round.subs.filter(s => s !== sub);
    }
    this.onToast(`${p.name} ${why || 'saiu da sala'}.`);
    this.onKick(pid);
    if (this.round && this.round.judgeId === pid && ['playing', 'judging'].includes(this.phase)) this.cancelRound('O Grão-Mestre saiu. Rodada anulada.');
    if (this.phase !== 'lobby' && this.phase !== 'over' && this.players.length < 2) this.endGame();
    this.check();
    this.touch();
  }

  setConnected(pid, on) {
    const p = this.player(pid);
    if (!p) return;
    if (p.connected !== on) {
      p.connected = on;
      p.lastSeen = Date.now();
      this.touch();
    }
  }

  touch() { this.lastActive = Date.now(); this.onChange(); }

  // ------------------------------------------------------------ cartas
  buildPiles() {
    const pools = deck.buildPools(this.settings, this.players);
    const qP = shuffle(pools.q.filter(id => pools.personal.has(id)));
    const qG = shuffle(pools.q.filter(id => !pools.personal.has(id)));
    const aP = shuffle(pools.a.filter(id => pools.personal.has(id)));
    const aG = shuffle(pools.a.filter(id => !pools.personal.has(id)));
    this.piles = { qP, qG, aP, aG, qDiscard: [], aDiscard: [], cats: pools.cats };
    return pools;
  }

  names() { return this.players.filter(p => !p.prefs.protect).map(p => p.name); }

  drawFrom(kind) {
    const pl = this.piles;
    const share = kind === 'q' ? this.settings.personal : this.settings.personal * 0.6;
    const P = kind === 'q' ? pl.qP : pl.aP;
    const G = kind === 'q' ? pl.qG : pl.aG;
    const usePersonal = P.length && (!G.length || Math.random() < share);
    let id = (usePersonal ? P : G).pop();
    if (!id) {
      // monte vazio: embaralha o descarte de volta
      const disc = kind === 'q' ? pl.qDiscard : pl.aDiscard;
      if (!disc.length) return null;
      const map = deck.byId();
      for (const d of shuffle(disc.splice(0))) (map.get(d) && map.get(d).personal ? P : G).push(d);
      id = (P.length && Math.random() < share ? P : G).pop() || P.pop();
    }
    const c = deck.byId().get(id);
    if (!c) return this.drawFrom(kind);
    return { uid: uid(), id: c.id, text: deck.fill(c.text, this.names()), pick: c.pick, cat: c.cat, i: c.i };
  }

  deal(p) {
    while (p.hand.length < this.settings.handSize) {
      const c = this.drawFrom('a');
      if (!c) break;
      p.hand.push(c);
    }
  }

  // ------------------------------------------------------------ fluxo
  start() {
    if (this.players.length < MIN_PLAYERS) throw new Error(`São precisos pelo menos ${MIN_PLAYERS} jogadores.`);
    const pools = this.buildPiles();
    const need = this.players.length * this.settings.handSize + 15;
    if (pools.q.length < 10) throw new Error(`Só ${pools.q.length} perguntas passam pelos filtros. Libere mais categorias ou intensidades.`);
    if (pools.a.length < need) throw new Error(`Faltam respostas: ${pools.a.length} disponíveis, ${need} necessárias. Libere mais categorias, intensidades ou diminua a mão.`);
    this.gameNo++;
    this.history = [];
    this.ghostScore = 0;
    this.winnerId = null;
    this.startedAt = Date.now();
    for (const p of this.players) Object.assign(p, { score: 0, hand: [], mulligan: true, roundsWon: 0, judged: 0 });
    for (const p of this.players) this.deal(p);
    this.judgeId = null;
    this.newRound();
  }

  nextJudge(random) {
    const pool = this.players.filter(p => p.connected);
    if (!pool.length) return this.players[0];
    if (random) return pool[randomInt(pool.length)];
    const idx = this.players.findIndex(p => p.id === this.judgeId);
    for (let k = 1; k <= this.players.length; k++) {
      const p = this.players[(idx + k + this.players.length) % this.players.length];
      if (p.connected) return p;
    }
    return pool[0];
  }

  newRound() {
    let event = null;
    if (this.settings.events && this.history.length > 0 && Math.random() < 0.4) {
      const keys = Object.keys(EVENTS).filter(k => !(k === 'fantasma' && this.settings.ghost));
      event = keys[randomInt(keys.length)];
    }
    const judge = this.nextJudge(event === 'roleta');
    this.judgeId = judge.id;
    judge.judged++;
    if (this.round && this.round.q) this.piles.qDiscard.push(this.round.q.id);
    const q = this.drawFrom('q');
    if (!q) return this.endGame();

    if (event === 'troca') {
      const hands = this.players.map(p => p.hand);
      this.players.forEach((p, i) => { p.hand = hands[(i + hands.length - 1) % hands.length]; });
    }
    for (const p of this.players) this.deal(p);

    this.round = {
      n: this.history.length + 1, judgeId: judge.id, q, event, subs: [],
      eligible: this.players.filter(p => p.id !== judge.id).map(p => p.id),
      deadline: this.settings.timer ? Date.now() + this.settings.timer * 1000 : null,
      startedAt: Date.now(), winnerSub: null, revealOrder: [],
    };
    if (this.settings.ghost || event === 'fantasma') this.ghostPlay();
    this.phase = 'playing';
    this.touch();
  }

  ghostPlay() {
    const cards = [];
    for (let k = 0; k < this.round.q.pick; k++) { const c = this.drawFrom('a'); if (c) cards.push(c); }
    if (cards.length === this.round.q.pick) this.round.subs.push({ id: uid(), pid: GHOST, cards, auto: false });
  }

  submit(pid, uids, auto) {
    const r = this.round;
    if (this.phase !== 'playing' || !r) throw new Error('Não é hora de jogar cartas.');
    if (pid === r.judgeId) throw new Error('O Grão-Mestre não joga cartas nesta rodada.');
    if (!r.eligible.includes(pid)) throw new Error('Você entrou no meio da rodada. Joga na próxima.');
    if (r.subs.some(s => s.pid === pid)) throw new Error('Você já jogou nesta rodada.');
    const p = this.player(pid);
    if (!Array.isArray(uids) || uids.length !== r.q.pick || new Set(uids).size !== uids.length) throw new Error(`Escolha exatamente ${r.q.pick} carta(s).`);
    const cards = uids.map(u => p.hand.find(c => c.uid === u));
    if (cards.some(c => !c)) throw new Error('Essa carta não está na sua mão.');
    p.hand = p.hand.filter(c => !uids.includes(c.uid));
    r.subs.push({ id: uid(), pid, cards, auto: !!auto });
    this.check();
    this.touch();
  }

  // Avança a rodada quando todo mundo conectado já jogou.
  check() {
    const r = this.round;
    if (!r || this.phase !== 'playing') return;
    const waiting = r.eligible.filter(id => { const p = this.player(id); return p && p.connected && !r.subs.some(s => s.pid === id); });
    const humanSubs = r.subs.filter(s => s.pid !== GHOST).length;
    if (!waiting.length && humanSubs >= 1) this.toJudging();
  }

  toJudging() {
    const r = this.round;
    shuffle(r.subs);
    r.revealed = [];
    r.judgingAt = Date.now();
    r.deadline = this.settings.timer ? Date.now() + Math.max(60, this.settings.timer) * 1000 + r.subs.length * 4000 : null;
    this.phase = 'judging';
    this.touch();
  }

  reveal(pid, subId) {
    const r = this.round;
    if (this.phase !== 'judging' || pid !== r.judgeId) throw new Error('Só o Grão-Mestre revela as cartas.');
    const ids = subId === '*' ? r.subs.map(s => s.id) : [subId];
    for (const id of ids) if (r.subs.some(s => s.id === id) && !r.revealed.includes(id)) r.revealed.push(id);
    this.touch();
  }

  pick(pid, subId, auto) {
    const r = this.round;
    if (this.phase !== 'judging') throw new Error('Não é hora de escolher.');
    if (!auto && pid !== r.judgeId) throw new Error('Só o Grão-Mestre escolhe.');
    if (!auto && r.revealed.length < r.subs.length) throw new Error('Revele todas as cartas antes de escolher.');
    const sub = r.subs.find(s => s.id === subId);
    if (!sub) throw new Error('Essa resposta não existe.');
    const pts = r.event === 'dobro' ? 2 : 1;
    r.winnerSub = sub.id;
    r.points = pts;
    r.autoPick = !!auto;
    let winnerName;
    if (sub.pid === GHOST) { this.ghostScore += pts; winnerName = 'O Fantasma'; }
    else {
      const w = this.player(sub.pid);
      if (w) { w.score += pts; w.roundsWon++; winnerName = w.name; }
    }
    const judge = this.player(r.judgeId);
    this.history.push({
      n: r.n, q: r.q.text, pick: r.q.pick, answer: sub.cards.map(c => c.text),
      winner: winnerName || '—', winnerId: sub.pid, judge: judge ? judge.name : '—', event: r.event, points: pts, auto: !!auto,
    });
    for (const c of sub.cards) db.data.cardWins[c.id] = (db.data.cardWins[c.id] || 0) + 1;
    db.save();
    // descarta cartas jogadas
    for (const s of r.subs) this.piles.aDiscard.push(...s.cards.map(c => c.id));
    this.phase = 'result';
    r.resultUntil = Date.now() + RESULT_MS;
    this.touch();
  }

  cancelRound(msg) {
    const r = this.round;
    if (!r) return;
    for (const s of r.subs) {
      const p = this.player(s.pid);
      if (p) p.hand.push(...s.cards); else if (this.piles) this.piles.aDiscard.push(...s.cards.map(c => c.id));
    }
    r.subs = [];
    this.onToast(msg);
    this.newRound();
  }

  afterResult() {
    const leader = [...this.players].sort((a, b) => b.score - a.score)[0];
    if (this.ghostScore >= this.settings.target) return this.endGame(GHOST);
    if (leader && leader.score >= this.settings.target) return this.endGame(leader.id);
    if (this.connected().length < 2) { this.phase = 'paused'; return this.touch(); }
    this.newRound();
  }

  endGame(winnerId) {
    this.phase = 'over';
    this.winnerId = winnerId || null;
    this.round = null;
    recordMatch(this);
    this.touch();
  }

  restart() {
    for (const p of this.players) Object.assign(p, { score: 0, hand: [], mulligan: true });
    this.phase = 'lobby';
    this.round = null;
    this.history = [];
    this.ghostScore = 0;
    this.winnerId = null;
    this.piles = null;
    this.touch();
  }

  mulligan(pid) {
    const p = this.player(pid);
    if (!['playing', 'judging', 'result'].includes(this.phase)) throw new Error('Só dá pra renegar a mão durante a partida.');
    if (!p.mulligan) throw new Error('Você já renegou a mão nesta partida.');
    if (this.phase === 'playing' && this.round.subs.some(s => s.pid === pid)) throw new Error('Você já jogou nesta rodada. Espere a próxima.');
    this.piles.aDiscard.push(...p.hand.map(c => c.id));
    p.hand = [];
    p.mulligan = false;
    this.deal(p);
    this.onToast(`${p.name} renegou a própria mão e pegou cartas novas.`);
    this.touch();
  }

  // ------------------------------------------------------------ relógio
  tick(now) {
    const r = this.round;
    if (this.phase === 'lobby') {
      for (const p of [...this.players]) if (!p.connected && now - p.lastSeen > LOBBY_DROP_MS) this.removePlayer(p.id, 'caiu e saiu da sala');
      return;
    }
    if (this.phase === 'paused') {
      if (this.connected().length >= 2) this.newRound();
      return;
    }
    if (!r) return;
    const judge = this.player(r.judgeId);
    if ((this.phase === 'playing' || this.phase === 'judging') && (!judge || (!judge.connected && now - judge.lastSeen > JUDGE_GRACE_MS))) {
      return this.cancelRound('O Grão-Mestre sumiu. Rodada anulada, as cartas voltaram pra mão.');
    }
    if (this.phase === 'playing' && r.deadline && now > r.deadline) {
      // o destino joga por quem estiver conectado e não jogou
      for (const id of r.eligible) {
        const p = this.player(id);
        if (!p || !p.connected || r.subs.some(s => s.pid === id) || p.hand.length < r.q.pick) continue;
        const choice = shuffle(p.hand.slice()).slice(0, r.q.pick).map(c => c.uid);
        try { this.submit(id, choice, true); } catch {}
      }
      if (this.phase === 'playing') {
        if (r.subs.filter(s => s.pid !== GHOST).length) this.toJudging();
        else this.cancelRound('Ninguém jogou. Rodada anulada.');
      }
      return;
    }
    if (this.phase === 'playing') this.check();
    if (this.phase === 'judging' && r.deadline && now > r.deadline && r.subs.length) {
      r.revealed = r.subs.map(s => s.id);
      this.onToast('O Grão-Mestre demorou demais. O destino escolheu.');
      return this.pick(null, r.subs[randomInt(r.subs.length)].id, true);
    }
    if (this.phase === 'result' && now > r.resultUntil) this.afterResult();
  }

  // ------------------------------------------------------------ ações
  handle(pid, msg) {
    const p = this.player(pid);
    if (!p) throw new Error('Você não está nesta sala.');
    const isHost = pid === this.hostId;
    const hostOnly = () => { if (!isHost) throw new Error('Só o anfitrião pode fazer isso.'); };
    p.lastSeen = Date.now();
    switch (msg.t) {
      case 'settings':
        hostOnly();
        if (this.phase !== 'lobby' && this.phase !== 'over') throw new Error('As regras só mudam no lobby.');
        this.settings = sanitizeSettings(msg.settings, this.settings);
        return this.touch();
      case 'prefs': {
        const veto = Array.isArray(msg.veto) ? msg.veto.filter(c => deck.CAT_IDS.includes(c)) : p.prefs.veto;
        p.prefs = { veto, protect: !!msg.protect };
        if (this.phase === 'lobby') return this.touch();
        // durante a partida, refaz os montes respeitando as novas restrições
        if (this.piles) {
          const pools = deck.buildPools(this.settings, this.players);
          const okA = new Set(pools.a);
          const okQ = new Set(pools.q);
          for (const k of ['qP', 'qG']) this.piles[k] = this.piles[k].filter(id => okQ.has(id));
          for (const k of ['aP', 'aG']) this.piles[k] = this.piles[k].filter(id => okA.has(id));
          this.piles.qDiscard = this.piles.qDiscard.filter(id => okQ.has(id));
          this.piles.aDiscard = this.piles.aDiscard.filter(id => okA.has(id));
          for (const pl of this.players) { pl.hand = pl.hand.filter(c => okA.has(c.id)); this.deal(pl); }
        }
        this.onToast('Alguém ajustou os próprios limites. As próximas cartas já respeitam isso.');
        return this.touch();
      }
      case 'start':
        hostOnly();
        if (this.phase !== 'lobby' && this.phase !== 'over') throw new Error('A partida já começou.');
        return this.start();
      case 'play': return this.submit(pid, msg.cards);
      case 'reveal': return this.reveal(pid, String(msg.sub || ''));
      case 'pick': return this.pick(pid, String(msg.sub || ''));
      case 'next':
        if (this.phase !== 'result') throw new Error('Ainda não.');
        if (pid !== this.round.judgeId && !isHost) throw new Error('Só o Grão-Mestre ou o anfitrião avançam.');
        return this.afterResult();
      case 'mulligan': return this.mulligan(pid);
      case 'kick': hostOnly(); if (msg.pid === pid) throw new Error('Use "Sair da sala".'); return this.removePlayer(String(msg.pid), 'foi removido pelo anfitrião');
      case 'leave': if (isHost) return this.onClose(); return this.removePlayer(pid);
      case 'restart': hostOnly(); return this.restart();
      case 'end': hostOnly(); if (this.phase === 'lobby' || this.phase === 'over') return; return this.endGame([...this.players].sort((a, b) => b.score - a.score)[0].id);
      case 'skip':
        hostOnly();
        if (this.phase !== 'playing' && this.phase !== 'judging') throw new Error('Nada pra pular agora.');
        return this.cancelRound('O anfitrião pulou esta rodada.');
      default: throw new Error('Ação desconhecida.');
    }
  }

  // ------------------------------------------------------------ visão de cada jogador
  view(pid) {
    const me = this.player(pid);
    const r = this.round;
    const judging = this.phase === 'judging' || this.phase === 'result';
    const out = {
      code: this.code, phase: this.phase, hostId: this.hostId, now: Date.now(),
      settings: this.settings, modes: Object.fromEntries(Object.entries(MODES).map(([k, v]) => [k, v.name])),
      players: this.players.map(p => ({
        id: p.id, name: p.name, score: p.score, connected: p.connected,
        played: !!(r && this.phase === 'playing' && r.subs.some(s => s.pid === p.id)),
        waiting: !!(r && this.phase === 'playing' && r.eligible.includes(p.id) && !r.subs.some(s => s.pid === p.id)),
        protect: p.prefs.protect,
      })),
      ghost: (this.settings.ghost || this.ghostScore > 0) ? { score: this.ghostScore } : null,
      me: me && { id: me.id, name: me.name, hand: me.hand, mulligan: me.mulligan, prefs: me.prefs, isHost: me.id === this.hostId },
      history: this.history.slice(-60),
      winnerId: this.winnerId,
      gameNo: this.gameNo,
      vetoCount: this.players.reduce((n, p) => n + (p.prefs.veto.length ? 1 : 0), 0),
      activeCats: this.piles ? this.piles.cats : null,
      catalog: this.phase === 'lobby' ? lobbyCatalog() : null,
    };
    if (r) {
      out.round = {
        n: r.n, judgeId: r.judgeId, q: r.q, event: r.event ? { id: r.event, ...EVENTS[r.event] } : null,
        deadline: r.deadline, eligible: r.eligible.length, played: r.subs.filter(s => s.pid !== GHOST).length,
        iPlayed: r.subs.some(s => s.pid === pid), iEligible: r.eligible.includes(pid),
        myCards: (r.subs.find(s => s.pid === pid) || {}).cards || null,
      };
      if (judging) {
        const showAuthors = this.phase === 'result';
        out.round.subs = r.subs.map(s => {
          const rev = r.revealed.includes(s.id);
          const author = this.player(s.pid);
          const showThis = showAuthors && (r.event === 'dedoduro' || s.id === r.winnerSub);
          return {
            id: s.id, revealed: rev, cards: rev ? s.cards.map(c => c.text) : null, auto: showAuthors && s.auto,
            author: showThis ? (s.pid === GHOST ? 'O Fantasma' : author ? author.name : 'alguém que saiu') : null,
            ghost: showThis && s.pid === GHOST,
          };
        });
        out.round.winnerSub = r.winnerSub;
        out.round.points = r.points;
        out.round.resultUntil = r.resultUntil;
        out.round.autoPick = r.autoPick;
      }
    }
    return out;
  }
}

function lobbyCatalog() {
  const c = deck.catalog();
  return { cats: c.cats, packs: c.packs.filter(p => p.enabled !== false) };
}

// Estatísticas gerais ao fim de cada partida.
function recordMatch(room) {
  if (!room.history.length) return;
  const d = db.data;
  for (const p of room.players) {
    const k = deck.norm(p.name).replace(/ \d+$/, '');
    const s = d.stats[k] = d.stats[k] || { name: p.name, games: 0, wins: 0, points: 0, roundsWon: 0, judged: 0, lastPlayed: 0 };
    s.name = p.name;
    s.games++;
    s.points += p.score;
    s.roundsWon += p.roundsWon || 0;
    s.judged += p.judged || 0;
    s.lastPlayed = Date.now();
    if (room.winnerId === p.id) s.wins++;
  }
  const winner = room.winnerId === GHOST ? 'O Fantasma' : (room.player(room.winnerId) || {}).name || null;
  d.matches.unshift({
    at: Date.now(), code: room.code, mode: room.settings.mode, winner,
    players: room.players.map(p => ({ name: p.name, score: p.score })).sort((a, b) => b.score - a.score),
    rounds: room.history.length,
    best: room.history.slice(-40),
  });
  d.matches = d.matches.slice(0, 80);
  db.save();
}

export { Room, MODES, EVENTS, GHOST, MAX_PLAYERS, MIN_PLAYERS, sanitizeSettings, defaultSettings };
