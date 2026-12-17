// npm run cards -> resumo do banco de cartas
import { allCards, CATS } from '../public/js/engine/deck.js';
const cards = allCards();
const gen = cards.filter(c => !c.personal), per = cards.filter(c => c.personal);
const t = (l, k) => l.filter(c => c.type === k).length;
console.log(`Perguntas: ${t(gen, 'q')} gerais + ${t(per, 'q')} sobre o grupo`);
console.log(`Respostas: ${t(gen, 'a')} gerais + ${t(per, 'a')} sobre o grupo`);
for (const p of ['base', 'brutal']) console.log(`Pacote ${p}: ${cards.filter(c => c.pack === p).length} cartas`);
for (const cat of CATS) {
  const cs = cards.filter(c => c.cat === cat.id);
  const by = i => cs.filter(c => c.i === i).length;
  console.log(`  ${cat.name.padEnd(28)} q=${String(t(cs, 'q')).padStart(3)} a=${String(t(cs, 'a')).padStart(3)}  i1=${by(1)} i2=${by(2)} i3=${by(3)}`);
}
const ids = new Set();
for (const c of cards) { if (ids.has(c.id)) console.log('ID DUPLICADO:', c.text); ids.add(c.id); }
