// Peças visuais compartilhadas.
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const SIGIL = '<svg class="sigil" viewBox="0 0 64 64" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="square"><path d="M32 6 13 52M32 6l19 46M7 33l25 24 25-24"/></g><circle cx="32" cy="31" r="6" fill="currentColor"/></svg>';

// Encaixa as respostas nas lacunas da pergunta.
function adapt(fill, atStart) {
  let f = String(fill).trim().replace(/[.!]+$/, '');
  if (!atStart && /^[A-ZÀ-Ú][a-zà-ú]/.test(f) && !/^(O|A|Os|As)\s[A-ZÀ-Ú]/.test(f)) {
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

export function card(type, text, o = {}) {
  const tag = o.tag || 'div';
  const isQ = type === 'q';
  const body = isQ ? qHTML(text, o.fills || []) : esc(text);
  const cls = ['card', isQ ? 'black' : 'white', o.big ? 'q-big' : '', o.cls || ''].join(' ');
  return `<${tag} class="${cls}" ${o.attrs || ''}${tag === 'button' ? ' type="button"' : ''}>
    <span class="txt">${body}</span>
    ${o.order ? `<span class="order">${o.order}</span>` : ''}
    <span class="foot"><span class="mark">Caos Massônico</span>${isQ && o.pick > 1 ? `<span class="pick">Escolha ${o.pick}</span>` : ''}</span>
  </${tag}>`;
}

export function toast(msg, err) {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = 'toast' + (err ? ' err' : '');
  el.textContent = msg;
  box.appendChild(el);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => el.remove(), err ? 4200 : 3200);
}
