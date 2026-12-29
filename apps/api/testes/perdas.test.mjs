import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { cenario, descer, dia, dono, subir } from './apoio.mjs';

let s, x = {};
const ok = (r, st = 201) => { assert.equal(r.status, st, JSON.stringify(r.d)); return r.d; };
/** Venda antiga direto no banco: { diasAtrás, metros }. */
async function vendas(conta, lista) {
  const c = (await dono.query('select representante_id, regiao_id from crm.conta where id = $1', [conta])).rows[0];
  await dono.query('alter table crm.pedido disable trigger user'); await dono.query('alter table crm.pedido_item disable trigger user');
  for (const [d, valor, sit = 'entregue'] of lista) await dono.query(`insert into crm.pedido (conta_id, representante_id, regiao_id, condicao_id, data, data_prometida, situacao, subtotal, criado_por, motivo_cancelamento, origem) values ($1,$2,$3,$4,$5,$5,$6,$7,$2,'x','importacao')`, [conta, c.representante_id, c.regiao_id, s.cond, dia(-d), sit, valor]);
  await dono.query('alter table crm.pedido enable trigger user'); await dono.query('alter table crm.pedido_item enable trigger user');
}
const calcular = async (d) => { await dono.query('select crm.recalcular_perdas($1)', [d ?? dia(0)]); };
const ind = async (c) => (await dono.query('select situacao, perdida::float8 as perdida, atual::float8 as atual, anterior::float8 as anterior from crm.conta_indicador where conta_id = $1', [c])).rows[0];
const meses = (de, ate, v) => Array.from({ length: Math.floor((ate - de) / 25) + 1 }, (_, i) => [de + i * 25, v]);
before(async () => { await subir(); s = await cenario(); });
after(descer);

test('regra de queda: 30% abaixo do mesmo período do ano passado, na borda exata', async () => {
  const casos = [
    ['queda', 70, 'queda', 30], ['quase', 71, 'estavel', 0], ['igual', 100, 'estavel', 0], ['cresce', 110, 'crescendo', 0], ['quasecresce', 109, 'estavel', 0]];
  for (const [n, atual, sit, perdida] of casos) {
    x[n] = await s.novaConta('a', {}); await vendas(x[n], [[20, atual], [365 + 20, 100], [10, 999, 'cancelado'], [15, 999, 'rascunho'], [120, 5000]]);
    await calcular(); assert.deepEqual(await ind(x[n]), { situacao: sit, perdida, atual, anterior: 100 }, n);
  }
  x.nova = await s.novaConta('a', {}); await vendas(x.nova, [[5, 10]]); await calcular(); assert.equal((await ind(x.nova)).situacao, 'crescendo');
  x.vazia = await s.novaConta('a', {}); await calcular(); assert.equal((await ind(x.vazia)).situacao, 'estavel');
  // Parada: comprava a cada 25 dias e está há mais de 50 sem comprar.
  x.parada = await s.novaConta('a', {}); await vendas(x.parada, meses(51, 600, 100)); await calcular(); assert.equal((await ind(x.parada)).situacao, 'parada');
  x.ainda = await s.novaConta('a', {}); await vendas(x.ainda, meses(49, 600, 100)); await calcular(); assert.notEqual((await ind(x.ainda)).situacao, 'parada');
});

test('20 contas batem com uma conferência feita por fora, e a soma das regiões é igual ao Brasil', async () => {
  let r = 7; const ac = () => ((r = (r * 48271) % 2147483647) / 2147483647), todas = [];
  for (let i = 0; i < 20; i++) {
    const [q, uf] = i % 3 ? ['a', 'SP'] : ['c', 'SC'], c = await s.novaConta(q, { uf });
    const l = Array.from({ length: Math.floor(ac() * 30) }, () => [Math.floor(ac() * 760), Math.round(ac() * 900000) / 100 + 1]); await vendas(c, l); todas.push([c, l]);
  }
  await calcular();
  // Conferência independente, em JavaScript, a partir da lista de vendas. Centavos inteiros.
  const h = new Date(dia(0) + 'T00:00:00Z'), antes = new Date(h); antes.setUTCFullYear(h.getUTCFullYear() - 1); const ano = Math.round((h - antes) / 864e5);
  for (const [c, l] of todas) {
    const soma = (de, ate) => l.filter(([d]) => d >= de && d < ate).reduce((t, [, v]) => t + Math.round(v * 100), 0);
    const atual = soma(0, 90), anterior = soma(ano, ano + 90), rec = l.filter(([d]) => d < 730), dias = [...new Set(rec.map(([d]) => d))].sort((a, b) => a - b);
    const intervalo = dias.length >= 3 ? (dias.at(-1) - dias[0]) / (dias.length - 1) : null;
    const sit = intervalo !== null && dias[0] > Math.max(2 * intervalo, 30) ? 'parada' : anterior > 0 && atual <= anterior * 0.7 ? 'queda' : atual > 0 && atual >= anterior * 1.1 ? 'crescendo' : 'estavel';
    const v = await ind(c); assert.equal(v.situacao, sit, JSON.stringify([v, l])); assert.equal(Math.round(v.atual * 100), atual); assert.equal(Math.round(v.anterior * 100), anterior);
    assert.equal(Math.round(v.perdida * 100), ['queda', 'parada'].includes(sit) ? Math.max(anterior - atual, 0) : 0);
  }
  const p = ok(await s.nav.dir.get('/painel?por=regiao'), 200), soma = (l, k) => l.reduce((t, g) => t + Math.round(Number(g[k]) * 100), 0);
  assert.equal(p.grupos.length, 2);
  for (const k of ['contas', 'perdida', 'atual', 'anterior', 'em_risco', 'contas_queda', 'vendas', 'casos', 'sem_acao']) assert.equal(soma(p.grupos, k), Math.round(Number(p.total[k]) * 100), k);
  for (const por of ['uf', 'representante']) assert.equal(soma(ok(await s.nav.dir.get(`/painel?por=${por}`), 200).grupos, 'perdida'), Math.round(p.total.perdida * 100));
  // O que o gerente vê é igual à linha dele no Brasil, inclusive na análise.
  const g1 = ok(await s.nav.g1.get('/painel?por=representante'), 200); assert.equal(g1.total.perdida, p.grupos.find((g) => g.chave === s.r1).perdida);
  const a = ok(await s.nav.dir.get('/perdas'), 200); assert.equal(Number(a.total.perdida), Number(p.total.perdida)); assert.equal(a.origem.reduce((t, o) => t + Math.round(o.perdida * 100), 0), Math.round(p.total.perdida * 100));
  assert.equal(Number(ok(await s.nav.g1.get('/perdas'), 200).total.perdida), Number(g1.total.perdida));
  // Pedir outra região não amplia o alcance.
  assert.equal(ok(await s.nav.g1.get(`/painel?regiao=${s.r2}`), 200).total.contas, 0); assert.equal(ok(await s.nav.g1.get(`/perdas?regiao=${s.r2}`), 200).total.contas, 0);
});

test('queda vira aviso uma vez, com tarefa, casos ligados e motivo do representante', async () => {
  const c = await s.novaConta('a', {}); await vendas(c, [[20, 10], [385, 1000]]);
  const k = ok(await s.nav.a.post('/casos', { conta_id: c, categoria_id: 'entrega', titulo: 'Entrega atrasou', descricao: 'Chegou tarde.' }));
  await calcular(); await calcular();
  let v = ok(await s.nav.a.get(`/contas/${c}/perdas`), 200); assert.equal(v.quedas.length, 1); assert.equal(v.saude, 'risco'); assert.equal(v.quedas[0].casos[0].id, k.id); assert.equal(v.tarefas.length, 1);
  const q = v.quedas[0].id, av = ok(await s.nav.a.get('/avisos'), 200).itens.filter((a) => a.link.includes(c)); assert.equal(av.length, 1); assert.match(av[0].titulo, /990,00.*último pedido em.*1 reclamação/);
  assert.equal((await s.nav.a.post(`/quedas/${q}/etapa`, { para: 'perdida' })).status, 422); // sem motivo
  assert.equal((await s.nav.a.post(`/quedas/${q}/cobrar`, { mensagem: 'e aí?' })).status, 403); assert.equal((await s.nav.b.post(`/quedas/${q}/motivo`, { motivo_id: v.motivos[0].id })).status, 404);
  ok(await s.nav.g1.post(`/quedas/${q}/cobrar`, { mensagem: 'Já falou com o cliente?' })); assert.ok(ok(await s.nav.a.get('/avisos'), 200).itens.some((a) => a.titulo.includes('Já falou')));
  ok(await s.nav.a.post(`/quedas/${q}/motivo`, { motivo_id: v.motivos.find((m) => m.nome === 'Preço').id, detalhe: 'Concorrente 8% abaixo' }));
  v = ok(await s.nav.a.get(`/contas/${c}/perdas`), 200); assert.equal(v.quedas[0].situacao, 'em_contato'); assert.equal(v.quedas[0].motivo, 'Preço');
  const { como } = await import('../dist/banco/banco.js');
  await assert.rejects(como({ ...s.p.a, perfil: 'representante', ip: '', requisicao: '' }, (tx) => tx.roda('update crm.queda set valor_perdido = 0 where id = $1', [q])), /calculados pelo CRM/);
  // Voltou a comprar: fecha sozinho, guarda o valor e avisa.
  await vendas(c, [[1, 1200]]); await calcular(); v = ok(await s.nav.a.get(`/contas/${c}/perdas`), 200);
  assert.equal(v.quedas[0].situacao, 'recuperada'); assert.equal(Number(v.quedas[0].valor_recuperado), 1200); assert.equal(v.tarefas.length, 0);
});

test('perda assumida não repete aviso até o cliente voltar e cair de novo', async () => {
  const c = await s.novaConta('a', {}); await vendas(c, [[20, 10], [385, 1000]]); await calcular();
  let v = ok(await s.nav.a.get(`/contas/${c}/perdas`), 200); const q = v.quedas[0].id;
  ok(await s.nav.a.post(`/quedas/${q}/motivo`, { motivo_id: v.motivos[0].id })); ok(await s.nav.a.post(`/quedas/${q}/etapa`, { para: 'perdida', nota: 'Fechou a fábrica' }));
  await calcular(); v = ok(await s.nav.a.get(`/contas/${c}/perdas`), 200); assert.equal(v.quedas.length, 1); assert.equal(v.tarefas.length, 0);
  await vendas(c, [[1, 1500]]); await calcular(); await dono.query(`delete from crm.pedido where conta_id = $1 and total = 1500`, [c]); await calcular();
  assert.equal(ok(await s.nav.a.get(`/contas/${c}/perdas`), 200).quedas.length, 2);
});

test('queda sem ação sobe para o gerente e depois para a diretora', async () => {
  const c = await s.novaConta('c', { uf: 'SC' }); await vendas(c, [[20, 10], [385, 1000]]); await calcular();
  const lista = async (k) => ok(await s.nav[k].get('/avisos'), 200).itens.filter((a) => a.link.includes(c)).length;
  const mais = async (n) => (await dono.query('select crm.mais_dias_uteis($1, $2)::text as d', [dia(0), n])).rows[0].d;
  await dono.query('select crm.rotina_quedas($1)', [await mais(5)]); assert.equal(await lista('g2'), 0);
  await dono.query('select crm.rotina_quedas($1)', [await mais(6)]); await dono.query('select crm.rotina_quedas($1)', [await mais(6)]); assert.equal(await lista('g2'), 1); assert.equal(await lista('dir'), 0); assert.equal(await lista('g1'), 0);
  await dono.query('select crm.rotina_quedas($1)', [await mais(11)]); assert.equal(await lista('dir'), 1);
});

test('cada perfil vê o seu: qualidade só totais por lote, atendimento e administrador nada', async () => {
  const o = ok(await s.nav.q.get('/perdas/origens'), 200); assert.ok(o.length); assert.ok(!('nome_fantasia' in o[0]));
  for (const k of ['q', 'at', 'mk', 'adm', 'a']) assert.equal((await s.nav[k].get('/perdas')).status, 403, k);
  for (const k of ['q', 'at', 'mk', 'adm']) assert.equal((await s.nav[k].get('/painel')).status, 403, k);
  assert.equal((await s.nav.adm.get(`/contas/${x.queda}/perdas`)).status, 403); assert.equal((await s.nav.b.get(`/contas/${x.queda}/perdas`)).status, 404);
  const h = ok(await s.nav.a.get(`/contas/${x.queda}/historico`), 200); assert.equal(h.meses.length, 24);
  ok(await s.nav.dir.post('/ajustes/perdas/recalcular')); assert.equal((await s.nav.g1.post('/ajustes/perdas/recalcular')).status, 403);
  ok(await s.nav.adm.patch('/ajustes/perdas', { queda_pct: '40', queda_dias: 90, crescimento_pct: '10', parada_fator: '2', parada_minimo_dias: 30, queda_dias_sem_acao: 5, queda_casos_dias: 180 }), 200);
  await calcular(); assert.equal((await ind(x.queda)).situacao, 'estavel');
});

test('tarefa: gerente passa para o representante, que conclui; transferência leva a tarefa', async () => {
  const c = await s.novaConta('a', {}); ok(await s.nav.g1.post('/tarefas', { conta_id: c, titulo: 'Visitar na semana', vence_em: dia(5), responsavel: 'representante' }));
  const t = ok(await s.nav.a.get('/painel/carteira'), 200).tarefas.find((k) => k.conta_id === c); assert.ok(t);
  assert.equal((await s.nav.c.post(`/tarefas/${t.id}/concluir`, { resultado: 'feito' })).status, 404);
  assert.equal((await s.nav.a.post('/tarefas', { conta_id: c, titulo: 'Passado', vence_em: dia(-1) })).status, 400);
  ok(await s.nav.g1.post('/transferencias', { de: s.p.a.id, para: s.p.b.id, contas: [c], motivo: 'Troca de carteira' }));
  ok(await s.nav.b.post(`/tarefas/${t.id}/concluir`, { resultado: 'Visita feita' }));
});

test('rotina da noite roda uma vez por dia, mesmo com dois processos', async () => {
  const { comoTarefa } = await import('../dist/banco/banco.js');
  const r = await Promise.all([1, 2, 3].map(() => comoTarefa((tx) => tx.um('select crm.rotina_diaria() as r'))));
  assert.equal(r.filter((k) => k.r).length, 1);
});
