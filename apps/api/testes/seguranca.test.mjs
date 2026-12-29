// Varre todas as rotas do servidor. Rota nova entra sozinha: se alguém esquecer a permissão, este teste falha.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { base, cenario, descer, dia, dono, Navegador, SENHA, subir } from './apoio.mjs';

const VERBO = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'], PERFIL = { a: 'representante', g1: 'gerente', dir: 'diretora', adm: 'administrador', at: 'atendimento', q: 'qualidade', mk: 'marketing' };
const NADA = '00000000-0000-4000-8000-000000000000', PUBLICAS = ['GET /saude', 'POST /convites/aceitar', 'POST /convites/consultar', 'POST /entrada/leads'];
let s, rotas, alheio;
const ok = (r, st = 201) => { assert.equal(r.status, st, JSON.stringify(r.d)); return r.d; };

before(async () => {
  await subir(); s = await cenario();
  const { AppModule } = await import('../dist/app.js');
  rotas = Reflect.getMetadata('controllers', AppModule).flatMap((C) => Object.getOwnPropertyNames(C.prototype).filter((k) => k !== 'constructor').flatMap((k) => {
    const f = Object.getOwnPropertyDescriptor(C.prototype, k).value, p = typeof f === 'function' && Reflect.getMetadata('path', f); if (typeof p !== 'string') return [];
    const junta = [Reflect.getMetadata('path', C), p].map((x) => x.replace(/^\/|\/$/g, '')).filter(Boolean).join('/'), le = (m) => Reflect.getMetadata(m, f) ?? Reflect.getMetadata(m, C);
    return [{ nome: `${VERBO[Reflect.getMetadata('method', f)]} /${junta}`, verbo: VERBO[Reflect.getMetadata('method', f)], rota: `/${junta}`, publica: !!le('publica'), portal: !!le('portal'), perfis: le('perfis') }];
  }));
  // Um de cada, na carteira do representante "c", que é de outra região.
  const conta = await s.novaConta('c', { uf: 'SC', nome_fantasia: 'Alvo Sigiloso' }), contato = ok(await s.nav.c.post(`/contas/${conta}/contatos`, { nome: 'Pessoa Alvo Sigiloso', papel: 'compras', email: 'alvo@sigiloso.com', principal: true })).id;
  const pedido = await s.criar('c', conta); ok(await s.confirmar('c', pedido)); ok(await s.nav.c.post(`/pedidos/${pedido}/preparar`));
  const item = ok(await s.nav.c.get(`/pedidos/${pedido}`), 200).itens[0].id; ok(await s.nav.c.post(`/pedidos/${pedido}/entregas`, { data: dia(0), nota_fiscal: '1', itens: [{ pedido_item_id: item, quantidade: '100', lotes: [{ codigo: 'L-SIG', quantidade: '100' }] }] }));
  const p2 = await s.criar('c', conta, { desconto_pct: '20', motivo_desconto: 'teste' }); await s.confirmar('c', p2);
  const proposta = ok(await s.nav.c.post('/propostas', { conta_id: conta, condicao_id: s.cond, validade: dia(5), itens: s.pedido(conta).itens })).id;
  const caso = ok(await s.nav.c.post('/casos', { conta_id: conta, pedido_id: pedido, pedido_item_id: item, categoria_id: 'qualidade', gravidade: 'critica', titulo: 'Sigiloso', descricao: 'Alvo Sigiloso' })).id;
  const f = new FormData(); f.append('arquivo', new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')], { type: 'image/png' }), 'x.png');
  const anexo = ok(await s.nav.c.pede('POST', `/casos/${caso}/anexos`, f)).id;
  const tarefa = ok(await s.nav.c.post('/tarefas', { conta_id: conta, titulo: 'Sigiloso', vence_em: dia(2) })).id;
  const queda = (await dono.query(`insert into crm.queda (conta_id, representante_id, regiao_id, regra, inicio, valor_base, valor_no_inicio, valor_perdido) select id, representante_id, regiao_id, 'queda', current_date, 10, 5, 5 from crm.conta where id = $1 returning id`, [conta])).rows[0].id;
  const lead = ok(await s.nav.c.post('/leads', { empresa: 'Alvo Sigiloso', contato: 'Alvo', telefone: '1', uf: 'SC', origem: 'feira' })).id, oportunidade = ok(await s.nav.c.post('/oportunidades', { conta_id: conta, titulo: 'Sigiloso', valor: '1', previsao: dia(3) })).id;
  const lote = (await dono.query('select id from crm.lote')).rows[0].id, aprovacao = (await dono.query('select id from crm.aprovacao')).rows[0].id;
  alheio = { contas: conta, contatos: contato, pedidos: pedido, propostas: proposta, casos: caso, anexos: anexo, tarefas: tarefa, quedas: queda, leads: lead, oportunidades: oportunidade, lotes: lote, aprovacoes: aprovacao, 'casos/pedidos': conta };
});
after(descer);
const comId = (r, id = NADA) => r.replace(/:\w+/g, id);

test('toda rota declara quem pode usar, e só quatro são públicas', () => {
  assert.ok(rotas.length > 120, `${rotas.length} rotas`);
  assert.deepEqual(rotas.filter((r) => r.publica).map((r) => r.nome).sort(), PUBLICAS);
  assert.deepEqual(rotas.filter((r) => !r.publica && !r.portal && !r.perfis).map((r) => r.nome), []);
  assert.ok(rotas.filter((r) => r.rota.startsWith('/portal/')).every((r) => r.portal)); assert.ok(rotas.filter((r) => r.portal).every((r) => r.rota.startsWith('/portal/')));
});

test('sem login, ou com o login do lado errado, nenhuma rota responde', async () => {
  const fora = new Navegador();
  for (const r of rotas.filter((x) => !x.publica)) assert.equal((await fora.pede(r.verbo, comId(r.rota), r.verbo === 'GET' ? undefined : {})).status, 401, r.nome);
  for (const r of rotas.filter((x) => x.portal)) assert.equal((await s.nav.dir.pede(r.verbo, comId(r.rota), r.verbo === 'GET' ? undefined : {})).status, 401, r.nome);
  const { link } = ok(await s.nav.c.post(`/contatos/${alheio.contatos}/portal`)), cli = new Navegador(); ok(await cli.post('/convites/aceitar', { token: link.split('#')[1], senha: SENHA })); ok(await cli.post('/portal/auth/sign-in/email', { email: 'alvo@sigiloso.com', password: SENHA }), 200);
  ok(await cli.get('/portal/eu'), 200);
  for (const r of rotas.filter((x) => !x.publica && !x.portal)) assert.equal((await cli.pede(r.verbo, comId(r.rota), r.verbo === 'GET' ? undefined : {})).status, 401, r.nome);
});

test('cada perfil recebe 403 em toda rota que não é dele', async () => {
  let n = 0;
  for (const [k, perfil] of Object.entries(PERFIL)) for (const r of rotas.filter((x) => Array.isArray(x.perfis) && !x.perfis.includes(perfil))) { assert.equal((await s.nav[k].pede(r.verbo, comId(r.rota), r.verbo === 'GET' ? undefined : {})).status, 403, `${perfil} ${r.nome}`); n++; }
  assert.ok(n > 300, `${n} combinações`);
});

test('trocar o código no endereço não abre nem altera nada de outra carteira ou região', async () => {
  const usadas = new Set();
  for (const k of ['a', 'g1']) for (const r of rotas.filter((x) => /:id/.test(x.rota) && !x.portal && (x.perfis === 'todos' || x.perfis?.includes(PERFIL[k])))) {
    const id = alheio[r.rota.slice(1).split('/:id')[0]]; if (!id) continue;
    usadas.add(r.nome);
    const v = await s.nav[k].pede(r.verbo, r.rota.replace(':id', id), r.verbo === 'GET' ? undefined : { motivo: 'invasão', versao: 1, texto: 'invasão', resultado: 'invasão', mensagem: 'invasão', decisao: 'aprovada', para: 'em_contato', aceitou: true });
    if (r.verbo === 'GET' && v.status === 200) assert.ok(!/sigiloso/i.test(JSON.stringify(v.d)) && (Array.isArray(v.d) ? v.d.length === 0 : false), `${PERFIL[k]} leu ${r.nome}: ${JSON.stringify(v.d).slice(0, 200)}`);
    else assert.ok([400, 403, 404, 409, 422].includes(v.status), `${PERFIL[k]} ${r.nome} devolveu ${v.status}`);
  }
  assert.ok(usadas.size > 45, `${usadas.size} rotas`);
  // Listas e buscas também não deixam passar.
  for (const k of ['a', 'g1']) for (const r of rotas.filter((x) => x.verbo === 'GET' && !x.rota.includes(':') && !x.portal && !x.publica && (x.perfis === 'todos' || x.perfis?.includes(PERFIL[k])))) {
    const v = await s.nav[k].get(`${r.rota}${/busca|identificar/.test(r.rota) ? '?q=sigiloso' : ''}`); assert.ok(v.status < 500, r.nome); assert.ok(!/sigiloso/i.test(JSON.stringify(v.d)), `${PERFIL[k]} achou em ${r.nome}`);
  }
});

test('pedido malformado nunca vira erro interno', async () => {
  for (const r of rotas.filter((x) => !x.publica && !x.portal && (x.perfis === 'todos' || x.perfis.includes('diretora')))) for (const [id, corpo] of [["1' or '1'='1", { x: 1 }], [NADA, []], [NADA, { versao: 'x', itens: 'x', texto: { a: 1 } }]]) {
    if (/sign-out|recalcular|distribuir$|lidos/.test(r.rota)) continue;
    const v = await s.nav.dir.pede(r.verbo, comId(r.rota, encodeURIComponent(id)), r.verbo === 'GET' ? undefined : corpo); assert.ok(v.status < 500, `${r.nome} ${v.status}`);
  }
  assert.equal((await fetch(`${base}/contas`, { method: 'POST', headers: { origin: 'http://outro.site', 'content-type': 'application/json' }, body: '{}' })).status, 403);
});
