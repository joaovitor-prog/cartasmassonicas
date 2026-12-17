// Configuração de rede. Normalmente não precisa mexer.

// Servidores STUN ajudam os aparelhos a se acharem pela internet.
// Se alguém em 4G/5G não conseguir entrar, adicione um servidor TURN aqui
// (ex.: uma conta gratuita da Metered ou Twilio):
//   { urls: 'turn:SEU_HOST:3478', username: 'usuario', credential: 'senha' }
export const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
];

// Servidor que apresenta os aparelhos (só troca os dados de conexão, as jogadas não passam por ele).
// Vazio = servidor público gratuito do PeerJS (0.peerjs.com).
// Para usar o seu: { host: 'meu-peerserver.onrender.com', port: 443, path: '/', secure: true }
export const PEER_SERVER = {};
