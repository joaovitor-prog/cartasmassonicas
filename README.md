# Caos Entre Amigos

Jogo de cartas multiplayer em tempo real para o grupo. Uma pessoa cria a sala, as outras entram pelo celular com um código de 5 letras. Até 15 jogadores, cada um na sua rede (Wi-Fi, 4G, 5G).

- **Página:** GitHub Pages (`public/`).
- **Servidor:** Node com WebSocket no Render (`server/index.mjs`). Guarda as salas, valida cada jogada e manda para cada jogador só o que ele pode ver. As regras são o mesmo arquivo que a página usa (`public/js/engine/game.js`).

## Publicar o servidor no Render

1. Entre em [render.com](https://render.com) com a conta do GitHub.
2. **New → Blueprint** e escolha este repositório. O Render lê o `render.yaml` e cria o serviço `caos-entre-amigos` no plano grátis.
3. Quando terminar, copie o endereço do serviço (algo como `https://caos-entre-amigos.onrender.com`). Se for diferente desse, troque `RENDER_URL` em `public/js/config.js` e faça push.
4. A cada push na `main`, o Render publica o servidor de novo e o GitHub publica a página.

O endereço do Render também abre o jogo direto, sem passar pelo GitHub Pages.

**Plano grátis:** o servidor dorme depois de 15 minutos sem ninguém jogando. A primeira pessoa que abrir o jogo espera até um minuto ("Acordando o servidor…"). Durante a partida ele não dorme. Se o servidor reiniciar, as salas abertas se perdem; partidas em andamento só são afetadas se isso acontecer no meio delas (por exemplo, num push novo).

## Publicar a página no GitHub Pages

Em **Settings → Pages**, **Source** em **GitHub Actions**. A cada push na `main`, o workflow em `.github/workflows/pages.yml` roda os testes e publica `public/`.

## Como funciona a conexão

- A sala fica no servidor, não no celular de ninguém. Quem criou pode fechar a aba ou a tela apagar: a partida segue.
- Se alguém cair, volta pra mesma cadeira e com a mesma mão ao abrir o jogo de novo no mesmo aparelho.
- Se a sala não existir mais, o jogo avisa e volta para a tela inicial. Em qualquer espera há o botão "Cancelar e voltar ao início".
- **"Encerrar sala"** (anfitrião) fecha a sala para todos. Salas vazias somem sozinhas depois de 6 horas.

## Testar no computador

Precisa de [Node.js](https://nodejs.org) 20 ou mais novo.

```powershell
npm install
```
```powershell
npm start
```

Abre em `http://localhost:3000` (página e servidor juntos). Para simular vários jogadores no mesmo computador, use endereços diferentes em cada aba, porque cada endereço guarda a própria sessão: `http://localhost:3000`, `http://127.0.0.1:3000` e `http://127.0.0.2:3000`.

```powershell
npm test
```

Roda as regras do jogo por 8 rodadas e depois sobe o servidor de verdade com vários clientes: criar e entrar, código errado, jogada duplicada, anonimato, queda e volta com a mesma mão, segredo errado, anfitrião saindo e voltando, estatísticas e encerramento.

```powershell
npm run cards
```

Mostra a contagem de cartas por categoria e intensidade.

## Visual e efeitos

- **Tipos:** Archivo (títulos, cartas e interface) e Instrument Serif itálico (textos de apoio).
- **Cores:** preto, grafite, papel creme das cartas brancas e vermelho brasa (`#ff2238`) como destaque.
- **Efeitos leves:** no rodapé da tela inicial e no menu do anfitrião dá pra trocar para "Efeitos leves", que desliga o 3D, a faixa do vencedor e os brilhos. Aparelhos fracos entram assim sozinhos. Quem usa "reduzir movimento" no sistema não recebe animações.
- **Atualizar as bibliotecas:** depois de `npm install`, rode `npm run vendor` para copiar Motion, GSAP e Three.js de `node_modules` para `public/vendor/`.

## Como se joga

1. Cada rodada tem um **juiz**. Ele lê a carta preta em voz alta.
2. Os outros escolhem a carta branca mais engraçada. Algumas perguntas pedem duas cartas, na ordem.
3. As respostas chegam embaralhadas e anônimas. O juiz vira uma por uma e escolhe a melhor.
4. Quem jogou leva o ponto. A mão é completada e o juiz passa para o próximo.
5. Ganha quem chegar primeiro à meta de pontos definida no lobby.

| Modo | O que muda |
|---|---|
| Clássico | Intensidade até 2, regras tradicionais |
| Caos | Tudo liberado, eventos surpresa e o Fantasma |
| Exposed | 80% das perguntas citam alguém da sala |
| Sem Misericórdia | Só intensidade 2 e 3, com eventos |
| Personalizado | O anfitrião escolhe categorias, intensidade, eventos, Fantasma e quanto das cartas é sobre o grupo |

**Eventos:** rodada dobrada (vale 2 pontos), troca de mãos, dedo-duro (todas as autorias aparecem), roleta do juiz (juiz sorteado) e o Fantasma (joga uma carta aleatória; se ele chegar na meta, todo mundo perde).

**Limites de cada pessoa:** no lobby, cada jogador marca categorias que não quer ver. Ninguém sabe quem marcou, e a categoria some para a sala inteira. **Não me exponha** tira do monte as cartas com o nome da pessoa e impede que ela seja sorteada nas cartas `{P}`. Os dois valem também no meio da partida.

## Cartas

Dois pacotes vêm com o jogo:

- **Pacote Base** (552 cartas): 11 categorias, intensidades 1 a 3.
- **Sem Misericórdia** (194 cartas): só intensidade 3, com palavrão, sexo explícito, humor negro pesado, drogas, blasfêmia e roast cruel do grupo. Não aparece no modo Clássico. O anfitrião pode tirar o pacote no lobby.

No total são 283 perguntas e 463 respostas, sendo 137 cartas sobre os integrantes. Os textos ficam em `public/js/engine/cards/`, e os nomes do grupo em `public/js/engine/roster.js`.

### Oficina

Em **Oficina de cartas**, na tela inicial: criar, editar e apagar cartas (as originais podem ser restauradas), criar e desativar pacotes, desligar categorias, exportar backup e importar pacotes em JSON.

A Oficina e as estatísticas ficam salvas **no aparelho**. Quem cria a sala leva as cartas da própria Oficina para ela, e as estatísticas da partida voltam para o aparelho de quem criou. Para levar cartas novas pra outro aparelho, baixe o backup na Oficina e importe no outro.

Ao escrever cartas: `____` é a lacuna (duas lacunas pedem duas cartas), `{P}` vira um jogador da sala e `{P2}` vira outro. Cartas que citam um integrante pelo nome são detectadas automaticamente e respeitam o "Não me exponha".

## Estrutura

- `public/index.html`, `public/css/style.css`: página e todo o visual (tokens de cor, tipografia, cartas, telas).
- `public/js/app.js`: telas (início, lobby, mesa, fim de jogo, regras).
- `public/js/ui.js`: peças reutilizáveis (logo, carta, verso, avatar, aviso, janela de confirmação).
- `public/js/fx.js`: animações. Motion cuida das entradas, seleção, carta voando pra mesa e placar; GSAP cuida da distribuição da rodada e do anúncio do vencedor.
- `public/js/hero3d.js`: as cartas em 3D da tela inicial (Three.js). Só carrega em tela grande com mouse e efeitos completos.
- `public/vendor/`: cópias de Motion, GSAP e Three.js servidas pelo próprio site.
- `server/index.mjs`: servidor (página, WebSocket, salas, validação). Cada sala usa as cartas de quem a criou.
- `public/js/net.js`: conexão com o servidor, reconexão automática e volta pra mesma cadeira.
- `public/js/engine/game.js`: regras do jogo.
- `public/js/engine/deck.js`: monta os montes de cada sala e preenche `{P}`.
- `public/js/engine/store.js`: armazenamento local (cartas, estatísticas, salas hospedadas, sessão).
- `public/js/pages.js`, `public/js/engine/admin.js`: Oficina e estatísticas.
- `public/js/config.js`: endereço do servidor no Render.
- `render.yaml`: configuração do serviço no Render.

## Segurança e limites

- Cada jogador recebe um segredo aleatório guardado no aparelho. É com ele que a reconexão funciona, e ninguém assume a cadeira de outro sem ele.
- As respostas ficam só no servidor até o juiz revelar. A autoria só aparece depois da escolha.
- Há limite de mensagens por conexão e de tamanho por mensagem.
- Quem tem o código entra na sala. Só compartilhe o código com o grupo.
