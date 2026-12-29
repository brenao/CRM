import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { base, cenario, cnpj, descer, dia, dono, subir } from './apoio.mjs';

let s;
const ok = (r, st = 201) => { assert.equal(r.status, st, JSON.stringify(r.d)); return r.d; };
const lead = (o = {}) => ({ empresa: 'Moda Mar', cnpj: cnpj(), contato: 'Lia Nunes', email: 'lia@modamar.com', telefone: '(11) 98888-0000', cidade: 'Santos', uf: 'SP', origem: 'feira', segmento: 'praia', volume_estimado: '50000', ...o });
const conv = (o = {}) => ({ titulo: 'Coleção verão', valor: '40000', previsao: dia(40), ...o });
async function qualificado(quem, o) {
  const { id } = ok(await s.nav[quem].post('/leads', lead(o)));
  for (const para of ['em_contato', 'qualificado']) ok(await s.nav[quem].post(`/leads/${id}/etapa`, { para }));
  return id;
}
before(async () => { await subir(); s = await cenario(); });
after(descer);

test('lead vira conta, contato e oportunidade uma vez só, mesmo com dois cliques', async () => {
  const l = lead(), id = await qualificado('a', l);
  const r = await Promise.all([1, 2].map(() => s.nav.a.post(`/leads/${id}/converter`, conv()))); r.forEach((k) => ok(k));
  assert.equal(r[0].d.conta_id, r[1].d.conta_id); assert.equal(r[0].d.oportunidade_id, r[1].d.oportunidade_id);
  const n = (await dono.query(`select (select count(*) from crm.conta where cnpj = $1)::int as c, (select count(*) from crm.contato where conta_id = $2)::int as k, (select count(*) from crm.oportunidade where conta_id = $2)::int as o`, [l.cnpj, r[0].d.conta_id])).rows[0];
  assert.deepEqual(n, { c: 1, k: 1, o: 1 }); assert.equal((await s.nav.a.post(`/leads/${id}/etapa`, { para: 'desqualificado', motivo: 'sem_volume' })).status, 422);
});

test('CNPJ que já é cliente mostra a conta, oferece ligar e não altera o cadastro', async () => {
  const c = await s.novaConta('a', {}), antes = ok(await s.nav.a.get(`/contas/${c}`), 200).conta;
  const l = ok(await s.nav.a.post('/leads', lead({ cnpj: antes.cnpj, empresa: 'Outro Nome', cidade: 'Outra' }))); assert.equal(l.conta.id, c);
  for (const para of ['em_contato', 'qualificado']) ok(await s.nav.a.post(`/leads/${l.id}/etapa`, { para }));
  const r = await s.nav.a.post(`/leads/${l.id}/converter`, conv()); assert.equal(r.status, 409); assert.equal(r.d.conta.id, c);
  const v = ok(await s.nav.a.post(`/leads/${l.id}/converter`, conv({ ligar: true }))); assert.equal(v.conta_id, c); assert.equal(v.nova, false);
  const depois = ok(await s.nav.a.get(`/contas/${c}`), 200).conta; assert.deepEqual(depois, antes);
  // Cliente de outra carteira: sabe que existe, sem ver de quem é.
  const o = ok(await s.nav.b.post('/leads', lead({ cnpj: antes.cnpj }))); assert.equal(o.conta, null); assert.equal(o.de_outro, true); assert.ok(!JSON.stringify(o).includes(antes.nome_fantasia));
  for (const para of ['em_contato', 'qualificado']) ok(await s.nav.b.post(`/leads/${o.id}/etapa`, { para }));
  assert.equal((await s.nav.b.post(`/leads/${o.id}/converter`, conv({ ligar: true }))).status, 409);
});

test('etapas e motivos são obrigatórios; desqualificado pode voltar', async () => {
  const { id } = ok(await s.nav.a.post('/leads', lead({ segmento: '', volume_estimado: '' })));
  assert.equal((await s.nav.a.post(`/leads/${id}/etapa`, { para: 'qualificado' })).status, 422); ok(await s.nav.a.post(`/leads/${id}/etapa`, { para: 'em_contato' }));
  assert.match((await s.nav.a.post(`/leads/${id}/etapa`, { para: 'qualificado' })).d.mensagem, /segmento e volume/);
  assert.equal((await s.nav.a.post(`/leads/${id}/etapa`, { para: 'desqualificado' })).status, 400); ok(await s.nav.a.post(`/leads/${id}/etapa`, { para: 'desqualificado', motivo: 'sem_retorno' }));
  ok(await s.nav.a.post(`/leads/${id}/etapa`, { para: 'em_contato' })); assert.equal(ok(await s.nav.a.get(`/leads/${id}`), 200).motivo, null);
  assert.equal((await s.nav.a.post('/leads', lead({ email: '', telefone: '' }))).status, 400); assert.equal((await s.nav.a.post('/leads', lead({ cnpj: '11111111111111' }))).status, 400);
});

test('toda perda tem motivo, também no banco', async () => {
  const c = await s.novaConta('a', {}), { id } = ok(await s.nav.a.post('/oportunidades', { conta_id: c, titulo: 'Linha fitness', valor: '1000', previsao: dia(10) }));
  assert.equal((await s.nav.a.post(`/oportunidades/${id}/etapa`, { para: 'perdida' })).status, 400);
  await assert.rejects(dono.query(`update crm.oportunidade set etapa = 'perdida' where id = $1`, [id]), /motivo da perda/);
  ok(await s.nav.a.post(`/oportunidades/${id}/etapa`, { para: 'perdida', motivo: 'preco', detalhe: '5% acima' }));
  assert.equal((await dono.query(`select count(*)::int as n from crm.oportunidade where etapa = 'perdida' and motivo is null`)).rows[0].n, 0);
  const o = ok(await s.nav.a.get(`/oportunidades/${id}`), 200); assert.equal(o.motivo, 'preco');
  assert.equal((await s.nav.a.put(`/oportunidades/${id}`, { titulo: o.titulo, valor: '9', previsao: o.previsao, versao: o.versao })).status, 422);
  ok(await s.nav.a.post(`/oportunidades/${id}/etapa`, { para: 'negociacao' })); assert.equal(ok(await s.nav.a.get(`/oportunidades/${id}`), 200).motivo, null);
  assert.equal(ok(await s.nav.dir.get('/oportunidades'), 200).perdas.length, 0);
});

test('proposta aceita ganha a oportunidade ligada', async () => {
  const c = await s.novaConta('a', {}), d = s.pedido(c);
  const p = ok(await s.nav.a.post('/propostas', { conta_id: c, condicao_id: s.cond, validade: dia(5), itens: d.itens }));
  const o = ok(await s.nav.a.post('/oportunidades', { conta_id: c, titulo: 'Verão', valor: '1', previsao: dia(3), proposta_id: p.id }));
  const outra = await s.novaConta('a', {}); assert.equal((await s.nav.a.post('/oportunidades', { conta_id: outra, titulo: 'Troca', valor: '1', previsao: dia(3), proposta_id: p.id })).status, 422);
  ok(await s.nav.a.post(`/propostas/${p.id}/enviar`)); ok(await s.nav.a.post(`/propostas/${p.id}/pedido`));
  const v = ok(await s.nav.a.get(`/oportunidades/${o.id}`), 200); assert.equal(v.etapa, 'ganha'); assert.equal(Number(v.valor), 3990);
});

test('distribuição sugere quem atende o estado e equilibra; cada um só vê os seus', async () => {
  await dono.query(`update crm.lead set representante_id = null where situacao = 'novo'`); await dono.query(`delete from crm.lead_evento where lead_id in (select id from crm.lead where situacao = 'novo')`);
  const ids = []; for (let i = 0; i < 4; i++) ids.push(ok(await s.nav.g1.post('/leads', lead())).id);
  const sc = ok(await s.nav.dir.post('/leads', lead({ uf: 'SC' }))).id, am = ok(await s.nav.dir.post('/leads', lead({ uf: 'AM' }))).id;
  assert.equal((await s.nav.a.get(`/leads/${ids[0]}`)).status, 404); assert.equal((await s.nav.g1.get(`/leads/${sc}`)).status, 404); assert.equal((await s.nav.g2.get(`/leads/${am}`)).status, 404);
  const r = ok(await s.nav.dir.post('/leads/distribuir')); assert.equal(r.distribuidos, 5); assert.equal(r.sem_representante, 1);
  const { rows } = await dono.query(`select representante_id as r, count(*)::int as n from crm.lead where situacao in ('novo','em_contato','qualificado') and uf = 'SP' group by 1`); assert.ok(Math.abs(rows[0].n - rows[1].n) <= 1, JSON.stringify(rows));
  assert.equal((await dono.query('select representante_id from crm.lead where id = $1', [sc])).rows[0].representante_id, s.p.c.id);
  assert.equal((await s.nav.a.post('/leads/distribuir')).status, 403); assert.equal((await s.nav.g1.post(`/leads/${ids[0]}/distribuir`, { representante_id: s.p.c.id })).status, 400);
  for (const k of ['at', 'q', 'mk', 'adm']) { assert.equal((await s.nav[k].get('/leads')).status, 403, k); assert.equal((await s.nav[k].get('/oportunidades')).status, 403, k); }
  const c = await s.novaConta('c', { uf: 'SC' }), o = ok(await s.nav.c.post('/oportunidades', { conta_id: c, titulo: 'Só do Sul', valor: '10', previsao: dia(1) }));
  assert.equal((await s.nav.a.get(`/oportunidades/${o.id}`)).status, 404); assert.equal((await s.nav.g1.get(`/oportunidades/${o.id}`)).status, 404); ok(await s.nav.g2.get(`/oportunidades/${o.id}`), 200);
  assert.equal((await s.nav.a.post('/oportunidades', { conta_id: c, titulo: 'Invasão', valor: '10', previsao: dia(1) })).status, 404);
});

test('site envia lead com a chave; sem ela, ou desativada, é recusado', async () => {
  const { chave } = ok(await s.nav.adm.post('/chaves-site', { nome: 'Site institucional' })); assert.equal((await s.nav.dir.post('/chaves-site', { nome: 'x1' })).status, 403);
  const manda = (corpo, k = chave) => fetch(`${base}/entrada/leads`, { method: 'POST', headers: { 'content-type': 'application/json', ...(k ? { authorization: `Bearer ${k}` } : {}) }, body: JSON.stringify(corpo) }).then(async (r) => ({ status: r.status, d: await r.json() }));
  const l = { ...lead({ uf: 'PR', chave: 'form-1' }), origem: 'representante', representante_id: s.p.a.id };
  ok(await manda(l)); ok(await manda(l)); ok(await manda({ ...l, chave: 'form-2', mensagem: 'Oi de novo' }));
  const { rows } = await dono.query('select origem, representante_id, situacao from crm.lead where cnpj = $1', [l.cnpj]); assert.deepEqual(rows, [{ origem: 'site', representante_id: null, situacao: 'novo' }]);
  assert.ok(ok(await s.nav.g2.get('/avisos'), 200).itens.some((a) => a.tipo === 'lead'));
  const cliente = (await dono.query('select cnpj from crm.conta limit 1')).rows[0].cnpj; assert.deepEqual((await manda(lead({ cnpj: cliente }))).d, { recebido: true });
  assert.equal((await manda(l, null)).status, 401); assert.equal((await manda(l, 'site_' + 'a'.repeat(43))).status, 401); assert.equal((await manda({ empresa: 'x' })).status, 400);
  const k = ok(await s.nav.adm.get('/chaves-site'), 200)[0]; assert.ok(!JSON.stringify(k).includes('hash')); ok(await s.nav.adm.post(`/chaves-site/${k.id}/desativar`)); assert.equal((await manda(lead())).status, 401);
});
