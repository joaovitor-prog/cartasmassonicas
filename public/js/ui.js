// Componentes visuais compartilhados: carta, verso, avatar, logo, toasts e diálogo.
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const BRAND = 'Caos Entre Amigos';

// Encaixa as respostas nas lacunas da pergunta.
function adapt(fill, atStart) {
  let f = String(fill).trim().replace(/[.!]+$/, '');
  if (!atStart && /^[A-ZÀ-Ú]([a-zà-ú]|\s)/.test(f)) {
    // "Um áudio..." vira "um áudio..." no meio da frase, mas nomes próprios ficam
    const first = f.split(/\s/)[0];
    const common = /^(Um|Uma|Uns|Umas|O|A|Os|As|Ser|Ter|Fazer|Ficar|Dar|Pedir|Mandar|Chorar|Dormir|Usar|Fingir|Voltar|Ir|Ver|Cantar|Pagar|Abrir|Rir|Errar|Vender|Viver|Morrer|Transar|Gemer|Gozar|Sentar|Ouvir|Contar|Curtir|Visualizar|Falar|Aparecer|Elogiar|Levar|Votar|Trocar|Stalkear|Conhecer|Culpar|Responder|Tropeçar|Discursar|Ensaiar|Postar|Explicar|Desistir|Achar|Perder|Lavar|Pegar|Esquecer|Fazer|Medir|Broxar|Durar|Ressuscitar|Brigar|Reencarnar|Rezar|Expulsar|Uma?)$/;
    if (common.test(first)) f = f[0].toLowerCase() + f.slice(1);
  }
  return f;
}

export function qHTML(text, fills = []) {
  const parts = String(text).split(/_{3,}/);
  if (parts.length === 1) {
    return esc(text) + (fills.length ? ' ' + fills.map(f => `<span class="fillin">${esc(f)}</span>`).join(' ') : '');
  }
  let out = '';
  parts.forEach((p, i) => {
    out += esc(p);
    if (i < parts.length - 1) {
      const f = fills[i];
      const before = out.replace(/<[^>]+>/g, '').trim();
      const atStart = before === '' || /(&quot;|“)$/.test(before) || /[.!?]$/.test(before);
      out += f ? `<span class="fillin">${esc(adapt(f, atStart))}</span>` : '<span class="blank"></span>';
    }
  });
  return out;
}

// Logo de bilhete de resgate: cada letra recortada de um lugar diferente.
export function logo(o = {}) {
  const sub = o.sub === false ? '' : `<span class="logo-sub">entre amigos</span>`;
  return `<span class="logo ${o.cls || ''}" ${o.label === false ? 'aria-hidden="true"' : `role="img" aria-label="${BRAND}"`}>
    <span class="logo-tiles" aria-hidden="true"><i>C</i><i>A</i><i>O</i><i>S</i></span>${sub}</span>`;
}

const MINI = '<span class="mini-logo" aria-hidden="true"><i>C</i><i>A</i><i>O</i><i>S</i></span>';

export function card(type, text, o = {}) {
  const tag = o.tag || 'div';
  const isQ = type === 'q';
  const body = isQ ? qHTML(text, o.fills || []) : esc(text);
  const cls = ['card', isQ ? 'black' : 'white', o.big ? 'q-big' : '', o.cls || ''].join(' ');
  return `<${tag} class="${cls}" ${o.attrs || ''}${tag === 'button' ? ' type="button"' : ''}>
    <span class="txt">${body}</span>
    ${o.order ? `<span class="order">${o.order}</span>` : ''}
    <span class="foot">${MINI}${isQ && o.pick > 1 ? `<span class="pick">Escolha ${o.pick}</span>` : ''}</span>
  </${tag}>`;
}

export function cardBack() {
  return `<div class="card back" aria-hidden="true"><span class="back-pattern"></span>${logo({ sub: false, label: false, cls: 'back-logo' })}</div>`;
}

// Avatar determinístico: a mesma pessoa tem sempre a mesma ficha.
function hashStr(s) { let h = 2166136261; for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
export function initials(name) {
  const w = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (w.length > 1) return (w[0][0] + w[1][0]).toUpperCase();
  return (w[0] || '?').slice(0, 2).toUpperCase();
}
export function avatar(name, o = {}) {
  if (o.ghost) return `<span class="av av-ghost ${o.size || ''}" aria-hidden="true"><span>?</span></span>`;
  const h = hashStr(String(name).toLowerCase());
  const pat = h % 6, col = (h >>> 3) % 4, rot = ((h >>> 6) % 11) - 5;
  return `<span class="av av-p${pat} av-c${col} ${o.size || ''}" style="--rot:${rot}deg" aria-hidden="true"><span>${esc(initials(name))}</span></span>`;
}

// ---------------------------------------------------------------- toasts
export function toast(msg, err) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast' + (err ? ' err' : '');
  el.setAttribute('role', err ? 'alert' : 'status');
  el.innerHTML = `<i class="toast-ico" aria-hidden="true">${err ? '!' : ''}</i><span>${esc(msg)}</span>`;
  box.appendChild(el);
  while (box.children.length > 3) box.firstChild.remove();
  const M = window.Motion;
  if (M && !document.documentElement.classList.contains('reduce')) M.animate(el, { opacity: [0, 1], y: [16, 0], scale: [.96, 1] }, { type: 'spring', visualDuration: .3, bounce: .25 });
  setTimeout(() => {
    if (M && !document.documentElement.classList.contains('reduce')) M.animate(el, { opacity: 0, y: 8 }, { duration: .2 }).then(() => el.remove());
    else el.remove();
  }, err ? 4400 : 3200);
}

// ---------------------------------------------------------------- diálogo
// ask({ title, text, ok, danger, input }) devolve true/false, ou o texto digitado.
export function ask(o) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'modal';
    d.innerHTML = `<form method="dialog" class="modal-box">
      <h2>${esc(o.title)}</h2>
      ${o.text ? `<p>${esc(o.text)}</p>` : ''}
      ${o.input ? `<input class="input" name="v" maxlength="${o.max || 40}" value="${esc(o.value || '')}" placeholder="${esc(o.placeholder || '')}" required aria-label="${esc(o.title)}">` : ''}
      <div class="modal-acts">
        <button class="btn ghost" value="cancel" type="submit" formnovalidate>${esc(o.cancel || 'Cancelar')}</button>
        <button class="btn ${o.danger ? 'danger-solid' : 'primary'}" value="ok" type="submit">${esc(o.ok || 'Confirmar')}</button>
      </div></form>`;
    document.body.appendChild(d);
    const inp = d.querySelector('input');
    d.addEventListener('close', () => {
      const ok = d.returnValue === 'ok';
      const v = inp ? inp.value.trim() : '';
      d.remove();
      resolve(o.input ? (ok && v ? v : null) : ok);
    });
    d.showModal();
    const M = window.Motion;
    if (M && !document.documentElement.classList.contains('reduce')) M.animate(d.querySelector('.modal-box'), { opacity: [0, 1], scale: [.94, 1], y: [12, 0] }, { type: 'spring', visualDuration: .28, bounce: .2 });
    (inp || d.querySelector('[value=ok]')).focus();
  });
}
