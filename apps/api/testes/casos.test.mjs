import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { cenario, descer, dia, dono, subir } from './apoio.mjs';

let s, x;
const ok = (r, st = 201) => { assert.equal(r.status, st, JSON.stringify(r.d)); return r.d; };
/** Pedido do cliente entregue com os lotes dados. */
export async function entregue(s, quem, conta, lotes) {
  const id = await s.criar(quem, conta, { itens: [{ artigo_id: s.art, cor_id: s.cor(s.art, 'Coral'), quantidade: String(lotes.length * 50) }] });
  ok(await s.confirmar(quem, id));
  const p = ok(await s.nav[quem].get(`/pedidos/${id}`), 200), item = p.itens[0].id;
  ok(await s.nav[quem].post(`/pedidos/${id}/entregas`, { data: dia(0), nota_fiscal: `NF${p.numero}`, itens: [{ pedido_item_id: item, quantidade: String(lotes.length * 50), lotes: lotes.map((codigo) => ({ codigo, quantidade: '50' })) }] }));
  const l = (await dono.query('select id, codigo from crm.lote')).rows;
  return { pedido: id, item, lote: (c) => l.find((k) => k.codigo === c).id, numero: p.numero };
}
before(async () => {
  await subir(); s = await cenario();
  const at = s.nav.at, op = ok(await at.get('/casos/opcoes'), 200);
  x = { sub: (c, n) => op.subcategorias.find((k) => k.categoria_id === c && (!n || k.nome === n)).id, causa: op.causas[0].id };
  x.conta = await s.novaConta('a', {}); x.outra = await s.novaConta('c', { uf: 'SC' });
  x.e = await entregue(s, 'a', x.conta, ['L-100']);
});
after(descer);
const caso = async (id, quem = 'at') => ok(await s.nav[quem].get(`/casos/${id}`), 200);
const qualidade = (o = {}) => ({ conta_id: x.conta, pedido_id: x.e.pedido, pedido_item_id: x.e.item, categoria_id: 'qualidade', subcategoria_id: x.sub('qualidade', 'Tonalidade'), titulo: 'Tom diferente no rolo', descricao: 'Metade do rolo veio mais clara.', quantidade_afetada: '20', gravidade: 'media', ...o });
const avisos = async (quem) => ok(await s.nav[quem].get('/avisos'), 200).itens.map((a) => a.titulo);
async function ate(id, etapa) {
  ok(await s.nav.at.post(`/casos/${id}/assumir`)); if (etapa === 'triagem') return;
  ok(await s.nav.at.post(`/casos/${id}/analisar`, { versao: (await caso(id)).versao }));
}

test('prazos em horas úteis pulam noite, fim de semana e feriado', async () => {
  const q = async (sql, ...p) => (await dono.query(sql, p)).rows[0].r;
  const somar = (de, min) => q(`select to_char(crm.somar_uteis($1::timestamptz, $2) at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI') as r`, de, min);
  assert.equal(await somar('2027-01-04 14:00-03', 600), '2027-01-05 14:00');
  assert.equal(await somar('2027-01-08 17:00-03', 120), '2027-01-11 09:00'); // sexta para segunda
  assert.equal(await somar('2026-12-24 18:30-03', 60), '2026-12-28 09:00'); // véspera, Natal, fim de semana
  assert.equal(await somar('2027-01-04 05:00-03', 0), '2027-01-04 08:00');
  assert.equal(await q(`select crm.minutos_uteis('2027-01-08 17:00-03', '2027-01-11 09:30-03') as r`), 150);
  assert.equal(await q(`select crm.minutos_uteis('2027-01-09 08:00-03', '2027-01-10 18:00-03') as r`), 0);
  // Somar e contar são inversos em qualquer ponto de partida.
  const { rows } = await dono.query(`select count(*)::int as n from generate_series('2026-12-20 00:07-03'::timestamptz, '2027-02-20', interval '7 hours') d, (values (30),(600),(1234),(6000)) m(v)
    where crm.minutos_uteis(d, crm.somar_uteis(d, m.v)) <> m.v`);
  assert.equal(rows[0].n, 0);
});

test('caso ligado a lote percorre todas as etapas e guarda autor e hora', async () => {
  const { id, protocolo } = ok(await s.nav.a.post('/casos', qualidade()));
  assert.match(protocolo, /^RC-\d\d-\d{6}$/);
  let c = await caso(id);
  assert.equal(c.lote, 'L-100'); assert.equal(c.codigo_email, undefined); assert.equal(c.situacao, 'novo');
  await ate(id);
  c = await caso(id); assert.equal(c.setor, 'qualidade');
  const sol = { solucao: 'credito', resposta: 'Vamos creditar os 20 metros na próxima fatura.', custo_estimado: '800' };
  assert.match((await s.nav.at.post(`/casos/${id}/solucao`, { ...sol, versao: c.versao })).d.mensagem, /laudo/);
  ok(await s.nav.q.post(`/casos/${id}/laudo`, { laudo: 'Variação de tom confirmada em 20 metros.', causa_raiz_id: x.causa, versao: c.versao }));
  c = await caso(id);
  const r = ok(await s.nav.at.post(`/casos/${id}/solucao`, { ...sol, versao: c.versao })); assert.equal(r.aprovacao, null);
  c = await caso(id);
  assert.match((await s.nav.at.post(`/casos/${id}/encerrar`, { causa_raiz_id: x.causa, custo: '800', versao: c.versao })).d.mensagem, /Responda ao cliente/);
  ok(await s.nav.at.post(`/casos/${id}/mensagens`, { tipo: 'resposta', texto: sol.resposta }));
  c = await caso(id); assert.ok(c.respondido_em);
  ok(await s.nav.at.post(`/casos/${id}/encerrar`, { causa_raiz_id: x.causa, custo: '800', versao: c.versao }));
  c = await caso(id);
  assert.deepEqual(c.eventos.filter((e) => e.tipo === 'etapa').map((e) => e.para), ['triagem', 'analise', 'solucao_proposta', 'encerrado']);
  assert.ok(c.eventos.filter((e) => e.tipo === 'etapa').every((e) => e.autor && e.em));
  // Cliente não aceitou: reabre com prazo novo.
  ok(await s.nav.at.post(`/casos/${id}/aceite`, { aceitou: false, comentario: 'O crédito não apareceu.' }));
  c = await caso(id); assert.equal(c.situacao, 'analise'); assert.equal(c.reaberturas, 1); assert.equal(c.cliente_aceitou, false);
});

test('representante é avisado, acompanha e não altera; outra carteira não vê', async () => {
  const { id } = ok(await s.nav.at.post('/casos', qualidade({ canal: 'telefone', gravidade: 'critica', titulo: 'Furo em todo o rolo' })));
  assert.ok((await avisos('a')).some((t) => t.includes('Furo em todo o rolo')));
  assert.ok((await avisos('g1')).some((t) => t.startsWith('Reclamação crítica')));
  assert.equal((await avisos('g2')).length, 0);
  await caso(id, 'a'); await caso(id, 'g1');
  for (const k of ['b', 'c', 'g2']) assert.equal((await s.nav[k].get(`/casos/${id}`)).status, 404, k);
  for (const k of ['mk', 'adm']) assert.equal((await s.nav[k].get(`/casos/${id}`)).status, 403, k);
  assert.equal((await s.nav.a.post(`/casos/${id}/assumir`)).status, 403);
  ok(await s.nav.a.post(`/casos/${id}/mensagens`, { texto: 'Cliente pede retorno hoje.' }));
  assert.equal((await s.nav.a.post(`/casos/${id}/mensagens`, { texto: 'Oi', tipo: 'resposta' })).status, 400);
  assert.equal((await s.nav.b.post('/casos', qualidade())).status, 403);
  // Marketing só sabe que há caso crítico.
  const m = ok(await s.nav.mk.get('/contas'), 200).itens.find((k) => k.id === x.conta);
  assert.equal(m.critico, true); assert.equal(m.casos, undefined);
});

test('o banco segura alteração fora do perfil mesmo com falha na API', async () => {
  const { como } = await import('../dist/banco/banco.js');
  const { id } = ok(await s.nav.at.post('/casos', qualidade()));
  const eu = (k, perfil) => ({ ...s.p[k], perfil, ip: '', requisicao: '', sessao: '' });
  await assert.rejects(como(eu('q', 'qualidade'), (tx) => tx.roda(`update crm.caso set titulo = 'xxx' where id = $1`, [id])), /perfil não altera/);
  await assert.rejects(como(eu('g1', 'gerente'), (tx) => tx.roda(`update crm.caso set custo = 1 where id = $1`, [id])), /perfil não altera/);
  assert.equal(await como(eu('a', 'representante'), (tx) => tx.roda(`update crm.caso set titulo = 'xxx' where id = $1`, [id])), 0);
  await assert.rejects(como(eu('at', 'atendimento'), (tx) => tx.roda(`update crm.caso set situacao = 'encerrado' where id = $1`, [id])), /não pode ir/);
  await assert.rejects(como(eu('at', 'atendimento'), (tx) => tx.todos('select * from crm.consumidor')), /permission denied/);
  await assert.rejects(como(eu('at', 'atendimento'), (tx) => tx.todos('select crm.rotina_prazos()')), /permission denied/);
  await assert.rejects(como(eu('at', 'atendimento'), (tx) => tx.roda('update crm.caso_evento set texto = $1', ['x'])), /permission denied/);
});

test('solução acima da alçada passa por gerente ou diretora', async () => {
  const novo = async (custo) => {
    const { id } = ok(await s.nav.at.post('/casos', qualidade({ categoria_id: 'comercial', subcategoria_id: x.sub('comercial') })));
    await ate(id);
    ok(await s.nav.at.post(`/casos/${id}/solucao`, { solucao: 'credito', resposta: 'Vamos devolver a diferença cobrada.', custo_estimado: custo, versao: (await caso(id)).versao }));
    return id;
  };
  const a = await novo('5000'); let c = await caso(a, 'g1'); assert.equal(c.aprovacao_nivel, 'gerente'); assert.equal(c.alcada, true);
  ok(await s.nav.at.post(`/casos/${a}/mensagens`, { tipo: 'resposta', texto: 'Estamos avaliando.' }));
  assert.equal((await s.nav.at.post(`/casos/${a}/encerrar`, { causa_raiz_id: x.causa, custo: '5000', versao: (await caso(a)).versao })).status, 422);
  assert.equal((await s.nav.g2.post(`/casos/${a}/decidir`, { decisao: 'aprovada', versao: c.versao })).status, 404);
  assert.equal((await s.nav.g1.post(`/casos/${a}/decidir`, { decisao: 'recusada', versao: c.versao })).status, 400);
  ok(await s.nav.g1.post(`/casos/${a}/decidir`, { decisao: 'aprovada', versao: (await caso(a)).versao }));
  assert.match((await s.nav.at.post(`/casos/${a}/encerrar`, { causa_raiz_id: x.causa, custo: '9000', versao: (await caso(a)).versao })).d.mensagem, /passou do valor aprovado/);
  ok(await s.nav.at.post(`/casos/${a}/encerrar`, { causa_raiz_id: x.causa, custo: '4900', versao: (await caso(a)).versao }));
  const b = await novo('20000'); c = await caso(b, 'g1'); assert.equal(c.aprovacao_nivel, 'diretora');
  assert.equal((await s.nav.g1.post(`/casos/${b}/decidir`, { decisao: 'aprovada', versao: c.versao })).status, 422);
  ok(await s.nav.dir.post(`/casos/${b}/decidir`, { decisao: 'recusada', comentario: 'Negociar troca antes.', versao: c.versao }));
  c = await caso(b); assert.equal(c.situacao, 'analise'); assert.equal(c.aprovacao_comentario, 'Negociar troca antes.');
});

test('espera pelo cliente pausa só o prazo da solução', async () => {
  const { id } = ok(await s.nav.at.post('/casos', qualidade())); await ate(id);
  const antes = await caso(id);
  ok(await s.nav.at.post(`/casos/${id}/etapa`, { para: 'aguardando_cliente', motivo: 'Falta a amostra do tecido.', versao: antes.versao }));
  await dono.query('alter table crm.caso disable trigger caso_guarda');
  // Simula cinco dias corridos de espera.
  await dono.query(`update crm.caso set pausado_em = now() - interval '5 days' where id = $1`, [id]);
  await dono.query('alter table crm.caso enable trigger caso_guarda');
  ok(await s.nav.at.post(`/casos/${id}/mensagens`, { tipo: 'cliente', texto: 'Enviei a amostra pelos Correios.' }));
  const c = await caso(id); assert.equal(c.situacao, 'analise'); assert.equal(c.pausado_em, null); assert.equal(c.prazo_resposta, antes.prazo_resposta);
  const { rows } = await dono.query(`select crm.minutos_uteis($1, $2) as andou, crm.minutos_uteis(now() - interval '5 days', now()) as espera`, [antes.prazo_solucao, c.prazo_solucao]);
  assert.ok(Math.abs(rows[0].andou - rows[0].espera) <= 1, JSON.stringify(rows[0]));
});

test('prazo perto de vencer e vencido avisam uma vez cada', async () => {
  const { id, protocolo } = ok(await s.nav.at.post('/casos', qualidade()));
  const rotina = async (campo, quando) => {
    await dono.query('alter table crm.caso disable trigger caso_guarda');
    await dono.query(`update crm.caso set ${campo} = ${quando} where id = $1`, [id]);
    await dono.query('alter table crm.caso enable trigger caso_guarda');
    for (let i = 0; i < 2; i++) { await dono.query('begin'); await dono.query('set local role crm_tarefas'); await dono.query('select crm.rotina_prazos()'); await dono.query('commit'); }
  };
  await rotina('prazo_resposta', 'crm.somar_uteis(now(), 60)');
  const conta = async (k, t) => (await avisos(k)).filter((a) => a.includes(protocolo) && a.includes(t)).length;
  assert.equal(await conta('at', 'perto de vencer'), 1); assert.equal(await conta('g1', 'perto'), 0);
  await rotina('prazo_resposta', `now() - interval '1 minute'`);
  assert.equal(await conta('at', 'Venceu'), 1); assert.equal(await conta('g1', 'Venceu'), 1); assert.equal(await conta('g2', 'Venceu'), 0);
  const v = ok(await s.nav.at.get('/casos?prazo=vencido'), 200); assert.ok(v.itens.some((k) => k.id === id));
});

test('mesmo protocolo externo não duplica e casos repetidos se unem', async () => {
  const p = qualidade({ canal: 'procon', protocolo_externo: 'PROCON-77' });
  const a = ok(await s.nav.at.post('/casos', p));
  const rep = await s.nav.at.post('/casos', p); assert.equal(rep.status, 409); assert.equal(rep.d.caso, a.id);
  const chave = crypto.randomUUID();
  const dois = await Promise.all([1, 2].map(() => s.nav.a.post('/casos', qualidade({ chave }))));
  const criados = dois.filter((r) => r.status === 201).map((r) => r.d.id); assert.equal(new Set(criados).size, 1);
  const b = criados[0]; await ate(b, 'triagem');
  assert.equal((await s.nav.at.post(`/casos/${b}/unir`, { destino: a.id, versao: 0 })).status, 409);
  ok(await s.nav.at.post(`/casos/${a.id}/unir`, { destino: b, versao: (await caso(a.id)).versao }), 422); // ainda não triado
  await ate(a.id, 'triagem');
  ok(await s.nav.at.post(`/casos/${a.id}/unir`, { destino: b, versao: (await caso(a.id)).versao }));
  const c = await caso(b); assert.equal(c.unidos[0].protocolo_externo, 'PROCON-77'); assert.ok(c.eventos.some((e) => e.veio_de));
  const outra = ok(await s.nav.at.post('/casos', { conta_id: x.outra, titulo: 'Falta de retorno', descricao: 'Ninguém respondeu.' })); await ate(outra.id, 'triagem');
  assert.match((await s.nav.at.post(`/casos/${outra.id}/unir`, { destino: b, versao: (await caso(outra.id)).versao })).d.mensagem, /mesmo cliente/);
});

test('terceira reclamação do mesmo lote cria um caso principal', async () => {
  const e = await entregue(s, 'a', x.conta, ['L-200']), f = await entregue(s, 'c', x.outra, ['L-200']);
  const abre = (conta, y) => s.nav.at.post('/casos', qualidade({ conta_id: conta, pedido_id: y.pedido, pedido_item_id: y.item })).then((r) => ok(r));
  await abre(x.conta, e); const seg = await abre(x.outra, f); assert.equal((await caso(seg.id)).principal_id, null);
  const [t] = await Promise.all([abre(x.conta, e), abre(x.outra, f)]);
  const pr = (await caso(t.id)).principal_id; assert.ok(pr);
  const c = await caso(pr); assert.equal(c.eh_principal, true); assert.equal(c.filhos.length, 4); assert.match(c.titulo, /L-200/);
  assert.equal((await dono.query(`select count(*)::int as n from crm.caso where eh_principal and lote_id = $1`, [e.lote('L-200')])).rows[0].n, 1);
  assert.ok((await avisos('q')).some((a) => a.includes('L-200')));
  assert.equal((await s.nav.a.get(`/casos/${pr}`)).status, 404);
});

test('item entregue em dois lotes exige escolher o lote; lote de outro item é recusado', async () => {
  const e = await entregue(s, 'a', x.conta, ['L-301', 'L-302']);
  const p = qualidade({ pedido_id: e.pedido, pedido_item_id: e.item });
  const { id } = ok(await s.nav.at.post('/casos', p)); await ate(id, 'triagem');
  assert.match((await s.nav.at.post(`/casos/${id}/analisar`, { versao: (await caso(id)).versao })).d.mensagem, /Escolha o lote/);
  assert.match((await s.nav.at.post('/casos', { ...p, lote_id: e.lote('L-100') })).d.mensagem, /não foi entregue/);
  assert.match((await s.nav.at.post('/casos', { ...p, conta_id: x.outra })).d.mensagem, /outro cliente/);
});

test('consumidor fica fora das contas e cada consulta é registrada', async () => {
  const { id } = ok(await s.nav.at.post('/casos', { canal: 'telefone', titulo: 'Biquíni desbotou', descricao: 'Desbotou na primeira lavagem.', consumidor: { nome: 'Maria Teste', email: 'maria@teste.com' } }));
  assert.equal((await caso(id)).cliente, 'Consumidor'); assert.ok(!JSON.stringify(await caso(id)).includes('Maria'));
  assert.equal((await s.nav.dir.get(`/casos/${id}/consumidor`)).status, 403);
  assert.equal(ok(await s.nav.at.get(`/casos/${id}/consumidor`), 200).nome, 'Maria Teste');
  const { rows } = await dono.query(`select acao, depois::text from crm.auditoria where tabela = 'consumidor' order by id`);
  assert.ok(rows.some((r) => r.acao === 'consultou')); assert.ok(!JSON.stringify(rows).includes('Maria'));
  assert.equal((await s.nav.at.post(`/casos/${id}/consumidor/anonimizar`)).status, 422);
  assert.equal((await s.nav.a.post('/casos', { titulo: 'abc', descricao: 'abc', consumidor: { nome: 'Xis' } })).status, 400);
});

test('transferir a conta leva os casos e desativar exige passar os casos adiante', async () => {
  const conta = await s.novaConta('a', {});
  const { id } = ok(await s.nav.a.post('/casos', { conta_id: conta, titulo: 'Cobrança em dobro', descricao: 'Boleto duplicado.' }));
  ok(await s.nav.g1.post('/transferencias', { de: s.p.a.id, para: s.p.b.id, contas: [conta], motivo: 'Férias' }));
  assert.equal((await caso(id, 'b')).representante_id, s.p.b.id);
  assert.equal((await s.nav.a.get(`/casos/${id}`)).status, 404);
  await ate(id, 'triagem');
  const r = await s.nav.adm.put(`/usuarios/${s.p.at.id}`, { nome: s.p.at.nome, perfil: 'atendimento', ativo: false });
  assert.equal(r.status, 422); assert.match(r.d.mensagem, /casos abertos/);
});

test('administrador configura categorias e prazos sem ver casos', async () => {
  ok(await s.nav.adm.put('/ajustes/categorias/financeiro', { nome: 'Financeiro', dias_resposta: 2, dias_solucao: 8 }), 200);
  assert.equal((await s.nav.adm.put('/ajustes/categorias/financeiro', { nome: 'Financeiro', dias_resposta: 9, dias_solucao: 8 })).status, 400);
  ok(await s.nav.adm.post('/ajustes/subcategorias', { categoria_id: 'financeiro', nome: 'Boleto vencido' }));
  ok(await s.nav.adm.post('/ajustes/feriados', { dia: dia(40), nome: 'Aniversário da cidade' })); ok(await s.nav.adm.del(`/ajustes/feriados/${dia(40)}`), 200);
  ok(await s.nav.adm.patch('/ajustes/casos', { expediente_inicio: '08:00', expediente_fim: '18:00', aviso_antes_horas: 4, casos_por_lote: 3, limite_solucao_atendimento: '1000', limite_solucao_gerente: '10000', lider_atendimento_id: '' }), 200);
  assert.equal((await s.nav.at.get('/ajustes/casos')).status, 403);
  const { id } = ok(await s.nav.at.post('/casos', { conta_id: x.conta, categoria_id: 'financeiro', titulo: 'Boleto errado', descricao: 'Valor errado.' }));
  const c = await caso(id), { rows } = await dono.query('select crm.minutos_uteis($1,$2) as r, crm.minutos_uteis($1,$3) as s', [c.criado_em, c.prazo_resposta, c.prazo_solucao]);
  assert.deepEqual([rows[0].r, rows[0].s], [1200, 4800]);
});
