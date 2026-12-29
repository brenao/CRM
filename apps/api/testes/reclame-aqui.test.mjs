import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { criarSimulador } from '../ferramentas/simulador-ra.mjs';
import { cenario, descer, dia, dono, subir } from './apoio.mjs';

let s, sim, ra, m;
const ok = (r, st = 201) => { assert.equal(r.status, st, JSON.stringify(r.d)); return r.d; };
const livre = () => dono.query('delete from crm.integracao_chamada'), jaJa = () => dono.query(`update crm.fila set proxima_em = now() where situacao = 'pendente'`);
const ciclo = async () => { await livre(); await ra.buscar(); await m.processarRecebidas(); };
const casos = async () => (await dono.query(`select * from crm.caso where canal = 'reclame_aqui' order by criado_em`)).rows;
before(async () => {
  await subir(); s = await cenario(); sim = criarSimulador(); await new Promise((r) => sim.servidor.listen(0, '127.0.0.1', r));
  m = { ...(await import('../dist/tarefas/reclame-aqui.js')), ...(await import('../dist/tarefas/fila.js')) };
  ra = new m.ReclameAqui(`http://127.0.0.1:${sim.servidor.address().port}`, 'simulador', 'simulador', 2000);
  await dono.query(`update crm.integracao set ligada = true where id = 'reclame_aqui'`);
});
after(async () => { sim.servidor.close(); await descer(); });
async function publicavel(id, texto) {
  ok(await s.nav.at.post(`/casos/${id}/assumir`)); return s.nav.at.post(`/casos/${id}/publicar`, { texto });
}

test('reclamação entra uma vez, sem documento, mesmo com a integração repetindo', async () => {
  sim.novo(); await ciclo(); await ciclo(); await ciclo();
  const c = await casos(); assert.equal(c.length, 1); assert.ok(c[0].consumidor_id); assert.equal(c[0].conta_id, null); assert.equal(c[0].titulo, 'Biquíni desbotou'); assert.equal(c[0].descricao, 'Desbotou na primeira lavagem.');
  assert.equal((await dono.query('select nome from crm.consumidor')).rows[0].nome, 'Consumidora Simulada');
  const bruto = (await dono.query('select corpo::text as t from crm.integracao_mensagem')).rows; assert.equal(bruto.length, 1); assert.ok(!/cpf|00000000000/i.test(bruto[0].t));
  sim.falar('100000', 'E aí, alguém vai responder?'); await ciclo(); await dono.query(`delete from crm.integracao_cursor`); await ciclo();
  const v = ok(await s.nav.at.get(`/casos/${c[0].id}`), 200); assert.equal(v.eventos.filter((e) => e.tipo === 'cliente').length, 1);
  assert.equal((await casos()).length, 1);
});

test('resposta só sai depois da confirmação e sai uma vez, mesmo quando a conexão cai depois de gravar', async () => {
  const id = (await casos())[0].id, texto = 'Olá! Vamos trocar a peça sem custo. Chamamos no privado.';
  sim.estado.falhas.push(500, 'sumiu');
  ok(await publicavel(id, texto)); assert.equal(sim.estado.publicadas, 0);
  assert.equal((await s.nav.at.post(`/casos/${id}/publicar`, { texto })).status, 422);
  assert.equal((await s.nav.a.post(`/casos/${id}/publicar`, { texto })).status, 403);
  assert.equal((await s.nav.at.post(`/casos/${id}/mensagens`, { tipo: 'resposta', texto })).status, 400);
  await livre(); await m.rodarFila({ ra }); assert.equal(sim.estado.publicadas, 0);
  let v = ok(await s.nav.at.get(`/casos/${id}`), 200); assert.equal(v.publicacoes[0].situacao, 'na_fila'); assert.ok(v.publicacoes[0].erro); assert.equal(v.respondido_em, null);
  await jaJa(); await livre(); await m.rodarFila({ ra }); assert.equal(sim.estado.publicadas, 1); // gravou, mas não sabemos
  v = ok(await s.nav.at.get(`/casos/${id}`), 200); assert.equal(v.publicacoes[0].situacao, 'na_fila');
  // Dois processos ao mesmo tempo na nova tentativa.
  await jaJa(); await livre(); await Promise.all([m.rodarFila({ ra }), m.rodarFila({ ra })]);
  assert.equal(sim.estado.publicadas, 1);
  v = ok(await s.nav.at.get(`/casos/${id}`), 200); assert.equal(v.publicacoes[0].situacao, 'publicada'); assert.ok(v.respondido_em); assert.equal(v.eventos.filter((e) => e.tipo === 'resposta').length, 1);
  assert.match((await s.nav.at.post(`/casos/${id}/publicar`, { texto })).d.mensagem, /já foi publicada/);
});

test('recusa mostra o erro no caso, avisa e mantém o caso aberto; tentar de novo não duplica', async () => {
  sim.novo({ id: 'R-2', complaint_title: 'Costura abriu' }); await ciclo();
  const id = (await casos()).at(-1).id, texto = 'Sentimos muito. Vamos enviar outra peça.';
  sim.estado.falhas.push(422); ok(await publicavel(id, texto)); await livre(); await m.rodarFila({ ra });
  let v = ok(await s.nav.at.get(`/casos/${id}`), 200); assert.equal(v.publicacoes[0].situacao, 'falhou'); assert.match(v.publicacoes[0].erro, /recusou/); assert.equal(v.situacao, 'triagem');
  assert.ok(ok(await s.nav.at.get('/avisos'), 200).itens.some((a) => a.titulo.includes('não foi publicada')));
  await assert.rejects(dono.query(`update crm.caso set situacao = 'unido', unido_a = (select id from crm.caso where id <> $1 limit 1) where id = $1`, [id]));
  const antes = sim.estado.publicadas; ok(await s.nav.at.post(`/casos/${id}/publicar`, { texto })); await livre(); await m.rodarFila({ ra }); await m.rodarFila({ ra });
  assert.equal(sim.estado.publicadas, antes + 1);
});

test('nunca passa de 10 chamadas por minuto, nem com processos em paralelo', async () => {
  await livre(); const antes = sim.estado.chamadas.length;
  const r = await Promise.allSettled(Array.from({ length: 16 }, () => ra.buscar()));
  assert.ok(sim.estado.chamadas.length - antes <= 10); assert.ok(r.some((k) => k.status === 'rejected' && k.reason instanceof m.Espera));
});

test('mensagem com defeito não segura as outras e o texto do consumidor fica fora das vendas', async () => {
  sim.novo({ id: 'R-3', complaint_title: null, complaint_content: '' }); sim.novo({ id: 'R-4', complaint_title: 'Atraso <script>alert(1)</script>' }); await ciclo();
  assert.ok((await casos()).some((c) => c.protocolo_externo === 'R-4')); assert.ok(!(await casos()).some((c) => c.protocolo_externo === 'R-3'));
  assert.ok(ok(await s.nav.adm.get('/avisos'), 200).itens.some((a) => a.link === '/integracoes'));
  const id = (await casos()).at(-1).id;
  for (const k of ['a', 'g1']) assert.equal((await s.nav[k].get(`/casos/${id}`)).status, 404);
  assert.equal((await s.nav.mk.get('/casos')).status, 403); assert.equal((await s.nav.at.get('/integracoes')).status, 403); ok(await s.nav.adm.get('/integracoes'), 200);
});

test('lote mostra quem recebeu, quem já foi avisado e por quem', async () => {
  const c1 = await s.novaConta('a', {}), c2 = await s.novaConta('c', { uf: 'SC' });
  for (const [k, c] of [['a', c1], ['c', c2]]) {
    const p = await s.criar(k, c); ok(await s.confirmar(k, p)); const it = ok(await s.nav[k].get(`/pedidos/${p}`), 200).itens[0].id;
    ok(await s.nav[k].post(`/pedidos/${p}/entregas`, { data: dia(0), nota_fiscal: 'N', itens: [{ pedido_item_id: it, quantidade: '100', lotes: [{ codigo: 'L-9', quantidade: '100' }] }] }));
  }
  const l = (await dono.query(`select id from crm.lote where codigo = 'L-9'`)).rows[0].id;
  assert.equal(ok(await s.nav.q.get(`/lotes/${l}`), 200).clientes.length, 2); assert.equal(ok(await s.nav.a.get(`/lotes/${l}`), 200).clientes.length, 1);
  ok(await s.nav.at.post(`/lotes/${l}/avisos`, { conta_id: c1, forma: 'telefone' })); assert.equal((await s.nav.at.post(`/lotes/${l}/avisos`, { conta_id: c1, forma: 'email' })).status, 409);
  assert.equal((await s.nav.a.post(`/lotes/${l}/avisos`, { conta_id: c2, forma: 'email' })).status, 404); assert.equal((await s.nav.q.post(`/lotes/${l}/avisos`, { conta_id: c2, forma: 'email' })).status, 403);
  const v = ok(await s.nav.at.get(`/lotes/${l}`), 200).clientes.find((k) => k.id === c1); assert.ok(v.avisado_em); assert.ok(v.avisado_por);
});
