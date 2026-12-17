// Categorias de cartas. "adult" marca as que só deveriam aparecer com o grupo de acordo.
export default [
  { id: 'ex', name: 'Ex e relacionamentos', desc: 'Términos, recaídas e red flags ignoradas.' },
  { id: 'traicao', name: 'Traição e amizade falsa', desc: 'Facadas nas costas e amigos de fachada.' },
  { id: 'fofoca', name: 'Fofoca e segredos', desc: 'Prints, áudios vazados e o que ninguém devia saber.' },
  { id: 'vergonha', name: 'Vergonha alheia', desc: 'Humilhação pública em alta definição.' },
  { id: 'ego', name: 'Ego, fracasso e hipocrisia', desc: 'Coaches, autoestima e derrotas.' },
  { id: 'negro', name: 'Humor negro', desc: 'Morte, velório e o vazio existencial.' },
  { id: 'sexo', name: 'Adulto +18', desc: 'Sexo, nudes e decisões ruins de madrugada.', adult: true },
  { id: 'grana', name: 'Dinheiro e golpes', desc: 'Dívidas, pirâmides e Pix que nunca chegou.' },
  { id: 'absurdo', name: 'Absurdo', desc: 'Nada faz sentido e tudo bem.' },
  { id: 'historia', name: 'História e cultura pop', desc: 'Do Império Romano ao BBB.' },
  { id: 'vicio', name: 'Vícios e drogas', desc: 'Ressaca, bebedeira e decisões químicas.', adult: true },
  { id: 'blasfemia', name: 'Blasfêmia', desc: 'Igreja, céu, inferno e Jesus sem filtro.', adult: true },
  { id: 'grupo', name: 'O grupo', desc: 'Cartas sobre os integrantes. A parte que dói.' },
];
