// CAOS ENTRE AMIGOS — cliente. Sem framework: estado único, render por fase, delegação de eventos.
// Estados persistentes ficam no HTML/CSS; efeitos de transição rodam depois do render (fx.js).
import { renderOficina, renderStats, oficinaClick, oficinaChange, oficinaSubmit } from './pages.js';
import { esc, card, cardBack, qHTML, toast, ask, logo, avatar, BRAND } from './ui.js';
import * as fx from './fx.js';
import * as net from './net.js';
import { session } from './engine/store.js';
import { catalog as localCatalog, allCards } from './engine/deck.js';
import { MODES } from './engine/game.js';

const app = document.getElementById('app');
const connBar = document.getElementById('conn');

const MODE_INFO = {
  classico: 'Perguntas e respostas no ácido de sempre.',
  caos: 'Eventos surpresa e o Fantasma jogando contra vocês.',
  exposed: 'Quase toda pergunta cita alguém da sala.',
  sem_misericordia: 'Só o pior do baralho, com eventos.',
  personalizado: 'Você escolhe categorias, intensidade e surpresas.',
};
const TIMERS = [0, 45, 60, 90, 120, 180];
const CROWN = '<svg class="crown" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M1.5 4.5l3.6 3 2.9-5 2.9 5 3.6-3-1.4 8.5H2.9z"/></svg>';

const S = {
  state: null,
  sel: [], selKey: null, seen: new Set(), chosen: null,
  sheet: false, hostMenu: false, sheetFresh: false,
  catalog: null, name: localStorage.getItem('caos.name') || '',
  offset: 0, roomHint: new URLSearchParams(location.search).get('sala') || '',
  busy: null, status: null,
  screen: null, dealt: null, celebrated: null,
  scores: new Map(), deltas: new Map(), ids: null,
  hero: null,
};

// ============================================================== conexão
function send(o) { net.send(o); }

net.init({
  onMessage: m => onMessage(m),
  onStatus: text => {
    S.status = text || null;
    connBar.textContent = text || '';
    connBar.hidden = !text || !S.state;
    loadingOverlay(!S.state && text);
    if (!text && !S.state && S.busy) { S.busy = null; render(); }
  },
});

function loadingOverlay(text) {
  let el = document.getElementById('loading');
  if (!text) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'loading'; el.className = 'loading'; el.setAttribute('role', 'status');
    el.innerHTML = `<div class="loading-box"><div class="shuffle" aria-hidden="true">${cardBack()}${cardBack()}${cardBack()}</div><p></p><button class="btn ghost small" type="button" data-cancel>Cancelar e voltar ao início</button></div>`;
    el.querySelector('[data-cancel]').addEventListener('click', () => { net.close(); session.clear(); S.state = null; S.busy = null; loadingOverlay(null); render(); });
    document.body.appendChild(el);
  }
  el.querySelector('p').textContent = text;
}

function onMessage(m) {
  if (m.t === 'joined') {
    S.leaving = false;
    session.set({ code: m.code, pid: m.pid, secret: m.secret, role: m.host ? 'host' : 'guest' });
    if (S.roomHint) { S.roomHint = ''; history.replaceState(null, '', location.pathname + location.hash); }
    return;
  }
  if (m.t === 'state') {
    if (S.leaving) return;
    const st = m.state;
    S.offset = st.now - Date.now();
    const key = st.round ? `${st.gameNo}:${st.round.n}:${st.round.q.text}` : null;
    if (key !== S.selKey) { S.sel = []; S.selKey = key; S.chosen = null; }
    trackPeople(st);
    trackScores(st);
    S.state = st;
    S.busy = null;
    loadingOverlay(null);
    connBar.hidden = !S.status;
    return render();
  }
  if (m.t === 'error') { S.busy = null; if (!S.state) render(); return toast(m.msg, true); }
  if (m.t === 'toast') return toast(m.msg);
  if (m.t === 'kicked') { reset(); return toast('Você foi removido da sala.'); }
  if (m.t === 'closed') { reset(); return m.self ? toast('Sala encerrada.') : toast('O anfitrião encerrou a sala.'); }
  if (m.t === 'resume-failed') { reset(); toast('Sua cadeira nessa sala não existe mais. Entre de novo.', true); }
}

function reset() {
  session.clear(); net.close(); S.state = null; S.ids = null; S.scores.clear(); S.busy = null;
  S.hostMenu = false; S.sheet = false; fx.clearCelebration(); render();
}

// quem entrou: o motor já avisa quem sai
function trackPeople(st) {
  const ids = new Map(st.players.map(p => [p.id, p.name]));
  if (S.ids && S.state && S.state.code === st.code) {
    for (const [id, name] of ids) if (!S.ids.has(id) && id !== st.me.id) toast(`${name} entrou na sala.`);
  }
  S.ids = ids;
}

// pontos que subiram ganham um selo "+n" por alguns segundos
function trackScores(st) {
  const now = Date.now();
  for (const p of st.players) {
    const old = S.scores.get(p.id);
    if (old != null && p.score > old) S.deltas.set(p.id, { n: p.score - old, until: now + 2400, fresh: true });
    S.scores.set(p.id, p.score);
  }
  if (st.ghost) {
    const old = S.scores.get('ghost');
    if (old != null && st.ghost.score > old) S.deltas.set('ghost', { n: st.ghost.score - old, until: now + 2400, fresh: true });
    S.scores.set('ghost', st.ghost.score);
  }
}

// ============================================================== render
function render() {
  const route = location.hash.replace(/^#\/?/, '');
  const hand = app.querySelector('.hand');
  const scroll = hand ? hand.scrollLeft : 0;
  const stg = app.querySelector('.stage');
  const stScroll = stg ? stg.scrollTop : 0;
  const before = fx.measure('.score li[data-key]');
  let screen;
  if (route === 'oficina') { renderOficina(app); screen = 'oficina'; }
  else if (route === 'estatisticas') { renderStats(app); screen = 'stats'; }
  else if (route === 'regras') { app.innerHTML = rulesPage(); screen = 'regras'; }
  else {
    const st = S.state;
    if (!st) { app.innerHTML = homeView(); screen = 'home'; }
    else if (st.phase === 'lobby') { app.innerHTML = shell(lobbyView(st), st, false); screen = 'lobby'; }
    else if (st.phase === 'over') { app.innerHTML = shell(overView(st), st, false); screen = 'over:' + st.gameNo; }
    else { app.innerHTML = shell(gameView(st), st, true); screen = 'game'; }
  }
  const h = app.querySelector('.hand');
  if (h) h.scrollLeft = scroll;
  const stg2 = app.querySelector('.stage');
  if (stg2 && screen === S.screen) stg2.scrollTop = stScroll;
  afterRender(screen, before);
}

async function afterRender(screen, before) {
  const changed = screen !== S.screen;
  S.screen = screen;
  if (changed) { fx.screenIn(app.firstElementChild); window.scrollTo(0, 0); }

  // tela inicial: cena 3D só onde vale a pena
  const stage = app.querySelector('.hero-stage');
  if (stage && wants3d()) import('./hero3d.js').then(m => m.supported() && m.mount(stage)).catch(() => {});
  else if (hero3dLoaded) import('./hero3d.js').then(m => m.pause()).catch(() => {});
  if (stage && wants3d()) hero3dLoaded = true;

  // entradas: só elementos que ainda não estavam na tela
  const fresh = [...app.querySelectorAll('[data-enter]')].filter(el => !seenKeys.has(el.dataset.enter));
  for (const el of app.querySelectorAll('[data-enter]')) seenKeys.add(el.dataset.enter);
  if (fresh.length && !changed) fx.enter(fresh);
  else if (changed && fresh.length && screen !== 'game') fx.enter(fresh, { stagger: .03, delay: .08 });

  // cartas reveladas agora viram com animação
  const flips = [...app.querySelectorAll('.flip[data-fresh]')];
  if (flips.length) setTimeout(() => { flips.forEach(f => f.classList.add('is-up')); fx.revealPop(flips); }, 40);

  // nova rodada: distribui
  const st = S.state;
  if (screen === 'game' && st && st.round) {
    const k = `${st.gameNo}:${st.round.n}`;
    if (S.dealt !== k) { S.dealt = k; fx.dealRound(app); }
    if (st.phase === 'result' && S.celebrated !== k) { S.celebrated = k; celebrate(st); }
  }

  // placar
  fx.flipList('.score li[data-key]', before);
  for (const [id, d] of S.deltas) {
    if (d.fresh) { d.fresh = false; fx.bumpScore(app.querySelector(`.score li[data-key="${id}"] .pts`)); }
  }
  if (S.sheetFresh) {
    S.sheetFresh = false;
    const sh = app.querySelector('.sheet');
    if (sh && window.Motion && !fx.reduced()) window.Motion.animate(sh, { y: ['100%', '0%'] }, { type: 'spring', visualDuration: .38, bounce: .12 });
  }
  tickClock();
}
const seenKeys = new Set();
let hero3dLoaded = false;

function wants3d() {
  return !fx.lite() && matchMedia('(hover: hover) and (pointer: fine)').matches && innerWidth >= 900;
}

function celebrate(st) {
  const r = st.round;
  const win = r.subs.find(s => s.id === r.winnerSub);
  if (!win) return;
  const subs = [...app.querySelectorAll('.subs .sub')];
  const winnerEl = app.querySelector(`.sub[data-key="${win.id}"]`);
  fx.celebrate({
    name: win.author || 'Alguém', points: r.points, q: r.q.text, cards: win.cards || [], ghost: win.ghost,
    stampEl: winnerEl && winnerEl.querySelector('.stamp'), subs, winnerEl,
  });
}

// ---------------------------------------------------------------- home
function heroCards() {
  if (S.hero) return S.hero;
  const all = allCards().filter(c => !/\{P/.test(c.text));
  const qs = all.filter(c => c.type === 'q' && (c.text.match(/_{3,}/g) || []).length === 1 && c.text.length < 80 && c.i <= 2);
  const as = all.filter(c => c.type === 'a' && c.text.length < 56 && c.i <= 2);
  const rnd = a => a[Math.floor(Math.random() * a.length)];
  const used = new Set();
  const take = a => { for (let k = 0; k < 30; k++) { const c = rnd(a); if (c && !used.has(c.id)) { used.add(c.id); return c.text; } } return rnd(a).text; };
  S.hero = { q: [take(qs), take(qs)], a: [take(as), take(as), take(as), take(as), take(as)] };
  return S.hero;
}

function homeView() {
  const roster = S.catalog.roster;
  const n = S.name;
  const hc = heroCards();
  const busy = S.busy === 'create';
  return `
  <main class="home">
    <section class="home-hero">
      <h1 class="sr">${BRAND}</h1>
      ${logo({ cls: 'hero-logo' })}
      <p class="pitch">Respostas horríveis, perguntas piores e o nome dos seus amigos no meio de tudo.</p>
      <div class="facts">
        <span class="badge line">3 a 15 jogadores</span>
        <span class="badge line">Um celular por pessoa</span>
        <span class="badge line">Sem cadastro</span>
      </div>
      <div class="hero-stage">
        <div class="hero-fallback" aria-hidden="true"><div class="fan">
          ${card('a', hc.a[0])}${card('q', hc.q[0], { pick: 1 })}${card('a', hc.a[1])}
        </div></div>
      </div>
    </section>
    <section class="home-side">
      <div class="entry" data-enter="entry">
        <form class="field" data-form="name" onsubmit="return false">
          <div><h2 class="h-sec">Quem é você?</h2><p class="note" style="font-size:1rem;margin-top:.2rem">Toque no seu nome ou escreva outro.</p></div>
          <div class="names" role="group" aria-label="Nomes do grupo">
            ${roster.map(r => `<button type="button" class="name-btn" data-act="pick-name" data-name="${esc(r)}" aria-pressed="${r === n}">${avatar(r)}<span class="n">${esc(r)}</span></button>`).join('')}
          </div>
          <label class="field" style="margin-top:.4rem"><span>Outro nome</span>
            <input class="input" id="name" maxlength="20" placeholder="Como você quer aparecer" value="${esc(roster.includes(n) ? '' : n)}" autocomplete="nickname"></label>
        </form>
        <button class="btn primary big block" data-act="create" ${busy ? 'disabled' : ''}>${busy ? '<span class="spin"></span>Abrindo a sala' : 'Criar sala'}</button>
        <div class="or">ou entre com o código que mandaram</div>
        <form class="join" data-form="join">
          <label class="sr" for="code">Código da sala</label>
          <input class="input code-input" id="code" maxlength="5" placeholder="5 letras" value="${esc(S.roomHint)}" autocomplete="off" autocapitalize="characters" spellcheck="false" inputmode="text">
          <button class="btn light big" type="submit">Entrar</button>
        </form>
      </div>
    </section>
    <section class="how" aria-labelledby="how-t">
      <h2 class="h-display" id="how-t">Como funciona uma rodada</h2>
      <ol class="how-steps">
        <li><div class="vis" aria-hidden="true">${card('q', hc.q[1], { cls: '', attrs: 'style="transform:rotate(-4deg)"' })}</div>
          <h3>O juiz lê a pergunta</h3><p>Cada rodada tem um juiz. Ele lê a carta preta em voz alta e não joga.</p></li>
        <li><div class="vis" aria-hidden="true">
          ${card('a', hc.a[2], { attrs: 'style="transform:translateX(-78px) rotate(-10deg)"' })}${card('a', hc.a[3], { attrs: 'style="transform:rotate(2deg)"' })}${cardBack().replace('class="card back"', 'class="card back" style="transform:translateX(78px) rotate(12deg)"')}
        </div><h3>Todo mundo responde</h3><p>Cada um escolhe a carta branca mais indefensável da própria mão. Ninguém sabe de quem é qual.</p></li>
        <li><div class="vis" aria-hidden="true">${card('a', hc.a[4], { attrs: 'style="transform:rotate(3deg)"' })}<span class="stamp in" style="bottom:30%;min-width:110px"><b>Venceu</b><small>+1 ponto</small></span></div>
          <h3>O juiz escolhe a melhor</h3><p>As respostas viram uma por uma. A escolhida leva o ponto e o autor é exposto.</p></li>
      </ol>
    </section>
    <footer class="home-foot">
      <a class="btn ghost small" href="#/regras">Regras completas</a>
      <a class="btn ghost small" href="#/oficina">Oficina de cartas</a>
      <a class="btn ghost small" href="#/estatisticas">Estatísticas</a>
      <span class="spacer"></span>
      ${fxToggle()}
    </footer>
  </main>`;
}

function fxToggle() {
  const p = fx.fxPref();
  return `<div class="seg" role="group" aria-label="Efeitos visuais">
    <button data-act="fx" data-v="auto" aria-pressed="${p === 'auto'}">Efeitos completos</button>
    <button data-act="fx" data-v="lite" aria-pressed="${p === 'lite'}">Efeitos leves</button></div>`;
}

function currentName() {
  const input = document.getElementById('name');
  const typed = input && input.value.trim();
  return typed || S.name;
}

// ---------------------------------------------------------------- moldura da sala
function shell(inner, st, inGame) {
  const me = st.me;
  const r = st.round;
  const judge = r && st.players.find(p => p.id === r.judgeId);
  const meta = inGame && r ? `
      <span class="hud-pill">Rodada <b class="num">${r.n}</b></span>
      <span class="hud-pill judge">${judge ? avatar(judge.name) : ''}Juiz <b>${esc(judge ? (judge.id === me.id ? 'você' : judge.name) : '—')}</b></span>
      <span class="hud-pill target">Meta <b class="num">${st.settings.target}</b></span>
      ${myRank(st)}`
    : `<span class="hud-pill">Sala <b>${esc(st.code)}</b></span><span class="hud-pill">${esc(st.modes[st.settings.mode])}</span><span class="hud-pill"><b class="num">${st.players.length}</b> na mesa</span>`;
  const deadline = inGame && r && r.deadline && (st.phase === 'playing' || st.phase === 'judging')
    ? `<div class="clock" data-deadline="${r.deadline}" data-span="${(st.settings.timer || 60) * 1000}" role="timer" aria-label="Tempo restante">
        <svg viewBox="0 0 44 44"><circle class="trk" cx="22" cy="22" r="19"/><circle class="arc" cx="22" cy="22" r="19"/></svg><span></span></div>` : '';
  return `
  <div class="shell ${inGame ? 'in-game' : ''}">
    <header class="hud">
      ${logo({ cls: 'sm' })}
      <div class="hud-meta">${meta}</div>
      <span class="spacer"></span>
      ${deadline}
      <div class="hud-acts">
        ${inGame ? `<button class="btn small drawer-btn" data-act="sheet" aria-haspopup="dialog">Placar</button>` : ''}
        ${me && me.isHost && inGame ? `<button class="btn ghost small" data-act="host-menu" aria-haspopup="dialog">Anfitrião</button>` : ''}
        <button class="btn ghost small" data-act="leave">${me && me.isHost ? 'Encerrar sala' : 'Sair'}</button>
      </div>
    </header>
    ${inner}
    ${S.sheet && inGame ? `<div class="backdrop" data-act="sheet"></div><div class="sheet" role="dialog" aria-label="Placar e histórico"><span class="grab"></span>${railContent(st)}</div>` : ''}
    ${S.hostMenu && me && me.isHost ? hostMenu(st) : ''}
  </div>`;
}

function myRank(st) {
  const rows = [...st.players].sort((a, b) => b.score - a.score);
  const i = rows.findIndex(p => p.id === st.me.id);
  if (i < 0) return '';
  return `<span class="hud-pill drawer-only">Você <b class="num">${st.me ? rows[i].score : 0}</b> pt, ${i + 1}º</span>`;
}

function hostMenu(st) {
  return `<div class="backdrop" data-act="host-menu"></div>
  <div class="sheet center" role="dialog" aria-label="Controles do anfitrião"><span class="grab"></span>
    <div class="sheet-head"><h2 class="h-sec">Controles do anfitrião</h2><button class="btn ghost small" data-act="host-menu">Fechar</button></div>
    <div style="display:grid;gap:.5rem">
      <button class="btn" data-act="skip">Pular esta rodada</button>
      <button class="btn" data-act="end">Encerrar a partida agora</button>
      <button class="btn danger" data-act="restart">Zerar o placar e voltar ao lobby</button>
    </div>
    <div style="display:grid;gap:.6rem">
      <h3 class="h-sec" style="font-size:1rem">Jogadores</h3>
      <ul class="seats">${st.players.filter(p => p.id !== st.me.id).map(p => `<li class="seat ${p.connected ? '' : 'off'}">${avatar(p.name, { size: 'sm' })}
        <span class="who"><b>${esc(p.name)}</b><small><i class="dot ${p.connected ? '' : 'off'}"></i>${p.connected ? 'conectado' : 'offline'}</small></span>
        <button class="kick" style="opacity:1" data-act="kick" data-pid="${p.id}" data-name="${esc(p.name)}" aria-label="Remover ${esc(p.name)}">✕</button></li>`).join('') || '<li class="empty-mini">Só você por aqui.</li>'}</ul>
    </div>
    <div style="display:grid;gap:.5rem"><span class="lbl">Efeitos visuais neste aparelho</span>${fxToggle()}</div>
  </div>`;
}

// ---------------------------------------------------------------- lobby
function heat(min, max) {
  return `<span class="heat" aria-label="Intensidade ${min} a ${max}">${[1, 2, 3].map(i => `<i class="${i >= min && i <= max ? 'on' : ''}"></i>`).join('')}</span>`;
}

function lobbyView(st) {
  const me = st.me, host = me.isHost, s = st.settings;
  const cats = (st.catalog || S.catalog).cats;
  const packs = (st.catalog || S.catalog).packs.filter(p => p.enabled !== false);
  const dis = host ? '' : 'disabled';
  const link = `${location.origin}${location.pathname}?sala=${st.code}`;
  const custom = s.mode === 'personalizado';
  const missing = Math.max(0, 3 - st.players.length);
  return `
  <main class="lobby">
    <section class="lobby-col">
      <div class="ticket" data-enter="ticket">
        <span class="lbl">Código da sala</span>
        <div class="code-tiles" aria-label="Código ${st.code.split('').join(' ')}">${st.code.split('').map(c => `<span>${esc(c)}</span>`).join('')}</div>
        <p class="ed" style="margin:0">Mande o código pro grupo. Quem abrir o convite já cai direto aqui.</p>
        <div class="ticket-acts">
          <button class="btn primary" data-act="copy" data-text="${esc(link)}">Copiar convite</button>
          ${navigator.share ? `<button class="btn" data-act="share" data-text="${esc(link)}">Compartilhar</button>` : ''}
        </div>
      </div>
      <div style="display:grid;gap:1rem">
        <div class="sec-head"><h2 class="h-sec">A mesa</h2><span class="count">${st.players.length} de 15</span></div>
        <ul class="seats">
          ${st.players.map(p => `<li class="seat ${p.id === me.id ? 'me' : ''} ${p.connected ? '' : 'off'} ${p.id === st.hostId ? 'host-seat' : ''}" data-enter="seat-${p.id}">
            ${avatar(p.name)}
            <span class="who"><b>${esc(p.name)}</b>
              <small>${p.id === st.hostId ? `${CROWN} anfitrião` : `<i class="dot ${p.connected ? '' : 'off'}"></i>${p.connected ? 'na mesa' : 'offline'}`}${p.id === me.id ? ', você' : ''}${p.protect ? ', protegido' : ''}</small></span>
            ${host && p.id !== me.id ? `<button class="kick" data-act="kick" data-pid="${p.id}" data-name="${esc(p.name)}" aria-label="Remover ${esc(p.name)}">✕</button>` : ''}
          </li>`).join('')}
          ${st.players.length < 15 ? `<li><button class="seat invite" style="width:100%" data-act="copy" data-text="${esc(link)}">Lugar livre. Copiar convite</button></li>` : ''}
        </ul>
        ${missing ? `<p class="need"><span class="wait-pulse"><i></i><i></i><i></i></span>Faltam ${missing} ${missing > 1 ? 'pessoas' : 'pessoa'} para começar.</p>` : ''}
      </div>
      <div class="limits">
        <div><h2 class="h-sec" style="font-size:1.1rem">Seus limites</h2>
        <p style="margin-top:.3rem">Ninguém vê o que você marca aqui. Uma categoria bloqueada sai da partida para todos, sem dizer quem pediu.</p></div>
        <div class="chips">
          ${cats.map(c => `<button class="chip red" data-act="veto" data-cat="${c.id}" aria-pressed="${me.prefs.veto.includes(c.id)}" title="${esc(c.desc)}">${esc(c.name)}</button>`).join('')}
        </div>
        <label class="toggle"><input type="checkbox" data-change="protect" ${me.prefs.protect ? 'checked' : ''}><span><b>Não me exponha</b><small>Cartas com seu nome saem do monte e você não é sorteado nas cartas sobre alguém da sala.</small></span></label>
      </div>
    </section>
    <section class="lobby-col settings">
      <div style="display:grid;gap:1rem">
        <div class="sec-head"><h2 class="h-sec">Modo de jogo</h2>${host ? '' : '<span class="count">O anfitrião escolhe</span>'}</div>
        <div class="modes">
          ${Object.entries(st.modes).map(([k, v]) => {
            const m = MODES[k] || {};
            const lo = k === 'personalizado' ? s.minI : m.minI, hi = k === 'personalizado' ? s.maxI : m.maxI;
            return `<button class="mode" data-act="set" data-k="mode" data-v="${k}" aria-pressed="${s.mode === k}" ${dis}><b>${esc(v)}</b><small>${MODE_INFO[k]}</small>${heat(lo, hi)}</button>`;
          }).join('')}
        </div>
      </div>
      <div style="display:grid;gap:1rem">
        <h2 class="h-sec">Regras da partida</h2>
        <div class="opts">
          ${stepper('Cartas na mão', 'handSize', s.handSize, 4, 12, host)}
          ${stepper('Pontos para vencer', 'target', s.target, 3, 20, host)}
          <label class="field"><span>Tempo por rodada</span>
            <select class="input" data-change="timer" ${dis}>${TIMERS.map(t => `<option value="${t}" ${s.timer === t ? 'selected' : ''}>${t ? t + ' segundos' : 'Sem relógio'}</option>`).join('')}</select>
          </label>
        </div>
      </div>
      ${packs.length > 1 ? `<div style="display:grid;gap:.8rem"><h2 class="h-sec">Pacotes</h2><div class="chips">
        ${packs.map(p => `<button class="chip" data-act="pack" data-id="${p.id}" aria-pressed="${s.packs.includes(p.id)}" ${dis}>${esc(p.name)} <small>${p.count}</small></button>`).join('')}
      </div></div>` : ''}
      ${custom ? `
      <div style="display:grid;gap:.8rem"><div class="sec-head"><h2 class="h-sec">Categorias</h2><span class="count">${s.cats.length} de ${cats.length}</span></div>
        <div class="chips">
          ${cats.filter(c => !c.disabled).map(c => `<button class="chip" data-act="cat" data-cat="${c.id}" aria-pressed="${s.cats.includes(c.id)}" ${dis}>${esc(c.name)}</button>`).join('')}
        </div></div>
      <div class="opts">
        <div class="field"><span>Intensidade mínima</span>${seg('minI', s.minI, host)}</div>
        <div class="field"><span>Intensidade máxima</span>${seg('maxI', s.maxI, host)}</div>
        <label class="field"><span>Cartas sobre o grupo: ${Math.round(s.personal * 100)}%</span><input type="range" min="0" max="100" step="5" value="${Math.round(s.personal * 100)}" data-change="personal" ${dis}></label>
      </div>
      <div class="opts-stack">
        <label class="toggle"><input type="checkbox" data-change="events" ${s.events ? 'checked' : ''} ${dis}><span><b>Eventos caóticos</b><small>Rodada dobrada, troca de mãos, dedo-duro e outras surpresas.</small></span></label>
        <label class="toggle"><input type="checkbox" data-change="ghost" ${s.ghost ? 'checked' : ''} ${dis}><span><b>O Fantasma</b><small>Joga uma carta aleatória por rodada. Se ele vencer a partida, todos perdem.</small></span></label>
      </div>` : ''}
      <div class="start-bar">
        ${host ? `<button class="btn primary big" data-act="start" ${missing ? 'disabled' : ''}>Começar partida</button>` : ''}
        <p>${host
          ? (missing ? `Faltam ${missing} para começar. ` : 'Todo mundo dentro? Começa quando quiser. ') + 'Quem cair volta pra mesma cadeira ao abrir o jogo de novo.'
          : '<span class="wait-pulse"><i></i><i></i><i></i></span>Esperando o anfitrião começar.'}${st.vetoCount ? ` ${st.vetoCount} ${st.vetoCount > 1 ? 'pessoas bloquearam' : 'pessoa bloqueou'} alguma categoria.` : ''}</p>
      </div>
    </section>
  </main>`;
}

function stepper(label, k, v, lo, hi, host) {
  return `<div class="field"><span>${label}</span><div class="stepper">
    <button data-act="set" data-k="${k}" data-v="${v - 1}" ${!host || v <= lo ? 'disabled' : ''} aria-label="${label}: menos">−</button>
    <output aria-live="polite">${v}</output>
    <button data-act="set" data-k="${k}" data-v="${v + 1}" ${!host || v >= hi ? 'disabled' : ''} aria-label="${label}: mais">+</button></div></div>`;
}
function seg(k, v, host) {
  const names = { 1: 'Leve', 2: 'Ácido', 3: 'Brutal' };
  return `<div class="seg">${[1, 2, 3].map(i => `<button data-act="set" data-k="${k}" data-v="${i}" aria-pressed="${v === i}" ${host ? '' : 'disabled'}>${names[i]}</button>`).join('')}</div>`;
}

// ---------------------------------------------------------------- mesa
function phaseSteps(st) {
  const r = st.round;
  let at = 0;
  if (st.phase === 'judging') at = r.subs && r.subs.every(s => s.revealed) ? 2 : 1;
  if (st.phase === 'result') at = 3;
  const names = ['Respostas', 'Revelação', 'Veredito'];
  return `<div class="phase-steps" aria-label="Etapa da rodada">${names.map((n, i) => `${i ? '<span class="sep" aria-hidden="true"></span>' : ''}<span class="${i < at ? 'done' : i === at ? 'now' : ''}" ${i === at ? 'aria-current="step"' : ''}>${n}</span>`).join('')}</div>`;
}

function gameView(st) {
  const r = st.round, me = st.me;
  const isJudge = r && r.judgeId === me.id;
  const judge = r && st.players.find(p => p.id === r.judgeId);
  const jname = judge ? judge.name : 'O juiz';
  let main = '';
  let handMode = 'locked';
  let handNote = '';

  if (st.phase === 'paused' || !r) {
    main = `<div class="status" style="max-width:560px">
      <h2>Partida pausada</h2>
      <p class="note">Precisa de pelo menos dois jogadores conectados. Volta sozinha assim que alguém reconectar.</p>
      <p class="need"><span class="wait-pulse"><i></i><i></i><i></i></span>Esperando reconexão</p></div>`;
  } else if (st.phase === 'playing') {
    const fills = r.iPlayed ? (r.myCards || []).map(c => c.text) : S.sel.map(u => (me.hand.find(c => c.uid === u) || {}).text).filter(Boolean);
    const pending = st.players.filter(p => p.waiting || p.played);
    let status;
    if (isJudge) { status = `<h2>Você é o juiz</h2><p class="note">Leia a pergunta em voz alta. As respostas chegam anônimas quando todos jogarem.</p>`; handNote = 'Você não joga nesta rodada'; }
    else if (!r.iEligible) { status = `<h2>Você chegou no meio</h2><p class="note">Sua mão já está pronta. Você joga a partir da próxima rodada.</p>`; handNote = 'Você joga na próxima'; }
    else if (r.iPlayed) { status = `<h2>Carta na mesa</h2><p class="note">Agora é torcer. ${esc(jname)} revela quando todo mundo jogar.</p>`; handNote = 'Sua carta já foi'; }
    else {
      status = `<h2>${r.q.pick > 1 ? `Escolha ${r.q.pick} cartas, na ordem` : 'Escolha sua resposta'}</h2><p class="note">Toque numa carta da sua mão e depois em Jogar. ${esc(jname)} é o juiz desta rodada.</p>`;
      handMode = 'open';
    }
    main = `
      ${phaseSteps(st)}
      <div class="stage-row">
        <div class="q-slot">${card('q', r.q.text, { pick: r.q.pick, big: true, fills })}</div>
        <div class="status">
          ${eventBox(r)}
          <div style="display:grid;gap:.6rem">${status}</div>
          <div class="progress">
            <span class="lbl"><b class="num" style="color:var(--texto)">${r.played} de ${r.eligible}</b> jogaram</span>
            <div class="progress-bar"><i style="width:${r.eligible ? (r.played / r.eligible) * 100 : 0}%"></i></div>
            <div class="played-row">${pending.map(p => `<span class="pp ${p.played ? 'done' : ''} ${p.connected || p.played ? '' : 'off'}" data-enter="pp-${r.n}-${p.id}-${p.played ? 1 : 0}" ${p.connected || p.played ? '' : 'title="Desconectado"'}>${avatar(p.name)}${esc(p.name)}</span>`).join('')}</div>
          </div>
        </div>
      </div>`;
  } else if (st.phase === 'judging' || st.phase === 'result') {
    const result = st.phase === 'result';
    const allUp = r.subs.every(s => s.revealed);
    const win = result && r.subs.find(s => s.id === r.winnerSub);
    let status;
    if (result) {
      const ghost = win && win.ghost;
      status = `
        <div class="result-head">${avatar(win ? win.author : '?', { ghost, size: 'lg' })}
          <div class="who"><span class="nm">${esc(win ? win.author : '—')}</span><span class="pts">+${r.points} ${r.points > 1 ? 'pontos' : 'ponto'}</span></div></div>
        <p class="note">${ghost ? 'O Fantasma venceu a rodada. Vergonha coletiva.' : r.autoPick ? 'O juiz dormiu e o destino escolheu.' : `Escolhida por ${esc(jname)}.`}${win && win.auto ? ' A carta foi jogada no automático e mesmo assim ganhou.' : ''}</p>
        <div style="display:grid;gap:.5rem"><span class="lbl">Próxima rodada em instantes</span><div class="countdown"><i data-until="${r.resultUntil}" data-span="9000"></i></div></div>
        ${isJudge || me.isHost ? `<div class="status-acts"><button class="btn light" data-act="next">Próxima rodada agora</button></div>` : ''}`;
    } else if (isJudge) {
      status = allUp
        ? `<h2>Escolha a melhor</h2><p class="note">Toque na resposta vencedora e confirme embaixo.</p>`
        : `<h2>Revele as respostas</h2><p class="note">Toque em cada carta para virar e leia em voz alta junto com a pergunta.</p>
           <div class="status-acts"><button class="btn" data-act="reveal-all">Virar todas de uma vez</button></div>`;
    } else {
      status = `<h2>${esc(jname)} está julgando</h2><p class="note">${allUp ? 'Todas viradas. Agora é com o juiz.' : 'As cartas estão sendo reveladas.'}</p>`;
    }
    const chosenSub = r.subs.find(s => s.id === S.chosen);
    const pk = r.q.pick;
    main = `
      ${phaseSteps(st)}
      <div class="stage-row">
        <div class="q-slot">${card('q', r.q.text, { pick: r.q.pick, big: true, fills: win ? win.cards : ((chosenSub || {}).cards || []) })}</div>
        <div class="status">${eventBox(r)}<div style="display:grid;gap:.9rem">${status}</div></div>
      </div>
      <div class="subs" style="--pk:${pk}" role="list">${r.subs.map((s, i) => subView(s, r, isJudge, result, i)).join('')}</div>
      ${isJudge && !result && allUp ? `<div class="judge-bar"><button class="btn primary big" data-act="pick" ${S.chosen ? '' : 'disabled'}>${S.chosen ? 'Dar o ponto para esta' : 'Toque numa resposta'}</button></div>` : ''}`;
  }

  const canMull = me.mulligan && !(st.phase === 'playing' && r && r.iPlayed);
  const n = me.hand.length, mid = (n - 1) / 2;
  const handCls = handMode === 'open' ? '' : (r && r.iPlayed && st.phase === 'playing' ? 'locked sent' : 'locked');
  return `
  <main class="table">
    <div class="stage">${main}</div>
    <aside class="rail" aria-label="Placar e histórico">${railContent(st)}</aside>
  </main>
  <section class="hand-wrap ${handMode === 'open' ? 'live' : ''} ${st.phase === 'judging' || st.phase === 'result' ? 'tucked' : ''}" aria-label="Sua mão">
    <div class="hand-head">
      <h2 class="h-sec">Sua mão</h2>
      <span class="sub" data-sel-count>${handMode === 'open' ? selCount(r) : ''}</span>
      ${handNote ? `<span class="lock-note">${esc(handNote)}</span>` : ''}
      <span class="spacer"></span>
      ${canMull ? `<button class="btn ghost small" data-act="mulligan" title="Troca todas as cartas da mão. Uma vez por partida.">Renegar<span class="long-label"> a mão</span></button>` : ''}
      ${handMode === 'open' ? `<button class="btn ghost small" data-act="clear-sel" ${S.sel.length ? '' : 'hidden'}>Limpar</button>
        <button class="btn primary" data-act="play" ${S.sel.length === r.q.pick ? '' : 'disabled'}>Jogar<span class="long-label"> ${r.q.pick > 1 ? 'cartas' : 'carta'}</span></button>` : ''}
    </div>
    <div class="hand ${handCls}" style="--n:${n}" role="listbox" aria-label="Cartas da sua mão" aria-multiselectable="${!!(r && r.q.pick > 1)}">
      ${me.hand.map((c, i) => {
        const idx = S.sel.indexOf(c.uid);
        const off = i - mid;
        return `<div class="slot ${idx >= 0 ? 'sel' : ''}">${card('a', c.text, {
          cls: `${idx >= 0 ? 'sel' : ''} tilt`,
          attrs: `role="option" aria-selected="${idx >= 0}" ${handMode === 'open' ? '' : 'aria-disabled="true"'} tabindex="${handMode === 'open' ? 0 : -1}" data-act="${handMode === 'open' ? 'sel' : ''}" data-uid="${c.uid}" style="--fan:${(off * 2.2).toFixed(2)}deg;--drop:${(off * off * 1.6).toFixed(1)}px"`,
          order: idx >= 0 && r.q.pick > 1 ? idx + 1 : null, tag: 'button',
        })}</div>`;
      }).join('')}
    </div>
  </section>`;
}

function selCount(r) { return `${S.sel.length} de ${r.q.pick} escolhida${r.q.pick > 1 ? 's' : ''}`; }

function eventBox(r) {
  if (!r.event) return '';
  return `<div class="event" data-enter="ev-${r.n}-${r.event.id}" role="note"><span class="ev-ico" aria-hidden="true">!</span><strong>${esc(r.event.name)}</strong><span>${esc(r.event.desc)}</span></div>`;
}

function subView(s, r, isJudge, result, i) {
  const chosen = result ? s.id === r.winnerSub : S.chosen === s.id;
  const cls = ['sub', s.revealed ? 'revealed' : '', isJudge && !result ? 'clickable' : '', chosen ? 'chosen' : '', result ? (chosen ? 'winner' : 'loser') : ''].join(' ');
  const act = isJudge && !result ? (s.revealed ? 'choose' : 'reveal') : '';
  const fresh = s.revealed && !S.seen.has(s.id);
  if (s.revealed) S.seen.add(s.id);
  const stack = (s.cards || Array.from({ length: r.q.pick })).map(t => `
    <div class="flip ${s.revealed && !fresh ? 'is-up' : ''}" ${fresh ? 'data-fresh' : ''}>
      <div class="flip-inner">
        <div class="face">${cardBack()}</div>
        <div class="face front">${t ? card('a', t, { cls: s.revealed && isJudge && !result ? 'tilt' : '' }) : ''}</div>
      </div>
    </div>`).join('');
  const stamp = result && chosen ? `<span class="stamp" aria-hidden="true"><b>${esc(s.author || 'Venceu')}</b><small>+${r.points} ${r.points > 1 ? 'pontos' : 'ponto'}</small></span>` : '';
  let tag = '';
  if (result && s.author) tag = `de <b>${esc(s.author)}</b>${s.auto ? ' <span class="auto-tag">no automático</span>' : ''}`;
  else if (!result && chosen) tag = 'Escolhida';
  else if (!result && isJudge && !s.revealed) tag = 'Toque para virar';
  const label = act === 'reveal' ? `Revelar resposta ${i + 1}` : act === 'choose' ? `Escolher resposta ${i + 1}: ${(s.cards || []).join(' / ')}` : `Resposta ${i + 1}`;
  return `<div class="${cls}" data-key="${s.id}" role="listitem" ${act ? `data-act="${act}" data-sub="${s.id}" tabindex="0" aria-label="${esc(label)}"` : ''} ${act === 'choose' ? `aria-pressed="${chosen}"` : ''}>
    ${stamp}<div class="stack">${stack}</div>
    <span class="tagline">${tag}</span>
  </div>`;
}

function railContent(st) {
  const max = Math.max(st.settings.target, 1);
  const rows = [...st.players].sort((a, b) => b.score - a.score);
  const lead = rows[0] && rows[0].score > 0 ? rows[0].score : -1;
  const judgeId = st.round && st.round.judgeId;
  const now = Date.now();
  const delta = id => { const d = S.deltas.get(id); return d && d.until > now ? `<span class="delta">+${d.n}</span>` : ''; };
  return `
    <div>
      <h3>Placar <small>meta ${st.settings.target}</small></h3>
      <ol class="score">
        ${rows.map((p, i) => `<li data-key="${p.id}" class="${p.id === st.me.id ? 'me' : ''} ${p.connected ? '' : 'off'} ${p.score === lead ? 'leader' : ''}">
          <span class="rk">${p.score === lead ? CROWN : i + 1}</span>
          ${avatar(p.name)}
          <span class="nm"><b>${esc(p.name)}${p.id === st.me.id ? ' (você)' : ''}</b>
            <small>${p.id === judgeId ? '<span class="badge red">juiz</span>' : ''}${p.played ? '<span class="badge">jogou</span>' : ''}${p.connected ? '' : '<span class="badge line">offline</span>'}</small></span>
          <span class="pts">${p.score}</span>${delta(p.id)}
          <span class="bar"><i style="width:${Math.min(100, p.score / max * 100)}%"></i></span>
        </li>`).join('')}
        ${st.ghost ? `<li data-key="ghost" class="ghost"><span class="rk">–</span>${avatar('', { ghost: true })}<span class="nm"><b>O Fantasma</b></span><span class="pts">${st.ghost.score}</span>${delta('ghost')}<span class="bar"><i style="width:${Math.min(100, st.ghost.score / max * 100)}%"></i></span></li>` : ''}
      </ol>
    </div>
    <div>
      <h3>Histórico <small>${st.history.length} rodada${st.history.length === 1 ? '' : 's'}</small></h3>
      ${st.history.length ? `<ul class="hist">${[...st.history].reverse().slice(0, 25).map(h => `<li>
        <span class="ha">${qHTML(h.q, h.answer)}</span>
        <span class="hw">${avatar(h.winner, { size: 'xs', ghost: h.winner === 'O Fantasma' })}Ponto de <b>${esc(h.winner)}</b>, juiz ${esc(h.judge)}</span></li>`).join('')}</ul>`
        : '<p class="empty-mini">As respostas vencedoras aparecem aqui.</p>'}
    </div>`;
}

// ---------------------------------------------------------------- fim
function overView(st) {
  const rows = [...st.players].sort((a, b) => b.score - a.score);
  const ghost = st.winnerId === 'ghost';
  const w = ghost ? { name: 'O Fantasma' } : st.players.find(p => p.id === st.winnerId) || rows[0];
  const best = [...st.history].reverse().slice(0, 12);
  const top = [rows[1], rows[0], rows[2]];
  return `
  <main class="over">
    <section class="champion">
      <p class="note">${ghost ? 'Ninguém venceu. Quem levou foi' : `Fim de jogo depois de ${st.history.length} rodada${st.history.length === 1 ? '' : 's'}. O grande vencedor é`}</p>
      <div class="champ-name" data-enter="champ">${avatar(w ? w.name : '?', { ghost, size: 'xxl' })}<span class="nm">${esc(w ? w.name : '—')}</span></div>
      ${ghost ? '<p class="note">O Fantasma fez mais pontos do que vocês jogando cartas aleatórias. Reflitam.</p>' : ''}
      <div class="podium" aria-label="Pódio">${top.map((p, i) => p ? `<div class="pd p${[2, 1, 3][i]}" data-enter="pd-${p.id}">
        ${avatar(p.name, { size: [2, 1, 3][i] === 1 ? 'lg' : '' })}<b>${esc(p.name)}</b><span class="pts">${p.score} ${p.score === 1 ? "ponto" : "pontos"}</span><div class="block">${[2, 1, 3][i]}</div></div>` : '<div></div>').join('')}</div>
      ${rows.length > 3 ? `<ol class="rest" start="4">${rows.slice(3).map((p, i) => `<li><span class="rk">${i + 4}</span>${avatar(p.name, { size: 'sm' })}<b>${esc(p.name)}</b><span class="pts">${p.score}</span></li>`).join('')}</ol>` : ''}
      <div class="over-acts">
        ${st.me.isHost ? `<button class="btn primary big" data-act="start">Revanche</button><button class="btn big" data-act="restart">Voltar ao lobby</button>` : '<p class="need" style="color:var(--texto-2)"><span class="wait-pulse"><i></i><i></i><i></i></span>O anfitrião decide se tem revanche.</p>'}
      </div>
    </section>
    <section class="moments">
      <div class="sec-head"><h2 class="h-sec">Melhores momentos</h2><span class="count">${st.history.length} rodadas</span></div>
      ${best.map((h, i) => `<div class="moment" data-enter="mo-${st.gameNo}-${i}"><p>${qHTML(h.q, h.answer)}</p><small>${avatar(h.winner, { size: 'xs', ghost: h.winner === 'O Fantasma' })}Ponto de ${esc(h.winner)}, juiz ${esc(h.judge)}</small></div>`).join('') || '<p class="empty-mini">Nenhuma rodada terminou.</p>'}
    </section>
  </main>`;
}

// ---------------------------------------------------------------- regras
function rulesPage() {
  return `<main class="page">
    <div class="page-top">${logo({ cls: 'sm' })}<a class="btn ghost small" href="#/">Voltar ao início</a></div>
    <header class="page-head"><h1 class="h-display">Como jogar</h1><p class="note">Um celular por pessoa. Uma pessoa cria a sala, o resto entra com o código de 5 letras.</p></header>
    <div class="rules">
      <div class="panel wide"><h2>A rodada</h2><ol>
        <li>Um jogador é o juiz da vez. Ele lê a carta preta em voz alta.</li>
        <li>Os outros escolhem a carta branca mais engraçada da mão. Algumas perguntas pedem duas cartas, na ordem.</li>
        <li>As respostas chegam embaralhadas e anônimas. O juiz vira uma por uma e lê.</li>
        <li>Ele escolhe a melhor. Quem jogou leva o ponto e a autoria é revelada.</li>
        <li>A mão é completada e o próximo da lista vira o juiz.</li>
      </ol></div>
      <div class="panel"><h2>Modos</h2>
        <p><b>Clássico</b>: ácido controlado. <b>Caos</b>: eventos surpresa e o Fantasma. <b>Exposed</b>: quase toda carta cita alguém da sala. <b>Sem Misericórdia</b>: só o pior. <b>Personalizado</b>: o anfitrião ajusta tudo.</p></div>
      <div class="panel"><h2>Eventos do modo Caos</h2>
        <p>Rodada dobrada vale 2 pontos. Na troca de mãos, todos passam a mão para o lado. No dedo-duro, todas as autorias aparecem no fim. Na roleta, o juiz é sorteado. O Fantasma joga uma carta aleatória; se ele chegar na meta, todo mundo perde.</p></div>
      <div class="panel"><h2>Renegar a mão</h2><p>Uma vez por partida você pode jogar a mão inteira fora e pegar cartas novas.</p></div>
      <div class="panel"><h2>Limites</h2><p>No lobby, cada pessoa marca as categorias que não quer ver. Ninguém sabe quem marcou. "Não me exponha" tira do monte as cartas com o seu nome. Isso vale também no meio da partida.</p></div>
      <div class="panel"><h2>Conexão</h2><p>A sala fica no servidor do jogo, não no celular de ninguém. Se a internet de alguém cair ou a tela apagar, a partida segue e a pessoa volta pra mesma cadeira, com a mesma mão, ao abrir o jogo de novo. Quem criou a sala pode sair e voltar sem derrubar ninguém.</p></div>
      <div class="panel"><h2>Caiu a conexão?</h2><p>Abra o jogo de novo no mesmo aparelho. Você volta para a mesma cadeira com a mesma mão. Se o juiz sumir por 30 segundos, a rodada é anulada e as cartas voltam.</p></div>
      <div class="panel"><h2>Cartas e estatísticas</h2><p>A Oficina e as estatísticas ficam salvas no aparelho. Quem cria a sala usa as cartas do próprio aparelho. Para levar cartas novas para outro aparelho, baixe o backup na Oficina e importe lá.</p></div>
    </div>
  </main>`;
}

// ============================================================== atualizações sem re-render
// Escolher carta não redesenha a tela: assim a transição do CSS acontece de verdade.
function patchSelection() {
  const st = S.state, r = st.round;
  for (const el of app.querySelectorAll('.hand .card[data-uid]')) {
    const idx = S.sel.indexOf(el.dataset.uid);
    el.classList.toggle('sel', idx >= 0);
    el.parentElement.classList.toggle('sel', idx >= 0);
    el.setAttribute('aria-selected', idx >= 0);
    let o = el.querySelector('.order');
    if (idx >= 0 && r.q.pick > 1) { if (!o) { o = document.createElement('span'); o.className = 'order'; el.appendChild(o); fx.pop(o, { from: .3 }); } o.textContent = idx + 1; }
    else if (o) o.remove();
  }
  const play = app.querySelector('[data-act="play"]');
  if (play) play.disabled = S.sel.length !== r.q.pick;
  const clr = app.querySelector('[data-act="clear-sel"]');
  if (clr) clr.hidden = !S.sel.length;
  const cnt = app.querySelector('[data-sel-count]');
  if (cnt) cnt.textContent = selCount(r);
  const q = app.querySelector('.q-slot .card .txt');
  if (q) q.innerHTML = qHTML(r.q.text, S.sel.map(u => (st.me.hand.find(c => c.uid === u) || {}).text).filter(Boolean));
}

function patchChosen() {
  const r = S.state.round;
  for (const el of app.querySelectorAll('.sub[data-sub]')) {
    const on = el.dataset.sub === S.chosen;
    el.classList.toggle('chosen', on);
    if (el.dataset.act === 'choose') el.setAttribute('aria-pressed', on);
    const t = el.querySelector('.tagline');
    if (t && el.classList.contains('revealed')) t.textContent = on ? 'Escolhida' : '';
  }
  const btn = app.querySelector('[data-act="pick"]');
  if (btn) { btn.disabled = !S.chosen; btn.textContent = S.chosen ? 'Dar o ponto para esta' : 'Toque numa resposta'; if (S.chosen) fx.pop(btn, { from: .94 }); }
  const sub = r.subs.find(s => s.id === S.chosen);
  const q = app.querySelector('.q-slot .card .txt');
  if (q) q.innerHTML = qHTML(r.q.text, (sub && sub.cards) || []);
}

// ============================================================== interação
app.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]');
  if (!el || !app.contains(el)) return oficinaClick(e);
  const act = el.dataset.act;
  if (!act) {
    if (el.matches('.hand .card')) fx.shake(el);
    return;
  }
  const st = S.state;
  switch (act) {
    case 'pick-name': {
      S.name = el.dataset.name; localStorage.setItem('caos.name', S.name);
      const inp = document.getElementById('name'); if (inp) inp.value = '';
      app.querySelectorAll('[data-act="pick-name"]').forEach(b => b.setAttribute('aria-pressed', b === el));
      fx.pop(el.querySelector('.av'), { from: .7 });
      return;
    }
    case 'create': {
      const n = currentName();
      if (!n) { fx.shake(app.querySelector('.names')); return toast('Escolha um nome primeiro.', true); }
      localStorage.setItem('caos.name', n); S.name = n;
      S.busy = 'create'; render();
      return net.createRoom(n).catch(err => { S.busy = null; render(); toast(err.message, true); });
    }
    case 'fx': fx.setFxPref(el.dataset.v); return render();
    case 'copy': navigator.clipboard.writeText(el.dataset.text).then(() => { toast('Convite copiado. Agora é só colar no grupo.'); fx.pop(el, { from: .92 }); }, () => toast(el.dataset.text)); return;
    case 'share': navigator.share({ title: BRAND, text: 'Entra na sala. Vai doer.', url: el.dataset.text }).catch(() => {}); return;
    case 'set': {
      const k = el.dataset.k; const v = k === 'mode' ? el.dataset.v : +el.dataset.v;
      return send({ t: 'settings', settings: { [k]: v } });
    }
    case 'cat': {
      const c = el.dataset.cat; const cats = st.settings.cats.includes(c) ? st.settings.cats.filter(x => x !== c) : [...st.settings.cats, c];
      return send({ t: 'settings', settings: { cats } });
    }
    case 'pack': {
      const id = el.dataset.id; const packs = st.settings.packs.includes(id) ? st.settings.packs.filter(x => x !== id) : [...st.settings.packs, id];
      return send({ t: 'settings', settings: { packs } });
    }
    case 'veto': {
      const c = el.dataset.cat; const v = st.me.prefs.veto; const veto = v.includes(c) ? v.filter(x => x !== c) : [...v, c];
      return send({ t: 'prefs', veto, protect: st.me.prefs.protect });
    }
    case 'start': return send({ t: 'start' });
    case 'kick': if (await ask({ title: `Remover ${el.dataset.name || 'este jogador'}?`, text: 'A pessoa sai da sala e perde os pontos desta partida.', ok: 'Remover', danger: true })) send({ t: 'kick', pid: el.dataset.pid }); return;
    case 'leave': {
      const host = st && st.me && st.me.isHost;
      const ok = await ask(host
        ? { title: 'Encerrar a sala para todo mundo?', text: 'A partida acaba e todos voltam para a tela inicial.', ok: 'Encerrar sala', danger: true }
        : { title: 'Sair da sala?', text: 'Sua pontuação fica para trás.', ok: 'Sair', danger: true });
      if (!ok || !S.state) return;
      send({ t: 'leave' });
      S.leaving = true;
      setTimeout(() => net.close(), host ? 800 : 300);
      session.clear(); S.state = null; S.ids = null; S.hostMenu = false; S.sheet = false; fx.clearCelebration(); return render();
    }
    case 'sel': {
      const u = el.dataset.uid; const pick = st.round.q.pick;
      if (S.sel.includes(u)) S.sel = S.sel.filter(x => x !== u);
      else if (pick === 1) S.sel = [u];
      else if (S.sel.length < pick) S.sel = [...S.sel, u];
      else S.sel = [...S.sel.slice(1), u];
      return patchSelection();
    }
    case 'clear-sel': S.sel = []; return patchSelection();
    case 'play': {
      if (S.sel.length !== st.round.q.pick) return;
      const els = S.sel.map(u => app.querySelector(`.hand .card[data-uid="${u}"]`)).filter(Boolean);
      fx.flyToTable(els, app.querySelector('.q-slot .card'));
      els.forEach(x => { x.style.visibility = 'hidden'; });
      return send({ t: 'play', cards: S.sel });
    }
    case 'reveal': return send({ t: 'reveal', sub: el.dataset.sub });
    case 'reveal-all': return send({ t: 'reveal', sub: '*' });
    case 'choose': S.chosen = el.dataset.sub; return patchChosen();
    case 'pick': if (S.chosen) send({ t: 'pick', sub: S.chosen }); return;
    case 'next': return send({ t: 'next' });
    case 'mulligan': if (await ask({ title: 'Renegar a mão?', text: 'Você troca todas as cartas da mão por novas. Só dá para fazer isso uma vez por partida.', ok: 'Trocar a mão' })) send({ t: 'mulligan' }); return;
    case 'sheet': S.sheet = !S.sheet; S.sheetFresh = S.sheet; return render();
    case 'host-menu': S.hostMenu = !S.hostMenu; S.sheetFresh = S.hostMenu; return render();
    case 'skip': S.hostMenu = false; return send({ t: 'skip' });
    case 'end': if (await ask({ title: 'Encerrar a partida agora?', text: 'Quem estiver na frente vence.', ok: 'Encerrar partida', danger: true })) { S.hostMenu = false; send({ t: 'end' }); } return;
    case 'restart': if (await ask({ title: 'Zerar o placar e voltar ao lobby?', text: 'Os pontos desta partida somem. As estatísticas já salvas continuam.', ok: 'Zerar e voltar', danger: true })) { S.hostMenu = false; send({ t: 'restart' }); } return;
    default: return oficinaClick(e);
  }
});

app.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role="listitem"][data-act]')) { e.preventDefault(); e.target.click(); }
  if (e.key === 'Escape' && (S.sheet || S.hostMenu)) { S.sheet = false; S.hostMenu = false; render(); }
  // setas percorrem a mão
  if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && e.target.matches('.hand .card')) {
    const all = [...app.querySelectorAll('.hand .card')];
    const i = all.indexOf(e.target) + (e.key === 'ArrowRight' ? 1 : -1);
    if (all[i]) { e.preventDefault(); all[i].focus(); all[i].scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  }
});

app.addEventListener('change', e => {
  const k = e.target.dataset.change;
  if (!k) return oficinaChange(e);
  const st = S.state;
  if (k === 'protect') return send({ t: 'prefs', veto: st.me.prefs.veto, protect: e.target.checked });
  if (k === 'timer') return send({ t: 'settings', settings: { timer: +e.target.value } });
  if (k === 'personal') return send({ t: 'settings', settings: { personal: e.target.value / 100 } });
  if (k === 'events' || k === 'ghost') return send({ t: 'settings', settings: { [k]: e.target.checked } });
});

app.addEventListener('input', e => {
  if (e.target.id === 'code') e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (e.target.id === 'name' && e.target.value.trim()) app.querySelectorAll('[data-act="pick-name"]').forEach(b => b.setAttribute('aria-pressed', 'false'));
});

app.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.dataset.form === 'join') {
    const code = document.getElementById('code').value.trim().toUpperCase();
    const n = currentName();
    if (!n) { fx.shake(app.querySelector('.names')); return toast('Escolha um nome primeiro.', true); }
    if (code.length !== 5) { fx.shake(document.getElementById('code')); return toast('O código tem 5 letras.', true); }
    localStorage.setItem('caos.name', n); S.name = n;
    return net.joinRoom(code, n);
  }
  oficinaSubmit(e);
});

// relógios e barras de contagem
function tickClock() {
  const now = Date.now() + S.offset;
  for (const el of document.querySelectorAll('[data-deadline]')) {
    const ms = Math.max(0, +el.dataset.deadline - now);
    const left = Math.ceil(ms / 1000);
    const span = Math.max(+el.dataset.span || 60000, ms);
    const t = el.querySelector('span'); if (t) t.textContent = left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : String(left);
    const arc = el.querySelector('.arc'); if (arc) arc.style.strokeDashoffset = String(119.4 * (1 - ms / span));
    el.classList.toggle('low', left <= 10);
  }
  for (const el of document.querySelectorAll('[data-until]')) {
    const left = Math.max(0, +el.dataset.until - now);
    el.style.width = `${(left / +el.dataset.span) * 100}%`;
  }
}
setInterval(tickClock, 250);

window.addEventListener('hashchange', () => { S.sheet = false; render(); });
S.catalog = localCatalog();
render();
net.warmUp();
net.resume();

export { S, render };
