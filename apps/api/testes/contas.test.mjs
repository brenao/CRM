import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { cenario, cnpj, conta, descer, dono, subir } from './apoio.mjs';
import { cnpjValido, digitosCnpj } from '../dist/contas/cnpj.js';
import { dataBr, numeroBr } from '../dist/importacao/regras.js';

let k;
before(async () => { await subir(); k = await cenario(); });
after(descer);
const nomes = async (q, r = '/contas') => (await k.nav[q].get(r)).d.itens.map((c) => c.id);

test('CNPJ com letras: exemplo da Receita, e banco e servidor concordam', async () => {
  assert.equal(digitosCnpj('12ABC34501DE'), '35');
  const amostras = ['12ABC34501DE35', '12ABC34501DE34', '11222333000181', '11222333000180', '00000000000000', cnpj(), 'A'.repeat(12) + '00', '1122233300018', '12abc34501de35'];
  for (const c of amostras) assert.equal((await dono.query('select crm.cnpj_valido($1) as v', [c])).rows[0].v, cnpjValido(c), c);
  assert.equal((await k.nav.a.post('/contas', conta({ cnpj: '12.abc.345/01de-35' }))).status, 201);
});

test('duas carteiras e duas regiões não se enxergam', async () => {
  const a = await k.novaConta('a'), b = await k.novaConta('b'), c = await k.novaConta('c', { uf: 'SC' });
  const vê = async (q) => { const l = await nomes(q); return [a, b, c].map((x) => l.includes(x)); };
  assert.deepEqual(await vê('a'), [true, false, false]);
  assert.deepEqual(await vê('b'), [false, true, false]);
  assert.deepEqual(await vê('g1'), [true, true, false]);
  assert.deepEqual(await vê('g2'), [false, false, true]);
  for (const q of ['dir', 'at', 'q', 'mk']) assert.deepEqual(await vê(q), [true, true, true], q);
  assert.equal((await k.nav.b.get(`/contas/${a}`)).status, 404);
  assert.equal((await k.nav.b.get(`/contas/${a}/contatos`)).d.length, 0);
  assert.equal((await k.nav.b.post(`/contas/${a}/contatos`, { nome: 'Invasor', papel: 'compras', telefone: '1' })).status, 403);
  const v = (await k.nav.a.get(`/contas/${a}`)).d.conta;
  for (const q of ['b', 'c', 'g2']) assert.equal((await k.nav[q].put(`/contas/${a}`, { ...conta(), versao: v.versao })).status, 404, q);
  for (const q of ['at', 'q', 'mk', 'adm']) assert.equal((await k.nav[q].put(`/contas/${a}`, { ...conta(), versao: v.versao })).status, 403, q);
  for (const q of ['q', 'mk', 'adm']) assert.equal((await k.nav[q].get(`/contas/${a}/contatos`)).status, 403, q);
});

test('CNPJ repetido é recusado, e quem não vê a conta não descobre de quem é', async () => {
  const n = cnpj(); await k.novaConta('a', { cnpj: n });
  const r = await k.nav.c.post('/contas', conta({ cnpj: n, uf: 'SC' }));
  assert.equal(r.status, 409); assert.ok(!r.d.mensagem.includes(k.p.a.nome));
});

test('representante não escolhe outro dono nem se apropria de conta', async () => {
  const r = await k.nav.a.post('/contas', conta({ representante_id: k.p.b.id }));
  assert.equal((await k.nav.a.get(`/contas/${r.d.id}`)).d.conta.representante, k.p.a.nome);
});

test('duas pessoas editando: a segunda é avisada', async () => {
  const id = await k.novaConta('a'), c = (await k.nav.a.get(`/contas/${id}`)).d.conta;
  assert.equal((await k.nav.a.put(`/contas/${id}`, { ...conta({ cnpj: c.cnpj, cidade: 'Santos' }), versao: c.versao })).status, 200);
  assert.equal((await k.nav.g1.put(`/contas/${id}`, { ...conta({ cnpj: c.cnpj }), versao: c.versao })).status, 409);
  assert.equal((await k.nav.a.put(`/contas/${id}`, { ...conta(), versao: c.versao + 1 })).status, 422, 'representante não troca CNPJ');
});

test('grupo econômico soma só o que a pessoa vê, em um nível', async () => {
  const m = await k.novaConta('a'), f = await k.novaConta('b', { matriz_id: undefined });
  const c = (await k.nav.g1.get(`/contas/${f}`)).d.conta;
  assert.equal((await k.nav.g1.put(`/contas/${f}`, { ...conta({ cnpj: c.cnpj }), matriz_id: m, versao: c.versao })).status, 200);
  assert.equal((await k.nav.g1.get(`/contas/${m}`)).d.grupo.length, 2);
  assert.equal((await k.nav.a.get(`/contas/${m}`)).d.grupo.length, 1);
  assert.equal((await k.nav.g1.post('/contas', conta({ matriz_id: f, representante_id: k.p.a.id }))).status, 422);
});

test('consentimento guarda histórico, e contato removido perde os dados pessoais', async () => {
  const id = await k.novaConta('a');
  const c = (await k.nav.a.post(`/contas/${id}/contatos`, { nome: 'Ana Teste', papel: 'compras', email: 'ana@x.com', principal: true })).d.id;
  await k.nav.a.post(`/contatos/${c}/consentimentos`, { canal: 'email', concedido: true, origem: 'Feira' });
  await k.nav.a.post(`/contatos/${c}/consentimentos`, { canal: 'email', concedido: false, origem: 'Pediu por telefone' });
  assert.equal((await k.nav.a.get(`/contas/${id}/contatos`)).d[0].consentimentos.email.concedido, false);
  assert.equal((await dono.query('select count(*)::int as n from crm.consentimento where contato_id = $1', [c])).rows[0].n, 2);
  assert.equal((await k.nav.b.post(`/contatos/${c}/consentimentos`, { canal: 'email', concedido: true, origem: 'xx' })).status, 403);
  assert.equal((await k.nav.a.del(`/contatos/${c}`)).status, 200);
  assert.deepEqual((await dono.query('select nome, email, telefone from crm.contato where id = $1', [c])).rows[0], { nome: 'Contato removido', email: null, telefone: null });
});

test('transferência em bloco: histórico preservado e alçada por região', async () => {
  const ids = [await k.novaConta('b'), await k.novaConta('b')];
  assert.equal((await k.nav.a.post('/transferencias', { de: k.p.b.id, para: k.p.a.id, motivo: 'quero' })).status, 403);
  assert.equal((await k.nav.g1.post('/transferencias', { de: k.p.b.id, para: k.p.c.id, motivo: 'fora da região' })).status, 404);
  assert.equal((await k.nav.g2.post('/transferencias', { de: k.p.b.id, para: k.p.c.id, contas: ids, motivo: 'fora da região' })).status, 404);
  const r = await k.nav.g1.post('/transferencias', { de: k.p.b.id, para: k.p.a.id, contas: ids, motivo: 'Férias do Beto' });
  assert.equal(r.d.transferidas, 2);
  assert.equal((await k.nav.b.get(`/contas/${ids[0]}`)).status, 404);
  const h = (await k.nav.a.get(`/contas/${ids[0]}`)).d.carteira;
  assert.equal(h.length, 2); assert.equal(h[0].motivo, 'Férias do Beto'); assert.ok(h[1].fim);
  const d = await k.nav.dir.post('/transferencias', { de: k.p.a.id, para: k.p.c.id, contas: [ids[0]], motivo: 'Mudou de região' });
  assert.equal(d.d.transferidas, 1);
  assert.equal((await k.nav.g1.get(`/contas/${ids[0]}`)).status, 404);
  assert.equal((await k.nav.g2.get(`/contas/${ids[0]}`)).d.conta.regiao, 'Dois');
});

test('representante com contas não pode ser desativado nem trocar de região', async () => {
  await k.novaConta('b');
  const r = await k.nav.adm.put(`/usuarios/${k.p.b.id}`, { nome: k.p.b.nome, perfil: 'representante', ativo: false, regioes: [k.r1], ufs: ['SP'] });
  assert.equal(r.status, 422); assert.match(r.d.mensagem, /Transfira/);
  assert.equal((await k.nav.adm.put(`/usuarios/${k.p.b.id}`, { nome: k.p.b.nome, perfil: 'representante', ativo: true, regioes: [k.r2], ufs: ['SC'] })).status, 422);
});

test('suposições da equipe são configuráveis: estado em duas regiões e representante com dois gerentes', async () => {
  const reg = { nome: 'Três', ufs: ['SP'], ativa: true };
  assert.equal((await k.nav.dir.post('/regioes', reg)).status, 422);
  const c = (await k.nav.dir.get('/configuracao')).d;
  assert.equal((await k.nav.dir.patch('/configuracao', { ...c, uf_em_uma_regiao: false, representante_uma_regiao: false })).status, 200);
  assert.equal((await k.nav.dir.post('/regioes', reg)).status, 201);
  assert.equal((await k.nav.adm.put(`/usuarios/${k.p.a.id}`, { nome: k.p.a.nome, perfil: 'representante', ativo: true, regioes: [k.r1, k.r2], ufs: ['SP', 'SC'] })).status, 200);
  const id = await k.novaConta('a', { uf: 'SC' });
  assert.equal((await k.nav.a.get(`/contas/${id}`)).d.conta.regiao, 'Dois');
  assert.equal((await k.nav.dir.patch('/configuracao', { ...c, limite_representante: '20', limite_gerente: '10' })).status, 400);
});

test('números e datas brasileiros', () => {
  assert.deepEqual(['1.234,56', 'R$ 39,00', '1.234', '1234', '0,5', '1,2345', 'abc', '', '1,2,3', '-5', '1e5'].map((x) => numeroBr(x, 2)), ['1234.56', '39.00', '1234', '1234', '0.5', null, null, null, null, null, null]);
  assert.deepEqual(['31/02/2026', '5/1/26', '2026-10-05', '05.10.2026', '32/01/2026', 'ontem'].map(dataBr), [null, '2026-01-05', '2026-10-05', '2026-10-05', null, null]);
});
