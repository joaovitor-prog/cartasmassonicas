// CAOS MASSÔNICO — cliente. Sem framework: estado único, render por fase, delegação de eventos.
import { renderOficina, renderStats, oficinaClick, oficinaChange, oficinaSubmit } from './pages.js';
import { esc, SIGIL, card, qHTML, toast } from './ui.js';
import * as net from './net.js';
import { session } from './engine/store.js';
import { catalog as localCatalog } from './engine/deck.js';

const app = document.getElementById('app');
const connBar = document.getElementById('conn');

const MODE_INFO = {
  classico: 'Perguntas e respostas no ácido de sempre. Intensidade até 2.',
  caos: 'Tudo liberado, eventos surpresa e o Fantasma jogando contra vocês.',
  exposed: 'Quase toda pergunta cita alguém da sala.',
  sem_misericordia: 'Só intensidade 2 e 3, com eventos. Sem choro.',
  personalizado: 'Você escolhe categorias, intensidade, eventos e o Fantasma.',
};
const TIMERS = [0, 45, 60, 90, 120, 180];

const S = {
  state: null,
  sel: [], selKey: null, seen: new Set(), sealed: null, eventShown: null,
  sheet: false, catalog: null, hostMenu: false, name: localStorage.getItem('caos.name') || '',
  offset: 0, chosen: null, roomHint: new URLSearchParams(location.search).get('sala') || '',
};

// ============================================================== conexão
function send(o) { net.send(o); }

net.init({
  onMessage: m => onMessage(m),
  onStatus: text => { connBar.textContent = text || ''; connBar.hidden = !text; },
});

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
    S.state = st;
    if (location.hash && location.hash !== '#/') { /* em outra página: não força a mesa */ }
    return render();
  }
  if (m.t === 'error') return toast(m.msg, true);
  if (m.t === 'toast') return toast(m.msg);
  if (m.t === 'kicked') { session.clear(); net.close(); S.state = null; render(); return toast('Você foi removido da sala.'); }
  if (m.t === 'closed') { session.clear(); net.close(); S.state = null; render(); return m.self ? toast('Sala encerrada.') : toast('O anfitrião encerrou a sala.'); }
  if (m.t === 'resume-failed') { session.clear(); net.close(); S.state = null; render(); toast('Sua cadeira nessa sala não existe mais. Entre de novo.', true); }
}

// ============================================================== render
function render() {
  const route = location.hash.replace(/^#\/?/, '');
  const hand = app.querySelector('.hand');
  const scroll = hand ? hand.scrollLeft : 0;
  if (route === 'oficina') return renderOficina(app);
  if (route === 'estatisticas') return renderStats(app);
  if (route === 'regras') { app.innerHTML = rulesPage(); return; }
  const st = S.state;
  if (!st) app.innerHTML = homeView();
  else if (st.phase === 'lobby') app.innerHTML = shell(lobbyView(st), st, false);
  else if (st.phase === 'over') app.innerHTML = shell(overView(st), st, false);
  else app.innerHTML = shell(gameView(st), st, true);
  const h = app.querySelector('.hand');
  if (h) h.scrollLeft = scroll;
  afterRender();
}

function afterRender() {
  // cartas reveladas agora viram com animação; as já vistas aparecem viradas
  const fresh = [...app.querySelectorAll('.flip[data-fresh]')];
  if (fresh.length) setTimeout(() => fresh.forEach(f => f.classList.add('is-up')), 40);
  tickClock();
}

// ---------------------------------------------------------------- home
function homeView() {
  const roster = S.catalog.roster;
  const n = S.name;
  return `
  <main class="home">
    <section class="home-hero">
      <div>
        <h1 class="wordmark">Caos<em>Massônico</em></h1>
        <p class="tag">Cartas contra a dignidade do grupo. Ninguém sai daqui com a reputação inteira.</p>
        <div class="deck-demo" aria-hidden="true">
          ${card('q', 'O verdadeiro motivo pelo qual Botura foi expulso do grupo: ____.', { pick: 1 })}
          ${card('a', 'Um áudio de 11 minutos começando com "não quero brigar".')}
          ${card('a', 'Os três Joãos discutindo quem é o João principal.')}
        </div>
      </div>
      <nav class="home-foot">
        <a class="btn ghost small" href="#/regras">Como jogar</a>
        <a class="btn ghost small" href="#/estatisticas">Estatísticas</a>
        <a class="btn ghost small" href="#/oficina">Oficina de cartas</a>
      </nav>
      <svg class="big-sigil" viewBox="0 0 64 64" aria-hidden="true">${SIGIL_PATHS}</svg>
    </section>
    <section class="home-panel">
      <form class="field" data-form="name" onsubmit="return false">
        <h2>Quem é você?</h2>
        <p class="hint">Escolha seu nome ou digite outro.</p>
        <div class="roster" style="margin-top:.8rem">
          ${roster.map(r => `<button type="button" class="chip" data-act="pick-name" data-name="${esc(r)}" aria-pressed="${r === n}">${esc(r)}</button>`).join('')}
        </div>
        <input class="input" id="name" maxlength="20" placeholder="Outro nome" value="${esc(roster.includes(n) ? '' : n)}" autocomplete="nickname" style="margin-top:.6rem" aria-label="Seu nome">
      </form>
      <div style="display:grid;gap:1.1rem">
        <button class="btn primary big" data-act="create">Criar sala</button>
        <div class="or">ou entre com um código</div>
        <form class="join-row" data-form="join">
          <input class="input" id="code" maxlength="5" placeholder="CÓDIGO" value="${esc(S.roomHint)}" autocomplete="off" autocapitalize="characters" aria-label="Código da sala">
          <button class="btn big" type="submit">Entrar</button>
        </form>
      </div>
    </section>
  </main>`;
}

const SIGIL_PATHS = '<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"><path d="M32 6 13 52M32 6l19 46M7 33l25 24 25-24"/><path d="M20 31q12-10 24 0-12 10-24 0z"/><circle cx="32" cy="6" r="2.4"/></g><circle cx="32" cy="31" r="3.2" fill="currentColor"/>';

function currentName() {
  const input = document.getElementById('name');
  const typed = input && input.value.trim();
  return typed || S.name;
}

// ---------------------------------------------------------------- moldura da sala
function shell(inner, st, inGame) {
  const me = st.me;
  const judge = st.round && st.players.find(p => p.id === st.round.judgeId);
  const meta = inGame && st.round ? `
    <div class="meta">
      <span>Rodada <strong>${st.round.n}</strong></span>
      <span>Grão-Mestre <strong>${esc(judge ? judge.name : '—')}</strong></span>
      <span>Meta <strong>${st.settings.target} pts</strong></span>
    </div>` : `<div class="meta"><span>Sala <strong>${esc(st.code)}</strong></span><span>${esc(st.modes[st.settings.mode])}</span></div>`;
  const deadline = inGame && st.round && st.round.deadline && (st.phase === 'playing' || st.phase === 'judging') ? `<span class="timer" data-deadline="${st.round.deadline}" aria-label="Tempo restante"></span>` : '';
  return `
  <div class="shell">
    <header class="topbar">
      <span class="wordmark">Caos <b>M.</b></span>
      ${meta}
      <span class="spacer"></span>
      ${deadline}
      ${inGame ? `<button class="btn small drawer-btn" data-act="sheet">Placar</button>` : ''}
      ${me && me.isHost && inGame ? `<button class="btn ghost small" data-act="host-menu">Anfitrião</button>` : ''}
      <button class="btn ghost small" data-act="leave">${me && me.isHost ? 'Encerrar sala' : 'Sair'}</button>
    </header>
    ${inner}
    ${S.sheet && inGame ? `<div class="sheet-backdrop" data-act="sheet"></div><div class="mobile-sheet" role="dialog" aria-label="Placar">${railContent(st)}</div>` : ''}
    ${S.hostMenu && me && me.isHost ? hostMenu(st) : ''}
  </div>`;
}

function hostMenu(st) {
  return `<div class="sheet-backdrop" data-act="host-menu"></div>
  <div class="mobile-sheet" role="dialog" aria-label="Controles do anfitrião" style="max-width:520px;margin:0 auto">
    <div class="section-title"><h2>Controles do anfitrião</h2></div>
    <div style="display:grid;gap:.5rem">
      <button class="btn" data-act="skip">Pular esta rodada</button>
      <button class="btn" data-act="end">Encerrar partida agora</button>
      <button class="btn danger" data-act="restart">Reiniciar e voltar ao lobby</button>
    </div>
    <div>
      <h3 style="margin:0 0 .5rem;font-size:.95rem;color:var(--fumaca)">Jogadores</h3>
      <ul class="players">${st.players.filter(p => p.id !== st.me.id).map(p => `<li class="${p.connected ? '' : 'off'}"><b>${esc(p.name)}</b>
        <button class="x" data-act="kick" data-pid="${p.id}" aria-label="Remover ${esc(p.name)}">✕</button></li>`).join('')}</ul>
    </div>
  </div>`;
}

// ---------------------------------------------------------------- lobby
function lobbyView(st) {
  const me = st.me, host = me.isHost, s = st.settings;
  const cats = (st.catalog || S.catalog).cats;
  const packs = (st.catalog || S.catalog).packs.filter(p => p.enabled !== false);
  const dis = host ? '' : 'disabled';
  const link = `${location.origin}${location.pathname}?sala=${st.code}`;
  const slots = Array.from({ length: 15 }, (_, i) => st.players[i]);
  const custom = s.mode === 'personalizado';
  return `
  <main class="lobby">
    <section>
      <div class="code-block">
        <span class="lbl">Código da sala</span>
        <div class="code" aria-label="Código ${st.code.split('').join(' ')}">${esc(st.code)}</div>
        <div class="code-actions">
          <button class="btn" data-act="copy" data-text="${esc(link)}">Copiar convite</button>
          ${navigator.share ? `<button class="btn ghost" data-act="share" data-text="${esc(link)}">Compartilhar</button>` : ''}
        </div>
      </div>
      <div>
        <div class="section-title"><h2>Iniciados</h2><span>${st.players.length} de 15</span></div>
        <ul class="players" style="margin-top:.8rem">
          ${slots.map(p => p ? `<li class="${p.connected ? '' : 'off'}">
            <b>${esc(p.name)}${p.id === me.id ? ' (você)' : ''}</b>
            ${p.id === st.hostId ? '<span class="crown">anfitrião</span>' : ''}
            ${host && p.id !== me.id ? `<button class="x" data-act="kick" data-pid="${p.id}" aria-label="Remover ${esc(p.name)}">✕</button>` : ''}
          </li>` : '<li class="empty">Lugar vago</li>').join('')}
        </ul>
      </div>
      <div class="limits">
        <div class="section-title"><h2>Seus limites</h2></div>
        <p>Ninguém vê o que você marca aqui. Categorias bloqueadas somem da partida para todos.</p>
        <div class="roster">
          ${cats.map(c => `<button class="chip red" data-act="veto" data-cat="${c.id}" aria-pressed="${me.prefs.veto.includes(c.id)}" title="${esc(c.desc)}">${esc(c.name)}</button>`).join('')}
        </div>
        <label class="toggle"><input type="checkbox" data-change="protect" ${me.prefs.protect ? 'checked' : ''}><span><b>Não me exponha</b><small>Cartas com seu nome saem do monte e você não é sorteado nas cartas sobre alguém da sala.</small></span></label>
      </div>
    </section>
    <section>
      <div>
        <div class="section-title"><h2>Modo de jogo</h2>${host ? '' : '<span>O anfitrião escolhe</span>'}</div>
        <div class="modes" style="margin-top:.8rem">
          ${Object.entries(st.modes).map(([k, v]) => `<button class="mode" data-act="set" data-k="mode" data-v="${k}" aria-pressed="${s.mode === k}" ${dis}><b>${esc(v)}</b><small>${MODE_INFO[k]}</small></button>`).join('')}
        </div>
      </div>
      <div class="opts">
        ${stepper('Cartas na mão', 'handSize', s.handSize, 4, 12, host)}
        ${stepper('Pontos pra vencer', 'target', s.target, 3, 20, host)}
        <div class="field"><span>Tempo por rodada</span>
          <select class="input" data-change="timer" ${dis}>${TIMERS.map(t => `<option value="${t}" ${s.timer === t ? 'selected' : ''}>${t ? t + ' segundos' : 'Sem relógio'}</option>`).join('')}</select>
        </div>
      </div>
      ${packs.length > 1 ? `<div><div class="section-title"><h2>Pacotes</h2></div><div class="roster" style="margin-top:.7rem">
        ${packs.filter(p => p.enabled !== false).map(p => `<button class="chip" data-act="pack" data-id="${p.id}" aria-pressed="${s.packs.includes(p.id)}" ${dis}>${esc(p.name)} <small style="opacity:.6">${p.count}</small></button>`).join('')}
      </div></div>` : ''}
      ${custom ? `
      <div><div class="section-title"><h2>Categorias</h2><span>${s.cats.length} de ${cats.length}</span></div>
        <div class="roster" style="margin-top:.7rem">
          ${cats.filter(c => !c.disabled).map(c => `<button class="chip" data-act="cat" data-cat="${c.id}" aria-pressed="${s.cats.includes(c.id)}" ${dis}>${esc(c.name)}</button>`).join('')}
        </div></div>
      <div class="opts">
        <div class="field"><span>Intensidade mínima</span>${seg('minI', s.minI, host)}</div>
        <div class="field"><span>Intensidade máxima</span>${seg('maxI', s.maxI, host)}</div>
        <div class="field"><span>Cartas sobre o grupo: ${Math.round(s.personal * 100)}%</span><input type="range" min="0" max="100" step="5" value="${Math.round(s.personal * 100)}" data-change="personal" ${dis} aria-label="Proporção de cartas sobre o grupo"></div>
      </div>
      <div class="opts">
        <label class="toggle"><input type="checkbox" data-change="events" ${s.events ? 'checked' : ''} ${dis}><span><b>Eventos caóticos</b><small>Rodada dobrada, troca de mãos, dedo-duro e outras surpresas.</small></span></label>
        <label class="toggle"><input type="checkbox" data-change="ghost" ${s.ghost ? 'checked' : ''} ${dis}><span><b>O Fantasma</b><small>Joga uma carta aleatória por rodada. Se ele vencer a partida, todos perdem.</small></span></label>
      </div>` : ''}
      <div class="start-bar">
        ${host ? `<button class="btn primary big" data-act="start" ${st.players.length < 3 ? 'disabled' : ''}>Começar partida</button>` : ''}
        <p>${host ? 'Deixe esta aba aberta e a tela ligada: a sala roda no seu aparelho. ' : ''}${st.players.length < 3 ? `Faltam ${3 - st.players.length} pra começar.` : host ? 'Todo mundo dentro? Começa quando quiser.' : 'Esperando o anfitrião começar.'}${st.vetoCount ? ` ${st.vetoCount} ${st.vetoCount > 1 ? 'pessoas bloquearam' : 'pessoa bloqueou'} alguma categoria.` : ''}</p>
      </div>
    </section>
  </main>`;
}

function stepper(label, k, v, lo, hi, host) {
  return `<div class="field"><span>${label}</span><div class="stepper">
    <button data-act="set" data-k="${k}" data-v="${v - 1}" ${!host || v <= lo ? 'disabled' : ''} aria-label="Menos">−</button>
    <output>${v}</output>
    <button data-act="set" data-k="${k}" data-v="${v + 1}" ${!host || v >= hi ? 'disabled' : ''} aria-label="Mais">+</button></div></div>`;
}
function seg(k, v, host) {
  const names = { 1: 'Leve', 2: 'Ácido', 3: 'Brutal' };
  return `<div class="seg">${[1, 2, 3].map(i => `<button data-act="set" data-k="${k}" data-v="${i}" aria-pressed="${v === i}" ${host ? '' : 'disabled'}>${names[i]}</button>`).join('')}</div>`;
}

// ---------------------------------------------------------------- mesa
function gameView(st) {
  const r = st.round, me = st.me;
  const isJudge = r && r.judgeId === me.id;
  const judge = r && st.players.find(p => p.id === r.judgeId);
  let main = '';
  let handMode = 'locked';
  let handNote = '';

  if (st.phase === 'paused' || !r) {
    main = `<div class="status"><h2>Partida pausada</h2><p>Precisa de pelo menos dois jogadores conectados. Volta sozinha quando alguém reconectar.</p></div>`;
  } else if (st.phase === 'playing') {
    const fills = r.iPlayed ? (r.myCards || []).map(c => c.text) : S.sel.map(u => (me.hand.find(c => c.uid === u) || {}).text).filter(Boolean);
    const pending = st.players.filter(p => p.waiting || p.played);
    let status;
    if (isJudge) status = `<h2>Você é o Grão-Mestre</h2><p>Leia a pergunta em voz alta. As respostas chegam anônimas.</p>`;
    else if (!r.iEligible) status = `<h2>Você chegou no meio da rodada</h2><p>Sua mão já está pronta. Você joga na próxima.</p>`;
    else if (r.iPlayed) status = `<h2>Carta na mesa</h2><p>Agora é torcer. ${esc(judge.name)} decide quando todos jogarem.</p>`;
    else {
      status = `<h2>${r.q.pick > 1 ? `Escolha ${r.q.pick} cartas, na ordem` : 'Escolha sua resposta'}</h2><p>${esc(judge.name)} é o Grão-Mestre desta rodada.</p>`;
      handMode = 'open';
    }
    if (isJudge) handNote = 'Você não joga nesta rodada';
    main = `
      <div class="stage-row">
        ${card('q', r.q.text, { pick: r.q.pick, big: true, fills })}
        <div class="status">
          ${eventBox(r)}
          <div>${status}</div>
          <div><p style="margin-bottom:.5rem">${r.played} de ${r.eligible} jogaram</p>
          <div class="waiting-list">${pending.map(p => `<span class="${p.played ? 'done' : ''}" ${p.connected || p.played ? '' : 'style="opacity:.4" title="Desconectado"'}>${esc(p.name)}</span>`).join('')}</div></div>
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
        <div class="result-who"><span class="nm">${esc(win ? win.author : '—')}</span><span class="pts">+${r.points} ${r.points > 1 ? 'pontos' : 'ponto'}</span></div>
        <p>${ghost ? 'O Fantasma venceu a rodada. Vergonha coletiva.' : r.autoPick ? 'O destino escolheu porque o Grão-Mestre dormiu.' : `Escolhida por ${esc(judge ? judge.name : '—')}.`}${win && win.auto ? ' A carta foi jogada no automático, e mesmo assim ganhou.' : ''}</p>
        <div class="countdown"><i data-until="${r.resultUntil}" data-span="9000"></i></div>
        ${isJudge || me.isHost ? `<div><button class="btn" data-act="next">Próxima rodada</button></div>` : ''}`;
    } else if (isJudge) {
      status = allUp
        ? `<h2>Escolha a melhor</h2><p>Toque na resposta vencedora e confirme.</p>
           ${S.chosen ? `<div><button class="btn primary big" data-act="pick">Dar o ponto</button></div>` : ''}`
        : `<h2>Revele as respostas</h2><p>Toque em cada carta para virar. Leia em voz alta, com a pergunta.</p>
           <div><button class="btn" data-act="reveal-all">Virar todas</button></div>`;
    } else {
      status = `<h2>${esc(judge ? judge.name : 'O Grão-Mestre')} está julgando</h2><p>${allUp ? 'Todas viradas. Agora é com ele.' : 'As cartas estão sendo reveladas.'}</p>`;
    }
    main = `
      <div class="stage-row">
        ${card('q', r.q.text, { pick: r.q.pick, big: true, fills: win ? win.cards : ((r.subs.find(s => s.id === S.chosen) || {}).cards || []) })}
        <div class="status">${eventBox(r)}<div style="display:grid;gap:.9rem">${status}</div></div>
      </div>
      <div class="subs">${r.subs.map(s => subView(s, r, isJudge, result)).join('')}</div>`;
    if (result) markSealed(r);
  }

  const canMull = me.mulligan && !(st.phase === 'playing' && r && r.iPlayed);
  return `
  <main class="table">
    <div class="stage">${main}</div>
    <aside class="rail">${railContent(st)}</aside>
  </main>
  <section class="hand-wrap ${handMode === 'open' ? 'live' : ''}" aria-label="Sua mão">
    <div class="hand-head">
      <span class="label">Sua mão</span>
      <span class="sub">${handNote || (handMode === 'open' ? `${S.sel.length} de ${r.q.pick} escolhida${r.q.pick > 1 ? 's' : ''}` : '')}</span>
      <span class="spacer"></span>
      ${canMull ? `<button class="btn ghost small" data-act="mulligan" title="Troca todas as cartas da mão. Uma vez por partida.">Renegar a mão</button>` : ''}
      ${handMode === 'open' && S.sel.length ? `<button class="btn ghost small" data-act="clear-sel">Limpar</button>` : ''}
      ${handMode === 'open' ? `<button class="btn primary" data-act="play" ${S.sel.length === r.q.pick ? '' : 'disabled'}>${r.q.pick > 1 ? 'Jogar cartas' : 'Jogar carta'}</button>` : ''}
    </div>
    <div class="hand ${handMode === 'open' ? '' : 'locked'}" role="listbox" aria-multiselectable="${r && r.q.pick > 1}">
      ${me.hand.map(c => {
        const idx = S.sel.indexOf(c.uid);
        return card('a', c.text, { cls: idx >= 0 ? 'sel' : '', attrs: `role="option" aria-selected="${idx >= 0}" tabindex="${handMode === 'open' ? 0 : -1}" data-act="${handMode === 'open' ? 'sel' : ''}" data-uid="${c.uid}"`, order: idx >= 0 && r.q.pick > 1 ? idx + 1 : null, tag: 'button' });
      }).join('')}
    </div>
  </section>`;
}

function eventBox(r) {
  if (!r.event) return '';
  const key = r.n + r.event.id;
  const anim = S.eventShown === key ? ' style="animation:none"' : '';
  S.eventShown = key;
  return `<div class="event"${anim}><strong>${esc(r.event.name)}</strong><span>${esc(r.event.desc)}</span></div>`;
}

function markSealed(r) { S.sealedNext = r.winnerSub; }

function subView(s, r, isJudge, result) {
  const chosen = result ? s.id === r.winnerSub : S.chosen === s.id;
  const cls = ['sub', s.revealed ? 'revealed' : '', isJudge && !result ? 'clickable' : '', chosen ? 'chosen' : '', result && !chosen ? 'loser' : ''].join(' ');
  const act = isJudge && !result ? (s.revealed ? 'choose' : 'reveal') : '';
  const fresh = s.revealed && !S.seen.has(s.id);
  if (s.revealed) S.seen.add(s.id);
  const stack = (s.cards || Array.from({ length: r.q.pick })).map(t => `
    <div class="flip ${s.revealed && !fresh ? 'is-up' : ''}" ${fresh ? 'data-fresh' : ''}>
      <div class="flip-inner">
        <div class="face">${backCard()}</div>
        <div class="face front">${t ? card('a', t) : ''}</div>
      </div>
    </div>`).join('');
  let seal = '';
  if (result && chosen) {
    const animate = S.sealed !== s.id;
    S.sealed = s.id;
    seal = `<div class="seal" ${animate ? '' : 'style="animation:none"'} aria-hidden="true"><span>${esc(s.author || '')}<small>+${r.points}</small></span></div>`;
  }
  return `<div class="${cls}" ${act ? `data-act="${act}" data-sub="${s.id}" role="button" tabindex="0" aria-label="${s.revealed ? 'Escolher esta resposta' : 'Revelar carta'}"` : ''}>
    ${seal}<div class="stack">${stack}</div>
    ${result && s.author ? `<span class="author">de <b>${esc(s.author)}</b>${s.auto ? ' <span class="auto-tag">(no automático)</span>' : ''}</span>` : ''}
  </div>`;
}

function backCard() {
  return `<div class="card back" aria-hidden="true"><svg class="sigil" viewBox="0 0 64 64">${SIGIL_PATHS}</svg><span class="back-mark">Caos Massônico</span></div>`;
}

function railContent(st) {
  const max = Math.max(st.settings.target, 1);
  const rows = [...st.players].sort((a, b) => b.score - a.score);
  const lead = rows[0] && rows[0].score > 0 ? rows[0].score : -1;
  const judgeId = st.round && st.round.judgeId;
  return `
    <div>
      <h3>Placar</h3>
      <ul class="score">
        ${rows.map(p => `<li class="${p.id === st.me.id ? 'me' : ''} ${p.connected ? '' : 'off'} ${p.score === lead ? 'leader' : ''}">
          <span class="nm"><i class="dot" title="${p.connected ? 'Conectado' : 'Desconectado'}"></i><b>${esc(p.name)}</b>
            ${p.id === judgeId ? '<span class="tag">juiz</span>' : ''}
            ${p.played ? '<span class="tag dim">jogou</span>' : ''}</span>
          <span class="pts">${p.score}</span>
          <span class="bar"><i style="width:${Math.min(100, p.score / max * 100)}%"></i></span>
        </li>`).join('')}
        ${st.ghost ? `<li class="ghost"><span class="nm"><b>O Fantasma</b></span><span class="pts">${st.ghost.score}</span><span class="bar"><i style="width:${Math.min(100, st.ghost.score / max * 100)}%;background:var(--fumaca)"></i></span></li>` : ''}
      </ul>
    </div>
    <div>
      <h3>Histórico</h3>
      ${st.history.length ? `<ul class="hist">${[...st.history].reverse().slice(0, 25).map(h => `<li>
        <span class="ha">${qHTML(h.q, h.answer)}</span>
        <span class="hw">Ponto de <b>${esc(h.winner)}</b>, juiz ${esc(h.judge)}</span></li>`).join('')}</ul>` : '<p style="color:var(--fumaca);margin:0;font-size:.9rem">As vitórias aparecem aqui.</p>'}
    </div>`;
}

// ---------------------------------------------------------------- fim
function overView(st) {
  const rows = [...st.players].sort((a, b) => b.score - a.score);
  const ghost = st.winnerId === 'ghost';
  const w = ghost ? { name: 'O Fantasma' } : st.players.find(p => p.id === st.winnerId) || rows[0];
  const best = [...st.history].reverse().slice(0, 12);
  return `
  <main class="over">
    <section class="champion">
      <span class="lbl">${ghost ? 'Ninguém venceu. Venceu' : 'Grão-Mestre supremo da partida'}</span>
      <span class="nm">${esc(w ? w.name : '—')}</span>
      ${ghost ? '<p style="color:var(--fumaca)">O Fantasma fez mais pontos do que vocês jogando cartas aleatórias. Reflitam.</p>' : ''}
      <ol class="podium">${rows.map(p => `<li><b>${esc(p.name)}</b><span>${p.score} pts</span></li>`).join('')}</ol>
      <div style="display:flex;gap:.6rem;flex-wrap:wrap">
        ${st.me.isHost ? `<button class="btn primary big" data-act="start">Revanche</button><button class="btn big" data-act="restart">Voltar ao lobby</button>` : '<p style="color:var(--fumaca)">O anfitrião decide se tem revanche.</p>'}
      </div>
    </section>
    <section class="moments">
      <div class="section-title"><h2>Melhores momentos</h2><span>${st.history.length} rodadas</span></div>
      ${best.map(h => `<div class="moment"><p>${qHTML(h.q, h.answer)}</p><small>Ponto de ${esc(h.winner)}, juiz ${esc(h.judge)}</small></div>`).join('') || '<p class="empty-note">Nenhuma rodada terminou.</p>'}
    </section>
  </main>`;
}

// ---------------------------------------------------------------- regras
function rulesPage() {
  return `<main class="page">
    <a class="btn ghost small backlink" href="#/">Voltar</a>
    <div><h1>Como jogar</h1><p class="lead">Um celular por pessoa. Uma pessoa cria a sala, o resto entra com o código.</p></div>
    <div class="rules">
      <div><h2>A rodada</h2><ol>
        <li>Um jogador é o Grão-Mestre da vez. Ele lê a carta preta em voz alta.</li>
        <li>Os outros escolhem a carta branca mais engraçada da mão. Algumas perguntas pedem duas cartas, na ordem.</li>
        <li>As respostas chegam embaralhadas e anônimas. O Grão-Mestre vira uma por uma e lê.</li>
        <li>Ele escolhe a melhor. Quem jogou leva o ponto e a autoria é revelada.</li>
        <li>A mão é completada e o próximo da lista vira o Grão-Mestre.</li>
      </ol></div>
      <div><h2>Modos</h2>
        <p><b>Clássico</b>: ácido controlado. <b>Caos</b>: eventos surpresa e o Fantasma. <b>Exposed</b>: quase toda carta cita alguém da sala. <b>Sem Misericórdia</b>: só o pior. <b>Personalizado</b>: o anfitrião ajusta tudo.</p></div>
      <div><h2>Eventos do modo Caos</h2>
        <p>Rodada dobrada vale 2 pontos. Na troca de mãos, todos passam a mão para o lado. No dedo-duro, todas as autorias aparecem no fim. Na roleta, o Grão-Mestre é sorteado. O Fantasma joga uma carta aleatória; se ele chegar na meta, todo mundo perde.</p></div>
      <div><h2>Renegar a mão</h2><p>Uma vez por partida você pode jogar a mão inteira fora e pegar cartas novas.</p></div>
      <div><h2>Limites</h2><p>No lobby, cada pessoa marca as categorias que não quer ver. Ninguém sabe quem marcou. "Não me exponha" tira do monte as cartas com o seu nome. Isso vale também no meio da partida.</p></div>
      <div><h2>Quem cria a sala</h2><p>A sala roda no aparelho de quem criou. Deixe a aba aberta e a tela ligada até o fim. Se a aba fechar, a partida para; abra o jogo de novo no mesmo aparelho e ela volta de onde estava, e os outros reconectam sozinhos.</p></div>
      <div><h2>Caiu a conexão?</h2><p>Abra o jogo de novo no mesmo aparelho. Você volta para a mesma cadeira com a mesma mão. Se o Grão-Mestre sumir por 30 segundos, a rodada é anulada e as cartas voltam.</p></div>
      <div><h2>Cartas e estatísticas</h2><p>A Oficina e as estatísticas ficam salvas no aparelho. Quem cria a sala usa as cartas do próprio aparelho. Para levar cartas novas pra outro aparelho, baixe o backup na Oficina e importe lá.</p></div>
    </div>
  </main>`;
}

// ============================================================== interação
app.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || !app.contains(el)) return oficinaClick(e);
  const act = el.dataset.act;
  if (!act) return;
  const st = S.state;
  switch (act) {
    case 'pick-name': S.name = el.dataset.name; localStorage.setItem('caos.name', S.name); document.getElementById('name').value = ''; app.querySelectorAll('[data-act="pick-name"]').forEach(b => b.setAttribute('aria-pressed', b === el)); return;
    case 'create': {
      const n = currentName(); if (!n) return toast('Escolha um nome primeiro.', true);
      localStorage.setItem('caos.name', n); S.name = n;
      return net.createRoom(n).catch(err => toast(err.message, true));
    }
    case 'copy': navigator.clipboard.writeText(el.dataset.text).then(() => toast('Convite copiado.'), () => toast(el.dataset.text)); return;
    case 'share': navigator.share({ title: 'Caos Massônico', text: 'Entra na sala. Vai doer.', url: el.dataset.text }).catch(() => {}); return;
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
    case 'kick': if (confirm('Remover este jogador da sala?')) send({ t: 'kick', pid: el.dataset.pid }); return;
    case 'leave': {
      const host = st && st.me && st.me.isHost;
      if (!confirm(host ? 'Encerrar a sala para todo mundo?' : 'Sair da sala? Sua pontuação fica pra trás.')) return;
      send({ t: 'leave' });
      S.leaving = true;
      setTimeout(() => net.close(), host ? 800 : 300);
      session.clear(); S.state = null; S.hostMenu = false; S.sheet = false; return render();
    }
    case 'sel': {
      const u = el.dataset.uid; const pick = st.round.q.pick;
      if (S.sel.includes(u)) S.sel = S.sel.filter(x => x !== u);
      else if (pick === 1) S.sel = [u];
      else if (S.sel.length < pick) S.sel = [...S.sel, u];
      else S.sel = [...S.sel.slice(1), u];
      return render();
    }
    case 'clear-sel': S.sel = []; return render();
    case 'play': if (S.sel.length === st.round.q.pick) send({ t: 'play', cards: S.sel }); return;
    case 'reveal': return send({ t: 'reveal', sub: el.dataset.sub });
    case 'reveal-all': return send({ t: 'reveal', sub: '*' });
    case 'choose': S.chosen = el.dataset.sub; return render();
    case 'pick': if (S.chosen) send({ t: 'pick', sub: S.chosen }); return;
    case 'next': return send({ t: 'next' });
    case 'mulligan': if (confirm('Trocar a mão inteira? Só dá pra fazer isso uma vez por partida.')) send({ t: 'mulligan' }); return;
    case 'sheet': S.sheet = !S.sheet; return render();
    case 'host-menu': S.hostMenu = !S.hostMenu; return render();
    case 'skip': S.hostMenu = false; return send({ t: 'skip' });
    case 'end': if (confirm('Encerrar a partida agora? Quem estiver na frente vence.')) { S.hostMenu = false; send({ t: 'end' }); } return;
    case 'restart': if (confirm('Zerar o placar e voltar ao lobby?')) { S.hostMenu = false; send({ t: 'restart' }); } return;
    default: return oficinaClick(e);
  }
});

app.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role="button"][data-act]')) { e.preventDefault(); e.target.click(); }
  if (e.key === 'Escape' && (S.sheet || S.hostMenu)) { S.sheet = false; S.hostMenu = false; render(); }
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

app.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.dataset.form === 'join') {
    const code = document.getElementById('code').value.trim().toUpperCase();
    const n = currentName();
    if (!n) return toast('Escolha um nome primeiro.', true);
    if (code.length !== 5) return toast('O código tem 5 letras.', true);
    localStorage.setItem('caos.name', n); S.name = n;
    return net.joinRoom(code, n);
  }
  oficinaSubmit(e);
});

// relógios e barras de contagem
function tickClock() {
  const now = Date.now() + S.offset;
  for (const el of document.querySelectorAll('[data-deadline]')) {
    const left = Math.max(0, Math.ceil((+el.dataset.deadline - now) / 1000));
    el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    el.classList.toggle('low', left <= 10);
  }
  for (const el of document.querySelectorAll('[data-until]')) {
    const left = Math.max(0, +el.dataset.until - now);
    el.style.width = `${(left / +el.dataset.span) * 100}%`;
  }
}
setInterval(tickClock, 250);

window.addEventListener('hashchange', () => { S.sheet = false; render(); window.scrollTo(0, 0); });
S.catalog = localCatalog();
render();
net.resume();

export { S, render };
