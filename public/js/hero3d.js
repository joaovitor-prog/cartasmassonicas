// Cena 3D da tela inicial: quatro cartas reais do baralho flutuando sob uma luz de mesa.
// Carregada só em telas grandes com mouse e efeitos completos. Para de renderizar
// quando a tela inicial sai de vista ou a aba fica em segundo plano.
import { allCards } from './engine/deck.js';

let THREE = null;
let S = null; // { renderer, scene, camera, cards, raf, visible, io, ro, host }

const W = 2.5, H = 3.5, R = .17;

export function supported() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}

function pickCards() {
  const all = allCards().filter(c => !/\{P/.test(c.text));
  const qs = all.filter(c => c.type === 'q' && c.pick !== 2 && (c.text.match(/_{3,}/g) || []).length === 1 && c.text.length < 78 && c.i <= 2);
  const as = all.filter(c => c.type === 'a' && c.text.length < 52 && c.i <= 2);
  const rnd = a => a[Math.floor(Math.random() * a.length)];
  const used = new Set();
  const take = a => { for (let k = 0; k < 20; k++) { const c = rnd(a); if (c && !used.has(c.id)) { used.add(c.id); return c.text; } } return rnd(a).text; };
  return { q: take(qs), a: [take(as), take(as), take(as)] };
}

// ---------------------------------------------------------------- texturas
function wrap(ctx, text, maxW) {
  const words = text.split(/\s+/); const lines = []; let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}
function miniLogo(ctx, x, y, s, dark) {
  const tiles = [['#f5f3ee', '#050505', -6], ['#050505', '#f5f3ee', 4], ['#ff2238', '#ffffff', -3], ['#f5f3ee', '#050505', 7]];
  'CAOS'.split('').forEach((ch, i) => {
    const [bg, fg, rot] = tiles[i];
    ctx.save(); ctx.translate(x + i * s * 1.05 + s / 2, y + s / 2); ctx.rotate(rot * Math.PI / 180);
    ctx.fillStyle = bg; ctx.fillRect(-s / 2, -s / 2, s, s);
    if (dark && bg === '#050505') { ctx.strokeStyle = 'rgba(245,243,238,.5)'; ctx.lineWidth = 2; ctx.strokeRect(-s / 2, -s / 2, s, s); }
    ctx.fillStyle = fg; ctx.font = `900 ${s * .74}px Archivo, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(ch, 0, s * .04); ctx.restore();
  });
}
function cardTexture(type, text) {
  const cw = 512, ch = Math.round(512 * H / W);
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const ctx = c.getContext('2d');
  const black = type === 'q', back = type === 'back';
  if (back) {
    ctx.fillStyle = '#c40d24'; ctx.fillRect(0, 0, cw, ch);
    ctx.save(); ctx.translate(cw / 2, ch / 2); ctx.rotate(-Math.PI / 6);
    ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.font = '900 54px Archivo, sans-serif';
    for (let y = -ch; y < ch; y += 64) for (let x = -cw * 1.2; x < cw * 1.2; x += 190) ctx.fillText('CAOS', x + (y / 64 % 2) * 95, y);
    ctx.restore();
    miniLogo(ctx, cw / 2 - 2.1 * 66, ch / 2 - 33, 66, false);
  } else {
    const g = ctx.createLinearGradient(0, 0, cw, ch);
    if (black) { g.addColorStop(0, '#1e1d22'); g.addColorStop(.5, '#060606'); g.addColorStop(1, '#000'); }
    else { g.addColorStop(0, '#fbfaf6'); g.addColorStop(1, '#ebe8e0'); }
    ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = black ? '#f5f3ee' : '#0a0a0a';
    const fs = black ? 44 : 46;
    ctx.font = `800 ${fs}px Archivo, sans-serif`;
    const shown = text.replace(/_{3,}/g, '________');
    const lines = wrap(ctx, shown, cw - 92);
    lines.forEach((l, i) => ctx.fillText(l, 46, 84 + i * fs * 1.14));
    miniLogo(ctx, 46, ch - 74, 26, black);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ---------------------------------------------------------------- geometria
function roundedShape() {
  const s = new THREE.Shape(), x = -W / 2, y = -H / 2;
  s.moveTo(x + R, y); s.lineTo(x + W - R, y); s.quadraticCurveTo(x + W, y, x + W, y + R);
  s.lineTo(x + W, y + H - R); s.quadraticCurveTo(x + W, y + H, x + W - R, y + H);
  s.lineTo(x + R, y + H); s.quadraticCurveTo(x, y + H, x, y + H - R);
  s.lineTo(x, y + R); s.quadraticCurveTo(x, y, x + R, y);
  return s;
}
function faceGeometry(shape) {
  const g = new THREE.ShapeGeometry(shape, 8);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + W / 2) / W, (pos.getY(i) + H / 2) / H);
  return g;
}
function makeCard(type, text, shape, face, edge) {
  const grp = new THREE.Group();
  const front = new THREE.Mesh(face, new THREE.MeshStandardMaterial({ map: cardTexture(type, text), roughness: type === 'q' ? .38 : .62, metalness: 0 }));
  front.position.z = .013;
  const back = new THREE.Mesh(face, new THREE.MeshStandardMaterial({ map: cardTexture('back'), roughness: .5 }));
  back.rotation.y = Math.PI; back.position.z = -.013;
  const side = new THREE.Mesh(edge, [new THREE.MeshBasicMaterial({ visible: false }), new THREE.MeshStandardMaterial({ color: type === 'q' ? 0x111111 : 0xd8d4ca, roughness: .8 })]);
  side.position.z = -.012;
  grp.add(front, back, side);
  return grp;
}

// ---------------------------------------------------------------- montagem
async function build(host) {
  THREE = THREE || await import('../vendor/three.module.js');
  if (document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1200))]);
  const canvas = document.createElement('canvas');
  canvas.className = 'hero-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, .1, 60);
  camera.position.set(0, 0, 13);

  scene.add(new THREE.AmbientLight(0xffffff, .35));
  const key = new THREE.SpotLight(0xfff4e8, 140, 40, Math.PI / 5, .55, 1.6);
  key.position.set(-2, 7, 9); scene.add(key); scene.add(key.target);
  const red = new THREE.PointLight(0xff2238, 60, 18, 1.8); red.position.set(4.5, -3, 3); scene.add(red);
  const rim = new THREE.DirectionalLight(0xff3344, 1.4); rim.position.set(2, 1, -6); scene.add(rim);

  const shape = roundedShape();
  const face = faceGeometry(shape);
  const edge = new THREE.ExtrudeGeometry(shape, { depth: .024, bevelEnabled: false, curveSegments: 8 });
  const pick = pickCards();
  const layout = [
    { type: 'q', text: pick.q, p: [-1.9, .55, 0], r: [-.06, .28, -.13] },
    { type: 'a', text: pick.a[0], p: [1.15, 1.45, -1.4], r: [.12, -.38, .1] },
    { type: 'a', text: pick.a[1], p: [2.1, -1.25, .6], r: [-.1, -.22, .17] },
    { type: 'a', text: pick.a[2], p: [-.15, -2.05, 1.6], r: [.24, .1, -.05], spin: true },
  ];
  const world = new THREE.Group(); scene.add(world);
  const cards = layout.map((l, i) => {
    const m = makeCard(l.type, l.text, shape, face, edge);
    m.position.set(...l.p); m.rotation.set(...l.r);
    m.userData = { base: l.p.slice(), rot: l.r.slice(), ph: i * 1.7, spin: !!l.spin };
    world.add(m);
    return m;
  });
  key.target.position.set(0, 0, 0);
  return { renderer, scene, camera, cards, world, canvas, raf: 0, visible: true, t0: performance.now(), mx: 0, my: 0, tx: 0, ty: 0 };
}

function size() {
  if (!S || !S.host) return;
  const r = S.host.getBoundingClientRect();
  if (!r.width || !r.height) return;
  S.renderer.setSize(r.width, r.height, false);
  S.camera.aspect = r.width / r.height;
  S.camera.position.z = r.width / r.height < 1 ? 15 : 13;
  S.camera.updateProjectionMatrix();
}

function loop() {
  S.raf = 0;
  if (!S.host || !S.visible || document.hidden) return;
  const t = (performance.now() - S.t0) / 1000;
  S.tx += (S.mx - S.tx) * .05; S.ty += (S.my - S.ty) * .05;
  S.world.rotation.y = S.tx * .22; S.world.rotation.x = -S.ty * .14;
  for (const c of S.cards) {
    const u = c.userData;
    c.position.y = u.base[1] + Math.sin(t * .7 + u.ph) * .12;
    c.position.x = u.base[0] + Math.cos(t * .45 + u.ph) * .06;
    c.rotation.x = u.rot[0] + Math.sin(t * .5 + u.ph) * .06;
    c.rotation.z = u.rot[2] + Math.cos(t * .4 + u.ph) * .04;
    c.rotation.y = u.spin ? u.rot[1] + t * .35 : u.rot[1] + Math.sin(t * .35 + u.ph) * .14;
  }
  S.renderer.render(S.scene, S.camera);
  S.raf = requestAnimationFrame(loop);
}
const kick = () => { if (S && !S.raf && S.host && S.visible && !document.hidden) S.raf = requestAnimationFrame(loop); };

function onPointer(e) {
  if (!S) return;
  S.mx = (e.clientX / innerWidth) * 2 - 1;
  S.my = (e.clientY / innerHeight) * 2 - 1;
}

// Coloca a cena dentro de `host`. Chamado a cada render da tela inicial: reaproveita o canvas.
export async function mount(host) {
  if (!host) return;
  if (!S) {
    if (mount.busy) return;
    mount.busy = true;
    try { S = await build(host); } catch (e) { console.warn('[3d] desligado', e); mount.busy = false; return; }
    mount.busy = false;
    addEventListener('pointermove', onPointer, { passive: true });
    document.addEventListener('visibilitychange', kick);
    S.ro = new ResizeObserver(size);
    S.io = new IntersectionObserver(es => { S.visible = es.some(x => x.isIntersecting); kick(); });
  }
  if (!host.isConnected) return;
  if (S.host !== host) {
    if (S.host) { S.ro.unobserve(S.host); S.io.unobserve(S.host); }
    S.host = host;
    host.appendChild(S.canvas);
    S.ro.observe(host); S.io.observe(host);
    host.classList.add('has-3d');
  }
  size();
  kick();
}

// Tela inicial saiu: para o loop (a cena fica guardada para voltar rápido).
export function pause() {
  if (!S) return;
  if (S.raf) cancelAnimationFrame(S.raf);
  S.raf = 0;
  if (S.host) { S.ro.unobserve(S.host); S.io.unobserve(S.host); }
  S.host = null;
}
