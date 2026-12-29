// Simulador local do Reclame Aqui: nada aqui sai desta máquina. Uso: npm run simulador
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

export function criarSimulador() {
  const tickets = new Map(), estado = { chamadas: [], falhas: [], publicadas: 0 };
  const novo = (x = {}) => {
    const id = x.id ?? String(100000 + tickets.size), agora = new Date().toISOString();
    tickets.set(id, { id, complaint_title: 'Biquíni desbotou', complaint_content: 'Desbotou na primeira lavagem.', creation_date: agora, last_modification_date: agora, rating: null, ra_status: { name: 'Não respondido' },
      customer: { name: 'Consumidora Simulada', email: ['consumidora@exemplo.com.br'], phone_numbers: ['11900000000'], cpf: ['00000000000'], city: [{ name: 'São Paulo' }], state: [{ name: 'SP' }] }, interactions: [], ...x });
    return tickets.get(id);
  };
  const servidor = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), manda = (s, d) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    let corpo = ''; for await (const c of req) corpo += c;
    estado.chamadas.push(`${req.method} ${u.pathname}`);
    if (u.pathname === '/auth/oauth/token') return req.headers.authorization === 'Basic ' + Buffer.from('simulador:simulador').toString('base64') ? manda(200, { access_token: 'token-simulado', expires_in: 600 }) : manda(401, {});
    if (req.headers.authorization !== 'Bearer token-simulado') return manda(401, {});
    // "falhas" diz o que fazer com as próximas publicações: 500 = recusa sem gravar; 'sumiu' = grava e derruba a conexão.
    if (req.method === 'POST' && u.pathname === '/ticket/v1/tickets/message/public') {
      const { id, message } = JSON.parse(corpo), t = tickets.get(String(id)), f = estado.falhas.shift();
      if (!t) return manda(404, {});
      if (typeof f === 'number') return manda(f, { message: 'falha simulada' });
      t.interactions.push({ ticket_interaction_id: randomUUID(), originator: 'company', message }); t.ra_status = { name: 'Respondida' }; t.last_modification_date = new Date().toISOString(); estado.publicadas++;
      return f === 'sumiu' ? req.socket.destroy() : manda(200, { ok: true });
    }
    if (req.method === 'GET' && u.pathname === '/ticket/v1/tickets') {
      const id = u.searchParams.get('id[value]'), desde = u.searchParams.get('last_modification_date[value]') ?? '', p = Number(u.searchParams.get('page[number]') ?? 1), n = Number(u.searchParams.get('page[size]') ?? 50);
      return manda(200, { data: [...tickets.values()].filter((t) => (id ? t.id === id : t.last_modification_date >= desde)).sort((a, b) => a.last_modification_date.localeCompare(b.last_modification_date)).slice((p - 1) * n, p * n) });
    }
    manda(404, {});
  });
  return { tickets, estado, novo, servidor, falar(id, texto) { const t = tickets.get(id); t.interactions.push({ ticket_interaction_id: randomUUID(), originator: 'consumer', message: texto }); t.last_modification_date = new Date().toISOString(); } };
}
if (process.argv[1]?.endsWith('simulador-ra.mjs')) {
  const s = criarSimulador(), porta = Number(process.env.SIMULADOR_PORTA) || 4100;
  s.novo(); s.novo({ complaint_title: 'Pedido não chegou', complaint_content: 'Comprei há 20 dias e não recebi.' }); s.novo({ complaint_title: 'Costura abriu', complaint_content: 'A costura abriu no segundo uso.' });
  s.servidor.listen(porta, '127.0.0.1', () => console.log(`Reclame Aqui simulado em http://127.0.0.1:${porta} (usuário e senha: simulador)`));
}
