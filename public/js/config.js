// Onde fica o servidor do jogo.
// Quando a página é aberta pelo próprio servidor (npm start, ou o endereço do Render),
// ela usa o mesmo endereço. No GitHub Pages ela fala com o servidor do Render abaixo.
// Se o Render der outro nome ao serviço, troque o endereço aqui.
export const RENDER_URL = 'https://caos-entre-amigos.onrender.com';

const sameOrigin = !/github\.io$/.test(location.hostname);
const base = sameOrigin ? location.origin : RENDER_URL;

export const HTTP_URL = base;
export const WS_URL = base.replace(/^http/, 'ws') + '/ws';
