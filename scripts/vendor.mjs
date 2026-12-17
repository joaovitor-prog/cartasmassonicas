// Copia as bibliotecas de animação de node_modules para public/vendor,
// que é servido como está pelo GitHub Pages (o site não tem etapa de build).
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'vendor');
mkdirSync(out, { recursive: true });
const files = [
  ['motion/dist/motion.js', 'motion.js'],
  ['gsap/dist/gsap.min.js', 'gsap.min.js'],
  ['three/build/three.module.js', 'three.module.js'],
  ['three/build/three.core.js', 'three.core.js'],
];
for (const [from, to] of files) {
  copyFileSync(join(root, 'node_modules', from), join(out, to));
  console.log('vendor/' + to);
}
