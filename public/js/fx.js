// Camada de animação.
// Divisão de responsabilidades, para ninguém brigar pela mesma propriedade:
// - CSS: estados que persistem (hover, selecionada, bloqueada) e o giro 3D das cartas.
// - Motion: entradas, saídas, voo da carta para a mesa, placar e retorno de ações.
// - GSAP: sequências coordenadas (distribuir cartas, anúncio do vencedor).
import { esc, qHTML, avatar } from './ui.js';

const M = () => window.Motion;
const G = () => window.gsap;
const root = document.documentElement;
const mqReduce = matchMedia('(prefers-reduced-motion: reduce)');
const mqFine = matchMedia('(hover: hover) and (pointer: fine)');

// ------------------------------------------------------------ preferências
// 'auto' segue o sistema; 'lite' corta 3D, brilho e sequências longas.
export function fxPref() { return localStorage.getItem('caos.fx') || 'auto'; }
export function setFxPref(v) { localStorage.setItem('caos.fx', v); apply(); }
function weakDevice() {
  const mem = navigator.deviceMemory, cores = navigator.hardwareConcurrency;
  return (mem && mem <= 2) || (cores && cores <= 2);
}
function apply() {
  const p = fxPref();
  const reduce = mqReduce.matches;
  const lite = reduce || p === 'lite' || (p === 'auto' && weakDevice());
  root.classList.toggle('reduce', reduce);
  root.classList.toggle('lite', lite);
  root.classList.toggle('fine', mqFine.matches && !lite);
}
apply();
mqReduce.addEventListener('change', apply);
mqFine.addEventListener('change', apply);

export const reduced = () => root.classList.contains('reduce');
export const lite = () => root.classList.contains('lite');
const can = () => M() && !reduced();

// ------------------------------------------------------------ entradas
export function enter(els, o = {}) {
  const list = [...els].filter(Boolean);
  if (!list.length || !can()) return;
  const m = M();
  m.animate(list, { opacity: [0, 1], y: [o.y ?? 14, 0], scale: [o.scale ?? .96, 1] },
    { type: 'spring', visualDuration: o.d ?? .42, bounce: o.bounce ?? .22, delay: m.stagger(o.stagger ?? .045, { startDelay: o.delay || 0 }) });
}

export function pop(el, o = {}) {
  if (!el || !can()) return;
  M().animate(el, { scale: [o.from ?? .9, 1] }, { type: 'spring', visualDuration: .35, bounce: .45 });
}

export function shake(el) {
  if (!el || !can()) return;
  M().animate(el, { x: [0, -7, 7, -5, 5, 0] }, { duration: .38 });
}

// troca de tela: a nova tela sobe suavemente
export function screenIn(el) {
  if (!el || !can()) return;
  M().animate(el, { opacity: [0, 1], y: [10, 0] }, { duration: .32, ease: [.16, 1, .3, 1] });
}

// ------------------------------------------------------------ distribuir rodada
export function dealRound(app) {
  const g = G();
  const q = app.querySelector('.stage .q-slot');
  const hand = [...app.querySelectorAll('.hand .slot')];
  if (!g || reduced()) return;
  const tl = g.timeline({ defaults: { ease: 'power3.out' } });
  if (q) tl.fromTo(q, { y: -60, rotate: -9, opacity: 0, scale: .92 }, { y: 0, rotate: 0, opacity: 1, scale: 1, duration: .6, clearProps: 'transform,opacity' });
  if (hand.length && !lite()) tl.fromTo(hand, { y: 90, opacity: 0, rotate: 6 }, { y: 0, opacity: 1, rotate: 0, duration: .5, stagger: .045, clearProps: 'transform,opacity' }, '-=.35');
  const steps = app.querySelector('.phase-steps');
  if (steps) tl.fromTo(steps, { opacity: 0, x: -12 }, { opacity: 1, x: 0, duration: .35, clearProps: 'transform,opacity' }, '<');
}

// ------------------------------------------------------------ carta voando para a mesa
// Clona as cartas escolhidas e manda a cópia até a carta de pergunta.
export function flyToTable(cards, target) {
  if (!cards.length || !target || !can()) return Promise.resolve();
  const layer = document.getElementById('fx');
  const t = target.getBoundingClientRect();
  const flights = cards.map((c, i) => {
    const r = c.getBoundingClientRect();
    const ghost = c.cloneNode(true);
    ghost.classList.add('flying');
    ghost.removeAttribute('data-act');
    Object.assign(ghost.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', margin: 0, zIndex: 80 });
    layer.appendChild(ghost);
    const dx = t.left + t.width * (.55 + i * .08) - (r.left + r.width / 2);
    const dy = t.top + t.height * .62 - (r.top + r.height / 2);
    return M().animate(ghost, { x: [0, dx], y: [0, dy], rotate: [0, 8 - i * 6], scale: [1, .55], opacity: [1, 1, 0] },
      { duration: .55, ease: [.5, 0, .2, 1], opacity: { times: [0, .8, 1], duration: .55 } })
      .then(() => ghost.remove());
  });
  return Promise.all(flights);
}

// ------------------------------------------------------------ revelação
export function revealPop(els) {
  if (!can()) return;
  for (const el of els) M().animate(el, { scale: [1, 1.06, 1] }, { duration: .5, delay: .25, ease: 'easeOut' });
}

// ------------------------------------------------------------ placar
// FLIP: guarda a posição de cada linha antes do render e anima a diferença depois.
export function measure(sel) {
  const m = new Map();
  for (const el of document.querySelectorAll(sel)) m.set(el.dataset.key, el.getBoundingClientRect().top);
  return m;
}
export function flipList(sel, before) {
  if (!before || !before.size || !can()) return;
  for (const el of document.querySelectorAll(sel)) {
    const old = before.get(el.dataset.key);
    if (old == null) continue;
    const dy = old - el.getBoundingClientRect().top;
    if (Math.abs(dy) > 1) M().animate(el, { y: [dy, 0] }, { type: 'spring', visualDuration: .5, bounce: .2 });
  }
}
export function bumpScore(el) {
  if (!el || !can()) return;
  M().animate(el, { scale: [1, 1.5, 1], color: ['#ff2238', '#ff2238', 'currentColor'] }, { duration: .7, ease: 'easeOut' });
}

// ------------------------------------------------------------ anúncio do vencedor
// Faixa vermelha atravessa a tela com o nome; depois o carimbo cai na carta.
let banner = null;
export function celebrate({ name, points, q, cards, ghost, stampEl, subs, winnerEl }) {
  const g = G();
  const layer = document.getElementById('fx');
  if (stampEl) stampEl.classList.add('in');
  if (!g || reduced()) return;
  const losers = subs.filter(s => s !== winnerEl);
  const tl = g.timeline();
  if (losers.length) tl.fromTo(losers, { opacity: 1, scale: 1 }, { opacity: .32, scale: .96, duration: .5, ease: 'power2.out', stagger: .02, clearProps: 'transform,opacity' }, 0);
  if (winnerEl) tl.fromTo(winnerEl, { scale: 1 }, { scale: 1.05, duration: .35, ease: 'back.out(3)', yoyo: true, repeat: 1, clearProps: 'transform' }, 0);
  if (stampEl) tl.fromTo(stampEl, { scale: 2.6, rotate: -28, opacity: 0 }, { scale: 1, rotate: -9, opacity: 1, duration: .42, ease: 'back.out(1.6)', clearProps: 'transform,opacity' }, .3);
  if (lite()) return;

  if (banner) banner.remove();
  banner = document.createElement('div');
  banner.className = 'win-banner';
  banner.setAttribute('aria-hidden', 'true');
  banner.innerHTML = `
    <div class="wb-band"><div class="wb-inner">
      ${avatar(name, { ghost, size: 'xl' })}
      <span class="wb-name" style="--len:${Math.max(5, [...name].length)}">${[...name].length > 14 ? `<i>${esc(name)}</i>` : [...name].map(ch => `<i>${ch === ' ' ? '&nbsp;' : esc(ch)}</i>`).join('')}</span>
      <span class="wb-pts">+${points}</span>
    </div></div>
    <p class="wb-line">${qHTML(q, cards)}</p>`;
  layer.appendChild(banner);
  const skip = () => btl.progress(1);
  banner.addEventListener('pointerdown', skip, { once: true });
  const band = banner.querySelector('.wb-band');
  const btl = g.timeline({ onComplete: () => { banner && banner.remove(); banner = null; } });
  btl.fromTo(banner, { opacity: 0 }, { opacity: 1, duration: .2 })
    .fromTo(band, { scaleX: 0, skewY: -4 }, { scaleX: 1, skewY: -4, duration: .45, ease: 'expo.out', transformOrigin: 'left center' }, 0)
    .fromTo(banner.querySelectorAll('.wb-name i'), { yPercent: 110, opacity: 0 }, { yPercent: 0, opacity: 1, duration: .5, ease: 'back.out(2)', stagger: .03 }, .2)
    .fromTo(banner.querySelector('.av'), { scale: 0, rotate: -40 }, { scale: 1, rotate: 0, duration: .5, ease: 'back.out(2.5)' }, .25)
    .fromTo(banner.querySelector('.wb-pts'), { scale: 0, opacity: 0 }, { scale: 1, opacity: 1, duration: .45, ease: 'back.out(3)' }, .55)
    .fromTo(banner.querySelector('.wb-line'), { y: 20, opacity: 0 }, { y: 0, opacity: 1, duration: .45, ease: 'power3.out' }, .6)
    .to({}, { duration: 1.5 })
    .to(band, { xPercent: 110, duration: .5, ease: 'expo.in' })
    .to(banner, { opacity: 0, duration: .3 }, '<.15');
}
export function clearCelebration() { if (banner) { banner.remove(); banner = null; } }

// ------------------------------------------------------------ cartas respondem ao cursor
// Só em mouse/trackpad e com efeitos completos. Escreve variáveis CSS; o CSS monta o transform.
let tiltEl = null, raf = 0, last = null;
function onMove(e) {
  if (!root.classList.contains('fine')) return;
  const el = e.target.closest && e.target.closest('.tilt');
  if (tiltEl && tiltEl !== el) reset(tiltEl);
  tiltEl = el;
  if (!el) return;
  last = e;
  if (!raf) raf = requestAnimationFrame(() => {
    raf = 0;
    if (!tiltEl || !last) return;
    const r = tiltEl.getBoundingClientRect();
    const px = (last.clientX - r.left) / r.width, py = (last.clientY - r.top) / r.height;
    tiltEl.style.setProperty('--rx', `${(.5 - py) * 14}deg`);
    tiltEl.style.setProperty('--ry', `${(px - .5) * 16}deg`);
    tiltEl.style.setProperty('--gx', `${px * 100}%`);
    tiltEl.style.setProperty('--gy', `${py * 100}%`);
    tiltEl.style.setProperty('--glare', '1');
  });
}
function reset(el) { for (const k of ['--rx', '--ry', '--glare']) el.style.removeProperty(k); }
document.addEventListener('pointermove', onMove, { passive: true });
document.addEventListener('pointerleave', () => { if (tiltEl) reset(tiltEl); tiltEl = null; });
