import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { cenario, descer, dia, dono, subir } from './apoio.mjs';

let k, ca, cc;
before(async () => { await subir(); k = await cenario(); ca = await k.novaConta('a'); cc = await k.novaConta('c', { uf: 'SC' }); });
after(descer);
const ver = async (q, id) => (await k.nav[q].get(`/pedidos/${id}`)).d;

test('o preço vem da tabela, mesmo que a tela envie outro', async () => {
  const id = await k.criar('a', ca, { itens: [{ artigo_id: k.art, cor_id: k.cor(k.art, 'Coral'), quantidade: '100.5', preco: '0.01' }], total: '1' });
  const p = await ver('a', id);
  assert.equal(p.subtotal, '4009.95'); assert.equal(p.itens[0].preco, '39.9000');
  assert.equal((await k.nav.a.post('/pedidos', k.pedido(ca, { itens: [{ artigo_id: k.peca, cor_id: k.cor(k.art, 'Coral'), quantidade: '1' }] }))).status, 400, 'cor de outro artigo');
  assert.equal((await k.nav.a.post('/pedidos', k.pedido(ca, { itens: [{ artigo_id: k.peca, cor_id: k.cor(k.peca, 'Coral'), quantidade: '1.5' }] }))).status, 400, 'meia peça');
  for (const q of ['0', '-1', '1e9', 'NaN']) assert.equal((await k.nav.a.post('/pedidos', k.pedido(ca, { itens: [{ artigo_id: k.art, cor_id: k.cor(k.art, 'Coral'), quantidade: q }] }))).status, 400, q);
});

test('ninguém vende para cliente de outra carteira nem lê o pedido', async () => {
  assert.equal((await k.nav.a.post('/pedidos', k.pedido(cc))).status, 400);
  const id = await k.criar('c', cc);
  for (const q of ['a', 'g1']) { assert.equal((await k.nav[q].get(`/pedidos/${id}`)).status, 404); assert.equal((await k.nav[q].post(`/pedidos/${id}/cancelar`, { motivo: 'invasão' })).status, 404); }
  assert.equal((await k.nav.at.post('/pedidos', k.pedido(cc))).status, 403);
});

test('desconto: 8% direto, 15% gerente, acima só diretora', async () => {
  const caso = async (d) => { const id = await k.criar('a', ca, { desconto_pct: d, motivo_desconto: 'Volume maior' }); return [id, (await k.confirmar('a', id)).d]; };
  assert.equal((await caso('8'))[1].situacao, 'confirmado');
  const [id12, r12] = await caso('12'); assert.deepEqual(r12, { situacao: 'em_aprovacao', nivel: 'gerente' });
  const [id15] = await caso('15'); const [id16, r16] = await caso('15.01'); assert.equal(r16.nivel, 'diretora');
  const fila = async (q) => (await k.nav[q].get('/aprovacoes')).d.pendentes;
  const ap = Object.fromEntries((await fila('g1')).map((x) => [x.pedido_id, x]));
  assert.equal(ap[id15].pode, true); assert.equal(ap[id16].pode, false);
  assert.ok(!(await fila('g2')).some((x) => x.pedido_id === id12));
  assert.equal((await k.nav.a.post(`/aprovacoes/${ap[id12].id}/decidir`, { decisao: 'aprovada' })).status, 403);
  assert.equal((await k.nav.g2.post(`/aprovacoes/${ap[id12].id}/decidir`, { decisao: 'aprovada' })).status, 404);
  assert.equal((await k.nav.g1.post(`/aprovacoes/${ap[id16].id}/decidir`, { decisao: 'aprovada' })).status, 422);
  assert.equal((await k.nav.g1.post(`/aprovacoes/${ap[id12].id}/decidir`, { decisao: 'aprovada' })).status, 201);
  assert.equal((await k.nav.dir.post(`/aprovacoes/${ap[id12].id}/decidir`, { decisao: 'recusada', comentario: 'tarde' })).status, 409);
  assert.equal((await ver('a', id12)).situacao, 'confirmado');
  assert.equal((await k.nav.dir.post(`/aprovacoes/${ap[id16].id}/decidir`, { decisao: 'recusada' })).status, 400, 'recusa pede explicação');
  assert.equal((await k.nav.dir.post(`/aprovacoes/${ap[id16].id}/decidir`, { decisao: 'recusada', comentario: 'Margem baixa' })).status, 201);
  const p = await ver('a', id16); assert.equal(p.situacao, 'rascunho'); assert.equal(p.aprovacoes[0].comentario, 'Margem baixa');
});

test('quem pede não aprova o próprio desconto', async () => {
  const id = await k.criar('g1', ca, { desconto_pct: '20', motivo_desconto: 'Conta nova' });
  assert.equal((await k.confirmar('g1', id)).d.nivel, 'diretora');
  const a = (await k.nav.g1.get('/aprovacoes')).d.pendentes.find((x) => x.pedido_id === id);
  assert.equal(a.pode, false);
  assert.equal((await k.nav.g1.post(`/aprovacoes/${a.id}/decidir`, { decisao: 'aprovada' })).status, 403);
  const id2 = await k.criar('g1', ca, { desconto_pct: '12' });
  assert.equal((await k.confirmar('g1', id2)).d.situacao, 'confirmado', 'dentro da própria alçada');
});

test('o banco barra atalho: desconto sem aprovação e etapa fora de ordem', async () => {
  const { como } = await import('../dist/banco/banco.js');
  const eu = { id: k.p.a.id, ip: '', requisicao: '' };
  const id = await k.criar('a', ca, { desconto_pct: '30', motivo_desconto: 'x x x' });
  await assert.rejects(como(eu, (tx) => tx.roda(`update crm.pedido set situacao = 'confirmado' where id = $1`, [id])), /aprovação/);
  await assert.rejects(como(eu, (tx) => tx.roda(`update crm.pedido set situacao = 'entregue' where id = $1`, [id])), /não pode passar/);
  await k.confirmar('a', id);
  await assert.rejects(como(eu, (tx) => tx.roda(`update crm.aprovacao set situacao = 'aprovada', decidido_por = $2 where pedido_id = $1`, [id, k.p.a.id])), /alçada/);
  await assert.rejects(como(eu, (tx) => tx.roda(`update crm.pedido set desconto_pct = 0 where id = $1`, [id])), /rascunho/);
  await assert.rejects(como(eu, (tx) => tx.roda(`update crm.pedido_item set preco = 1 where pedido_id = $1`, [id])), /rascunho/);
});

test('proposta vira pedido com os mesmos itens, uma vez só', async () => {
  const corpo = { ...k.pedido(ca, { desconto_pct: '5' }), validade: dia(5) };
  const id = (await k.nav.a.post('/propostas', corpo)).d.id;
  assert.equal((await k.nav.a.post(`/propostas/${id}/pedido`)).status, 400, 'rascunho não vira pedido');
  assert.equal((await k.nav.a.post(`/propostas/${id}/enviar`)).status, 201);
  const pdf = await k.nav.a.get(`/propostas/${id}/pdf`);
  assert.equal(pdf.h.get('content-type'), 'application/pdf'); assert.ok(pdf.d.startsWith('%PDF'));
  assert.equal((await k.nav.c.get(`/propostas/${id}/pdf`)).status, 404);
  const dois = await Promise.all([1, 2].map(() => k.nav.a.post(`/propostas/${id}/pedido`)));
  assert.deepEqual(dois.map((r) => r.status).sort(), [201, 400]);
  const p = await ver('a', dois.find((r) => r.status === 201).d.id), o = (await k.nav.a.get(`/propostas/${id}`)).d;
  assert.equal(o.situacao, 'aceita'); assert.equal(p.total, o.total); assert.equal(p.desconto_pct, '5.00');
  assert.deepEqual(p.itens.map((i) => [i.artigo_id, i.cor_id, i.quantidade, i.preco]), o.itens.map((i) => [i.artigo_id, i.cor_id, i.quantidade, i.preco]));
});

test('tabela nova muda o preço do rascunho antes de confirmar, mas não o da proposta', async () => {
  const r = await k.criar('a', ca);
  const prop = (await k.nav.a.post('/propostas', { ...k.pedido(ca), validade: dia(5) })).d.id;
  await k.nav.a.post(`/propostas/${prop}/enviar`);
  const pp = (await k.nav.a.post(`/propostas/${prop}/pedido`)).d.id;
  await dono.query(`alter table crm.tabela_preco_item disable trigger preco_item_guarda`);
  await dono.query('update crm.tabela_preco_item set preco = 50 where artigo_id = $1', [k.art]);
  await dono.query(`alter table crm.tabela_preco_item enable trigger preco_item_guarda`);
  assert.equal((await k.confirmar('a', r)).d.precos_atualizados, true);
  assert.equal((await ver('a', r)).total, '5000.00');
  assert.equal((await k.confirmar('a', r)).d.situacao, 'confirmado');
  const v = await ver('a', pp);
  assert.equal((await k.nav.a.put(`/pedidos/${pp}`, { ...k.pedido(ca), versao: v.versao })).status, 200);
  assert.equal((await k.confirmar('a', pp)).d.situacao, 'confirmado');
  assert.equal((await ver('a', pp)).total, '3990.00');
});

test('tabela publicada é imutável e a vigência não se sobrepõe', async () => {
  const t = (await k.nav.dir.post('/tabelas', { nome: 'Futura', inicio: dia(30), itens: [{ artigo_id: k.art, preco: '55' }] })).d.id;
  assert.equal((await k.nav.dir.post(`/tabelas/${t}/publicar`)).status, 201);
  assert.equal((await k.nav.dir.put(`/tabelas/${t}`, { nome: 'x x', inicio: dia(30), itens: [{ artigo_id: k.art, preco: '1' }] })).status, 400);
  const l = (await k.nav.dir.get('/tabelas')).d; assert.equal(l.find((x) => x.nome === 'Base').fim, dia(29));
  const t2 = (await k.nav.dir.post('/tabelas', { nome: 'Choque', inicio: dia(10), fim: dia(40), itens: [{ artigo_id: k.art, preco: '55' }] })).d.id;
  assert.equal((await k.nav.dir.post(`/tabelas/${t2}/publicar`)).status, 409);
});

test('cancelamento exige motivo e, em preparação, a gerência', async () => {
  const id = await k.criar('a', ca); await k.confirmar('a', id);
  assert.equal((await k.nav.a.post(`/pedidos/${id}/cancelar`, { motivo: '' })).status, 400);
  await k.nav.a.post(`/pedidos/${id}/preparar`);
  assert.equal((await k.nav.a.post(`/pedidos/${id}/cancelar`, { motivo: 'Cliente desistiu' })).status, 403);
  assert.equal((await k.nav.g1.post(`/pedidos/${id}/cancelar`, { motivo: 'Cliente desistiu' })).status, 201);
  assert.equal((await ver('a', id)).eventos.at(-1).motivo, 'Cliente desistiu');
  assert.equal((await k.nav.g1.post(`/pedidos/${id}/preparar`)).status, 400);
});

test('envio repetido pela rede cria um pedido só', async () => {
  const chave = randomUUID();
  const r = await Promise.all([1, 2, 3].map(() => k.nav.a.post('/pedidos', k.pedido(ca, { chave }))));
  assert.equal(new Set(r.map((x) => x.d.id)).size, 1);
});

test('entrega em duas partes com lotes diferentes, sem passar da quantidade', async () => {
  const id = await k.criar('a', ca); await k.confirmar('a', id);
  const item = (await ver('a', id)).itens[0].id;
  const ent = (x) => k.nav.a.post(`/pedidos/${id}/entregas`, { data: dia(0), nota_fiscal: '100', ...x });
  assert.equal((await ent({ itens: [{ pedido_item_id: item, quantidade: '60' }] })).status, 422, 'sem lote');
  assert.equal((await ent({ itens: [{ pedido_item_id: item, quantidade: '60', lotes: [{ codigo: 'L-1', quantidade: '50' }] }] })).status, 422, 'lote não soma');
  assert.equal((await ent({ itens: [{ pedido_item_id: item, quantidade: '101', lotes: [{ codigo: 'L-1', quantidade: '101' }] }] })).status, 422, 'a mais');
  assert.equal((await ent({ data: dia(1), itens: [{ pedido_item_id: item, quantidade: '1', lotes: [{ codigo: 'L-1', quantidade: '1' }] }] })).status, 422, 'no futuro');
  assert.equal((await ver('a', id)).entregas.length, 0, 'recusa não deixa resto');
  const chave = randomUUID(), um = { chave, itens: [{ pedido_item_id: item, quantidade: '60', lotes: [{ codigo: 'l-1', quantidade: '40' }, { codigo: 'L-2', quantidade: '20' }] }] };
  const rep = await Promise.all([ent(um), ent(um)]);
  assert.deepEqual(rep.map((r) => r.d.situacao), ['entregue_parcial', 'entregue_parcial']);
  assert.equal((await ver('a', id)).entregas.length, 1);
  assert.equal((await k.nav.a.post(`/pedidos/${id}/cancelar`, { motivo: 'tarde demais' })).status, 400);
  const corrida = await Promise.all([1, 2].map((n) => ent({ nota_fiscal: `20${n}`, itens: [{ pedido_item_id: item, quantidade: '40', lotes: [{ codigo: 'L-3', quantidade: '40' }] }] })));
  assert.deepEqual(corrida.map((r) => r.status).sort(), [201, 400]);
  const p = await ver('a', id);
  assert.equal(p.situacao, 'entregue'); assert.equal(p.entregas.length, 2);
  assert.deepEqual(p.entregas[0].itens[0].lotes.map((l) => [l.codigo, l.quantidade]), [['L-1', '40.000'], ['L-2', '20.000']]);
  assert.equal((await k.nav.a.post(`/pedidos/${id}/ajustes`, { tipo: 'nota', descricao: 'Nota trocada', motivo: 'Erro de digitação' })).status, 403);
  assert.equal((await k.nav.g1.post(`/pedidos/${id}/ajustes`, { tipo: 'nota', descricao: 'Nota trocada', motivo: 'Erro de digitação', valor: '-10.50' })).status, 201);
  assert.equal((await ver('a', id)).ajustes[0].valor, '-10.50');
});

test('lote: qualidade vê todos os clientes, representante só os seus', async () => {
  for (const [q, c] of [['a', ca], ['c', cc]]) {
    const id = await k.criar(q, c); await k.confirmar(q, id);
    const item = (await ver(q, id)).itens[0].id;
    assert.equal((await k.nav[q].post(`/pedidos/${id}/entregas`, { data: dia(0), nota_fiscal: '9', itens: [{ pedido_item_id: item, quantidade: '100', lotes: [{ codigo: 'L-77', quantidade: '100' }] }] })).status, 201);
  }
  const l = (await k.nav.q.get('/lotes?q=L-77')).d.itens[0];
  assert.equal(l.clientes, 2);
  assert.equal((await k.nav.q.get(`/lotes/${l.id}`)).d.entregas.length, 2);
  assert.deepEqual((await k.nav.a.get(`/lotes/${l.id}`)).d.entregas.map((e) => e.conta_id), [ca]);
  assert.equal((await k.nav.b.get(`/lotes/${l.id}`)).status, 404);
});

test('saldo encerrado e atraso', async () => {
  const id = await k.criar('a', ca); await k.confirmar('a', id);
  const item = (await ver('a', id)).itens[0].id;
  await dono.query('alter table crm.pedido disable trigger pedido_guarda'); await dono.query(`update crm.pedido set data_prometida = current_date - 1, data = current_date - 5 where id = $1`, [id]); await dono.query('alter table crm.pedido enable trigger pedido_guarda');
  assert.equal((await ver('a', id)).atrasado, true);
  assert.ok((await k.nav.g1.get('/pedidos?atrasados=1')).d.itens.some((p) => p.id === id));
  await k.nav.a.post(`/pedidos/${id}/entregas`, { data: dia(0), nota_fiscal: '7', itens: [{ pedido_item_id: item, quantidade: '95', lotes: [{ codigo: 'L-9', quantidade: '95' }] }] });
  assert.equal((await k.nav.a.post(`/pedidos/${id}/encerrar-saldo`, { motivo: 'Cliente aceitou' })).status, 403);
  assert.equal((await k.nav.g1.post(`/pedidos/${id}/encerrar-saldo`, { motivo: 'Cliente aceitou' })).status, 201);
  const p = await ver('a', id); assert.equal(p.situacao, 'entregue'); assert.equal(p.atrasado, false); assert.equal(p.entregas[0].atrasada, true);
});

test('depois da transferência, o histórico segue a conta e a venda antiga não muda de dono', async () => {
  const c = await k.novaConta('a'), id = await k.criar('a', c); await k.confirmar('a', id);
  await k.nav.g1.post('/transferencias', { de: k.p.a.id, para: k.p.b.id, contas: [c], motivo: 'Reorganização' });
  assert.equal((await k.nav.a.get(`/pedidos/${id}`)).status, 404);
  assert.equal((await ver('b', id)).representante, k.p.a.nome);
});
