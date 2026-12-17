// Oficina de cartas (admin) e Estatísticas.
import { esc, toast, card, ask, logo, avatar } from './ui.js';
import * as admin from './engine/admin.js';

const INT = { 1: 'Leve', 2: 'Ácido', 3: 'Brutal' };
const O = {
  ok: true, tab: 'cards',
  cards: null, catalog: null, editing: null, creating: false,
  f: { type: '', cat: '', pack: '', q: '', show: 'active' }, limit: 80,
};
let mount = null;

// Mesmo formato de antes, mas tudo roda neste aparelho.
async function api(path, opts = {}) {
  const [what, id] = path.split('/');
  const m = opts.method || 'GET';
  const b = opts.body || {};
  if (what === 'check') return { ok: true };
  if (what === 'cards') {
    if (m === 'GET') return { cards: admin.listCards() };
    if (m === 'POST') return { card: admin.createCard(b) };
    if (m === 'PUT') return admin.updateCard(id, b);
    if (m === 'DELETE') return admin.deleteCard(id);
  }
  if (what === 'packs') {
    if (m === 'POST') return { pack: admin.createPack(b.name) };
    if (m === 'PUT') return admin.updatePack(id, b);
    if (m === 'DELETE') return admin.deletePack(id);
  }
  if (what === 'categories') return admin.setDisabledCats(b.disabled);
  if (what === 'stats') return admin.resetStats();
  if (what === 'export') return admin.exportData();
  if (what === 'import') return { imported: admin.importData(b.data, b.name) };
  throw new Error('Ação desconhecida.');
}

async function load() {
  O.cards = admin.listCards();
  O.catalog = admin.catalog();
}

const draw = () => mount && renderOficina(mount);

export function renderOficina(el) {
  mount = el;
  if (!O.cards) { load(); }
  const tabs = [['cards', 'Cartas'], ['packs', 'Pacotes'], ['cats', 'Categorias'], ['data', 'Dados']];
  el.innerHTML = `<main class="page">
    <div class="page-top">${logo({ cls: 'sm' })}<a class="btn ghost small" href="#/">Voltar ao início</a></div>
    <header class="page-head"><h1 class="h-display">Oficina de cartas</h1>
      <p class="note">${O.catalog.totals.q} perguntas e ${O.catalog.totals.a} respostas ativas, ${O.catalog.totals.personal} sobre o grupo. O que você muda aqui fica salvo neste aparelho e vale nas salas criadas daqui.</p></header>
    <div class="tabs" role="tablist" aria-label="Seções da Oficina">${tabs.map(([k, v]) => `<button role="tab" aria-selected="${O.tab === k}" data-oact="tab" data-v="${k}">${v}</button>`).join('')}</div>
    ${O.tab === 'cards' ? cardsTab() : O.tab === 'packs' ? packsTab() : O.tab === 'cats' ? catsTab() : dataTab()}
  </main>`;
}

function catName(id) { const c = O.catalog.cats.find(c => c.id === id); return c ? c.name : id; }
function packName(id) { const p = O.catalog.packs.find(p => p.id === id); return p ? p.name : id; }

function cardForm(c, mode) {
  const cats = O.catalog.cats, packs = O.catalog.packs;
  const type = c ? c.type : (O.draftType || 'a');
  return `<form class="panel" data-oform="${mode}" data-id="${c ? c.id : ''}" style="gap:1rem">
    <h2 class="h-sec">${c ? 'Editar carta' : 'Nova carta'}</h2>
    <div class="preview-row">
      <div data-preview>${card(type, (c ? c.text : '') || (type === 'q' ? 'Sua pergunta com uma lacuna: ____.' : 'Sua resposta aqui.'), { pick: (((c ? c.text : '') || '').match(/_{3,}/g) || []).length > 1 ? 2 : 1 })}</div>
      <div style="flex:1;min-width:240px;display:grid;gap:.8rem">
    <div class="edit-grid">
      <label class="field"><span>Tipo</span><select class="input" name="type" data-live-type ${c ? 'disabled' : ''}>
        <option value="q" ${type === 'q' ? 'selected' : ''}>Pergunta (preta)</option>
        <option value="a" ${type === 'a' ? 'selected' : ''}>Resposta (branca)</option></select></label>
      <label class="field"><span>Categoria</span><select class="input" name="cat">${cats.map(x => `<option value="${x.id}" ${c && c.cat === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Intensidade</span><select class="input" name="i">${[1, 2, 3].map(i => `<option value="${i}" ${(c ? c.i : 2) === i ? 'selected' : ''}>${i}. ${INT[i]}</option>`).join('')}</select></label>
    </div>
    <label class="field"><span>Texto. Use ____ para a lacuna (duas lacunas pedem duas cartas), {P} para um jogador da sala e {P2} para outro.</span>
      <textarea class="input" name="text" maxlength="220" required data-live>${esc(c ? c.text : '')}</textarea></label>
    ${!c || !c.builtin ? `<label class="field"><span>Pacote</span><select class="input" name="pack">${packs.filter(p => !p.builtin).map(p => `<option value="${p.id}" ${c && c.pack === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}<option value="casa" ${!packs.some(p => !p.builtin) ? 'selected' : ''}>${packs.some(p => p.id === 'casa') ? '' : 'Novo: '}Cartas da Casa</option></select></label>` : ''}
      </div></div>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap">
      <button class="btn primary" type="submit">${c ? 'Salvar carta' : 'Criar carta'}</button>
      <button class="btn ghost" type="button" data-oact="cancel">Cancelar</button>
      ${c && c.builtin && c.edited ? `<button class="btn ghost" type="button" data-oact="restore" data-id="${c.id}">Voltar ao texto original</button>` : ''}
    </div>
  </form>`;
}

function cardsTab() {
  const f = O.f;
  const q = f.q.trim().toLowerCase();
  const list = O.cards.filter(c => (!f.type || c.type === f.type) && (!f.cat || c.cat === f.cat) && (!f.pack || c.pack === f.pack)
    && (f.show === 'all' || (f.show === 'deleted' ? c.deleted : !c.deleted)) && (!q || c.text.toLowerCase().includes(q)));
  const shown = list.slice(0, O.limit);
  return `
    ${O.creating ? cardForm(null, 'create') : `<div style="display:flex;gap:.6rem;align-items:center;flex-wrap:wrap"><button class="btn primary" data-oact="new">Criar carta</button><span class="note" style="font-size:1rem">Cartas novas entram no pacote que você escolher.</span></div>`}
    <div class="filters">
      <label class="field grow"><span>Buscar</span><input class="input" data-of="q" value="${esc(f.q)}" placeholder="Texto, nome de alguém…"></label>
      <label class="field"><span>Tipo</span><select class="input" data-of="type"><option value="">Todas</option><option value="q" ${f.type === 'q' ? 'selected' : ''}>Perguntas</option><option value="a" ${f.type === 'a' ? 'selected' : ''}>Respostas</option></select></label>
      <label class="field"><span>Categoria</span><select class="input" data-of="cat"><option value="">Todas</option>${O.catalog.cats.map(c => `<option value="${c.id}" ${f.cat === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Pacote</span><select class="input" data-of="pack"><option value="">Todos</option>${O.catalog.packs.map(p => `<option value="${p.id}" ${f.pack === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Mostrar</span><select class="input" data-of="show"><option value="active">Ativas</option><option value="deleted" ${f.show === 'deleted' ? 'selected' : ''}>Apagadas</option><option value="all" ${f.show === 'all' ? 'selected' : ''}>Todas</option></select></label>
    </div>
    <p class="lbl" style="margin:0" aria-live="polite">${list.length} carta${list.length === 1 ? '' : 's'}</p>
    <div class="card-list">
      ${shown.map(c => O.editing === c.id ? `<div class="crow editing">${cardForm(c, 'edit')}</div>` : `
        <div class="crow ${c.deleted ? 'deleted' : ''}">
          <span class="kind ${c.type}" title="${c.type === 'q' ? 'Pergunta' : 'Resposta'}"></span>
          <div><div class="txt">${esc(c.text)}</div>
            <div class="meta"><span class="badge">${esc(catName(c.cat))}</span><span class="badge ${c.i === 3 ? 'red' : ''}">${INT[c.i]}</span><span class="badge line">${esc(packName(c.pack))}</span>
              ${c.edited ? '<span class="badge line">editada</span>' : ''}${c.personal ? '<span class="badge line">sobre o grupo</span>' : ''}${c.wins ? `<span class="badge light">${c.wins} vitória${c.wins > 1 ? 's' : ''}</span>` : ''}</div></div>
          <div class="acts">
            ${c.deleted ? `<button class="btn small" data-oact="restore" data-id="${c.id}">Restaurar</button>` : `
            <button class="btn ghost small" data-oact="edit" data-id="${c.id}">Editar</button>
            <button class="btn ghost small danger" data-oact="del" data-id="${c.id}">Apagar</button>`}
          </div>
        </div>`).join('')}
    </div>
    ${list.length > shown.length ? `<button class="btn" data-oact="more">Mostrar mais ${Math.min(80, list.length - shown.length)}</button>` : ''}
    ${!list.length ? '<div class="empty"><span class="ghost-card" aria-hidden="true"></span><h2 class="h-sec">Nenhuma carta com esses filtros</h2><p>Mude a busca ou os filtros, ou crie a carta que está faltando.</p><button class="btn primary" data-oact="new">Criar carta</button></div>' : ''}`;
}

function packsTab() {
  return `
    <form class="panel" data-oform="pack" style="max-width:520px">
      <h2 class="h-sec">Novo pacote</h2><p>Um pacote agrupa cartas novas. O anfitrião escolhe quais pacotes entram em cada sala.</p>
      <div class="join"><label class="sr" for="pack-name">Nome do pacote</label><input class="input" id="pack-name" name="name" maxlength="40" placeholder="Ex.: Viagem de 2026" required><button class="btn primary" type="submit">Criar pacote</button></div>
    </form>
    <div class="card-list">${O.catalog.packs.map(p => `
      <div class="crow"><span class="kind a"></span>
        <div><div class="txt">${esc(p.name)}</div><div class="meta"><span class="badge">${p.count} cartas</span>${p.builtin ? '<span class="badge line">pacote original</span>' : ''}${p.enabled === false ? '<span class="badge red">desativado</span>' : ''}</div></div>
        <div class="acts">
          <button class="btn ghost small" data-oact="pack-toggle" data-id="${p.id}" data-on="${p.enabled === false ? 1 : 0}">${p.enabled === false ? 'Ativar' : 'Desativar'}</button>
          ${p.builtin ? '' : `<button class="btn ghost small" data-oact="pack-rename" data-id="${p.id}" data-name="${esc(p.name)}">Renomear</button><button class="btn ghost small danger" data-oact="pack-del" data-id="${p.id}">Apagar</button>`}
        </div></div>`).join('')}</div>`;
}

function catsTab() {
  return `<div class="panel"><h2 class="h-sec">Categorias para todas as salas</h2>
    <p>Uma categoria desligada aqui não aparece em nenhuma partida, nem no modo Personalizado. Para limites de uma pessoa só, use "Seus limites" no lobby.</p>
    <div class="cat-list" style="margin-top:.4rem">${O.catalog.cats.map(c => `
      <label class="toggle"><input type="checkbox" data-ocat="${c.id}" ${c.disabled ? '' : 'checked'}><span><b>${esc(c.name)}</b><small>${esc(c.desc)} ${c.count.q} perguntas, ${c.count.a} respostas.</small></span></label>`).join('')}
    </div></div>`;
}

function dataTab() {
  return `<div class="grid2">
    <div class="panel"><h2 class="h-sec">Exportar</h2><p>Baixa pacotes, cartas criadas e edições num arquivo JSON. Importe esse arquivo no aparelho de quem vai criar a sala.</p><div><button class="btn" data-oact="export">Baixar backup</button></div></div>
    <form class="panel" data-oform="import"><h2 class="h-sec">Importar pacote</h2>
      <p>Um backup baixado aqui, ou um JSON com uma lista de cartas: <code>[{"type":"a","text":"...","cat":"absurdo","i":2}]</code>.</p>
      <input class="input" type="file" name="file" accept="application/json" required aria-label="Arquivo JSON">
      <div><button class="btn primary" type="submit">Importar</button></div></form>
    <div class="panel"><h2 class="h-sec">Zerar estatísticas</h2><p>Apaga ranking, histórico de partidas e contagem de vitórias das cartas. Não dá pra desfazer.</p><div><button class="btn danger-solid" data-oact="reset-stats">Zerar estatísticas</button></div></div>
  </div>`;
}

async function act(fn, msg) {
  try { await fn(); await load(); if (msg) toast(msg); } catch (e) { toast(e.message, true); }
  draw();
}

export function oficinaClick(e) {
  const el = e.target.closest('[data-oact]');
  if (!el) return;
  const id = el.dataset.id;
  switch (el.dataset.oact) {
    case 'tab': O.tab = el.dataset.v; O.editing = null; O.creating = false; return draw();
    case 'new': O.creating = true; O.editing = null; O.draftType = 'a'; draw(); window.scrollTo({ top: 0 }); return;
    case 'cancel': O.creating = false; O.editing = null; return draw();
    case 'edit': O.editing = id; O.creating = false; return draw();
    case 'more': O.limit += 80; return draw();
    case 'del': ask({ title: 'Apagar esta carta?', text: 'Cartas do pacote original podem ser restauradas depois em Mostrar: Apagadas.', ok: 'Apagar', danger: true }).then(ok => ok && act(() => api('cards/' + id, { method: 'DELETE' }), 'Carta apagada.')); return;
    case 'restore': O.editing = null; return act(() => api('cards/' + id, { method: 'PUT', body: { restore: true } }), 'Carta restaurada.');
    case 'pack-toggle': return act(() => api('packs/' + id, { method: 'PUT', body: { enabled: el.dataset.on === '1' } }));
    case 'pack-rename': ask({ title: 'Renomear pacote', input: true, value: el.dataset.name || '', placeholder: 'Nome do pacote', ok: 'Renomear' }).then(n => n && act(() => api('packs/' + id, { method: 'PUT', body: { name: n } }), 'Pacote renomeado.')); return;
    case 'pack-del': ask({ title: 'Apagar o pacote?', text: 'O pacote e todas as cartas dele somem deste aparelho. Não dá para desfazer.', ok: 'Apagar pacote', danger: true }).then(ok => ok && act(() => api('packs/' + id, { method: 'DELETE' }), 'Pacote apagado.')); return;
    case 'reset-stats': ask({ title: 'Zerar as estatísticas?', text: 'Ranking, partidas e vitórias das cartas deste aparelho somem. Não dá para desfazer.', ok: 'Zerar', danger: true }).then(ok => ok && act(() => api('stats', { method: 'DELETE' }), 'Estatísticas zeradas.')); return;
    case 'export':
      api('export').then(d => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }));
        a.download = 'caos-entre-amigos-backup.json'; a.click();
      }).catch(err => toast(err.message, true));
  }
}

export function oficinaChange(e) {
  const t = e.target;
  if (t.matches('[data-live-type]')) { O.draftType = t.value; return livePreview(t.form); }
  if (t.dataset.of) { O.f[t.dataset.of] = t.value; O.limit = 80; return draw(); }
  if (t.dataset.ocat) {
    const disabled = [...document.querySelectorAll('[data-ocat]')].filter(x => !x.checked).map(x => x.dataset.ocat);
    act(() => api('categories', { method: 'PUT', body: { disabled } }), 'Categorias atualizadas.');
  }
}

// prévia ao vivo da carta sendo escrita
function livePreview(form) {
  const box = form && form.querySelector('[data-preview]');
  if (!box) return;
  const sel = form.querySelector('[data-live-type]');
  const type = sel ? sel.value : (box.querySelector('.card.black') ? 'q' : 'a');
  const txt = form.querySelector('[data-live]').value.trim() || (type === 'q' ? 'Sua pergunta com uma lacuna: ____.' : 'Sua resposta aqui.');
  box.innerHTML = card(type, txt, { pick: (txt.match(/_{3,}/g) || []).length > 1 ? 2 : 1 });
}

// busca enquanto digita
document.addEventListener('input', e => {
  if (e.target.matches && e.target.matches('[data-live]')) livePreview(e.target.form);
  if (e.target.dataset && e.target.dataset.of === 'q') {
    O.f.q = e.target.value; O.limit = 80;
    clearTimeout(O.qt);
    O.qt = setTimeout(() => {
      const pos = e.target.selectionStart; draw();
      const inp = document.querySelector('[data-of="q"]'); if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
    }, 180);
  }
});

export function oficinaSubmit(e) {
  const form = e.target;
  const kind = form.dataset.oform;
  if (!kind) return;
  const fd = new FormData(form);
  const v = k => fd.get(k);
  if (kind === 'create') return act(async () => { await api('cards', { method: 'POST', body: { type: v('type'), cat: v('cat'), i: v('i'), text: v('text'), pack: v('pack') } }); O.creating = false; }, 'Carta criada.');
  if (kind === 'edit') return act(async () => { await api('cards/' + form.dataset.id, { method: 'PUT', body: { cat: v('cat'), i: v('i'), text: v('text'), ...(v('pack') ? { pack: v('pack') } : {}) } }); O.editing = null; }, 'Carta salva.');
  if (kind === 'pack') return act(() => api('packs', { method: 'POST', body: { name: v('name') } }), 'Pacote criado.');
  if (kind === 'import') {
    const file = fd.get('file');
    return file.text().then(txt => {
      let data; try { data = JSON.parse(txt); } catch { return toast('Esse arquivo não é um JSON válido.', true); }
      act(async () => { const r = await api('import', { method: 'POST', body: { name: file.name, data } }); toast(`${r.imported} cartas importadas.`); });
    });
  }
}

// ============================================================== estatísticas
let statsCache = null;
export function renderStats(el) {
  if (!statsCache) {
    statsCache = admin.stats();
  }
  const d = statsCache;
  statsCache = null;
  const fmt = t => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  el.innerHTML = `<main class="page">
    <div class="page-top">${logo({ cls: 'sm' })}<a class="btn ghost small" href="#/">Voltar ao início</a></div>
    <header class="page-head"><h1 class="h-display">Estatísticas</h1><p class="note">Quem domina a mesa e quais cartas mais destruíram reputações. Contam as partidas hospedadas neste aparelho.</p></header>
    ${d.players.length ? `<div class="panel"><h2 class="h-sec">Ranking</h2>
      <div class="table-wrap"><table class="stats"><thead><tr><th scope="col">Jogador</th><th scope="col">Partidas vencidas</th><th scope="col">Partidas</th><th scope="col">Rodadas vencidas</th><th scope="col">Pontos</th><th scope="col">Vezes de juiz</th></tr></thead>
      <tbody>${d.players.map(p => `<tr><td><span class="pl">${avatar(p.name, { size: 'sm' })}${esc(p.name)}</span></td><td class="big">${p.wins}</td><td>${p.games}</td><td>${p.roundsWon}</td><td>${p.points}</td><td>${p.judged}</td></tr>`).join('')}</tbody></table></div></div>`
      : `<div class="empty"><span class="ghost-card" aria-hidden="true"></span><h2 class="h-sec">Nenhuma partida terminou ainda</h2><p>O ranking aparece quando a primeira partida criada neste aparelho chegar ao fim.</p><a class="btn primary" href="#/">Criar uma sala</a></div>`}
    ${d.topCards.length ? `<div style="display:grid;gap:1.2rem"><h2 class="h-sec">Cartas que mais venceram</h2>
      <div class="top-cards">${d.topCards.slice(0, 10).map(c => card('a', c.text, { order: c.wins, attrs: `title="${c.wins} vitórias"` })).join('')}</div></div>` : ''}
    ${d.matches.length ? `<div class="moments"><h2 class="h-sec">Partidas recentes</h2>
      ${d.matches.map(m => `<div class="moment"><p>${esc(m.winner || 'Sem vencedor')} venceu</p>
        <small>${fmt(m.at)}, ${m.rounds} rodadas, sala ${esc(m.code)}. ${m.players.map(p => `${esc(p.name)} ${p.score}`).join(', ')}</small></div>`).join('')}</div>` : ''}
  </main>`;
}
