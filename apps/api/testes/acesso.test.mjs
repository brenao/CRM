import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { cenario, conta, descer, dono, entrar, Navegador, pessoa, SENHA, subir, totp } from './apoio.mjs';

let k;
before(async () => { await subir(); k = await cenario(); });
after(descer);

test('sem login nada responde, e rotas livres do serviço de identidade ficam fechadas', async () => {
  const n = new Navegador();
  for (const r of ['/contas', '/pedidos', '/equipe', '/usuarios', '/auditoria', '/artigos', '/lotes', '/inicio', '/configuracao', '/importacoes']) assert.equal((await n.get(r)).status, 401, r);
  assert.equal((await n.post('/auth/sign-up/email', { email: 'x@x.com', password: SENHA, name: 'x' })).status, 404);
  assert.equal((await k.nav.a.post('/auth/update-user', { name: 'Outro' })).status, 404);
  assert.equal((await k.nav.dir.post('/auth/two-factor/disable', { password: SENHA })).status, 404);
});

test('gerente, diretora e administrador não usam o CRM sem segundo fator', async () => {
  const g = await pessoa('gerente'), nav = await entrar(g);
  const r = await nav.get('/contas');
  assert.equal(r.status, 403); assert.equal(r.d.codigo, 'SEGUNDO_FATOR');
  assert.equal((await nav.get('/eu')).d.precisaSegundoFator, true);
});

test('com segundo fator, a senha sozinha não abre sessão', async () => {
  const n = new Navegador();
  const r = await n.post('/auth/sign-in/email', { email: k.p.g1.email, password: SENHA });
  assert.equal(r.d.twoFactorRedirect, true);
  assert.equal((await n.get('/eu')).status, 401);
  assert.notEqual((await n.post('/auth/two-factor/verify-totp', { code: '000000' })).status, 200);
  assert.equal((await n.post('/auth/two-factor/verify-totp', { code: totp(k.p.g1.uri), trustDevice: true })).status, 200);
  assert.equal((await n.get('/eu')).d.perfil, 'gerente');
  // Não existe "confiar neste aparelho": sair e entrar pede o código de novo.
  await n.post('/auth/sign-out');
  assert.equal((await n.post('/auth/sign-in/email', { email: k.p.g1.email, password: SENHA })).d.twoFactorRedirect, true);
});

test('oito senhas erradas bloqueiam a conta, mesmo com a senha certa depois', async () => {
  const p = await pessoa('representante');
  const n = new Navegador();
  for (let i = 0; i < 8; i++) assert.equal((await n.post('/auth/sign-in/email', { email: p.email, password: 'errada-errada-1' })).status, 401);
  assert.equal((await n.post('/auth/sign-in/email', { email: p.email, password: SENHA })).status, 429);
});

test('alteração vinda de outro site é recusada', async () => {
  for (const origin of ['https://malicioso.com', 'null', '']) {
    const r = await k.nav.a.pede('POST', '/contas', conta(), { origin });
    assert.equal(r.status, 403, origin);
  }
});

test('convite: uso único, senha fraca recusada, e novo convite derruba as sessões', async () => {
  const novo = await k.nav.adm.post('/usuarios', { nome: 'Joana Prates', email: 'JOANA@teste.com', perfil: 'atendimento' });
  assert.equal(novo.status, 201);
  const link = (await k.nav.adm.post(`/usuarios/${novo.d.id}/convite`)).d.link, token = link.split('#')[1];
  const n = new Navegador();
  assert.equal((await n.post('/convites/consultar', { token })).d.email, 'joana@teste.com');
  assert.equal((await n.post('/convites/aceitar', { token, senha: 'joana-prates-2026' })).status, 400);
  const dois = await Promise.all([1, 2].map(() => n.post('/convites/aceitar', { token, senha: SENHA })));
  assert.deepEqual(dois.map((r) => r.status).sort(), [201, 404]);
  assert.equal((await n.post('/auth/sign-in/email', { email: 'joana@teste.com', password: SENHA })).status, 200);
  assert.equal((await n.get('/eu')).status, 200);
  const t2 = (await k.nav.adm.post(`/usuarios/${novo.d.id}/convite`)).d.link.split('#')[1];
  assert.equal((await new Navegador().post('/convites/aceitar', { token: t2, senha: SENHA + 'x' })).status, 201);
  assert.equal((await n.get('/eu')).status, 401);
  const guardado = await dono.query('select token_hash from crm.convite');
  assert.ok(!guardado.rows.some((r) => r.token_hash === token || r.token_hash === t2));
});

test('desativar alguém encerra o acesso na hora', async () => {
  const p = await pessoa('atendimento'), n = await entrar(p);
  assert.equal((await n.get('/contas')).status, 200);
  assert.equal((await k.nav.adm.put(`/usuarios/${p.id}`, { nome: p.nome, perfil: 'atendimento', ativo: false })).status, 200);
  assert.equal((await n.get('/contas')).status, 401);
});

test('cada perfil só alcança as próprias rotas de gestão', async () => {
  const proibido = { a: ['/usuarios', '/equipe', '/auditoria', '/aprovacoes', '/tabelas', '/importacoes'], g1: ['/usuarios', '/auditoria', '/tabelas', '/importacoes'], dir: ['/usuarios', '/auditoria'], at: ['/usuarios', '/equipe', '/propostas', '/aprovacoes'], q: ['/propostas', '/equipe'], mk: ['/pedidos', '/lotes', '/propostas', '/inicio'], adm: ['/propostas', '/aprovacoes'] };
  for (const [quem, rotas] of Object.entries(proibido)) for (const r of rotas) assert.equal((await k.nav[quem].get(r)).status, 403, `${quem} ${r}`);
  assert.equal((await k.nav.a.post('/usuarios', { nome: 'Xis', email: 'x@y.com', perfil: 'administrador' })).status, 403);
  assert.equal((await k.nav.a.patch('/configuracao', {})).status, 403);
});

test('o papel da API no banco não fura as regras: sem usuário na sessão, nada aparece', async () => {
  const { poolApp, como } = await import('../dist/banco/banco.js');
  await k.novaConta('a');
  const papel = (await poolApp.query('select rolsuper, rolbypassrls from pg_roles where rolname = current_user')).rows[0];
  assert.deepEqual(papel, { rolsuper: false, rolbypassrls: false });
  const abertas = await dono.query(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'crm' and c.relkind = 'r' and not c.relrowsecurity`);
  assert.deepEqual(abertas.rows, []);
  for (const t of ['conta', 'contato', 'pedido', 'usuario', 'auditoria', 'proposta', 'configuracao']) assert.equal((await poolApp.query(`select count(*)::int as n from crm.${t}`)).rows[0].n, 0, t);
  await assert.rejects(poolApp.query('select * from auth."session"'), /permission denied/);
  for (const sql of ['delete from crm.conta', 'delete from crm.auditoria', 'update crm.auditoria set acao = null', 'delete from crm.pedido', 'update crm.entrega set data = data', 'update crm.pedido_evento set motivo = null', 'alter table crm.conta disable row level security'])
    await assert.rejects(como({ id: k.p.dir.id, ip: '', requisicao: '' }, (tx) => tx.roda(sql)), /permission denied|must be owner/, sql);
});

test('a auditoria registra autor e mudança, sem copiar dado pessoal', async () => {
  const id = await k.novaConta('a');
  await k.nav.a.post(`/contas/${id}/contatos`, { nome: 'Fulana Sigilosa', papel: 'compras', email: 'sigilo@teste.com' });
  const r = (await k.nav.adm.get('/auditoria?tabela=contato')).d.itens;
  assert.equal(r[0].autor, k.p.a.nome);
  assert.ok(!JSON.stringify(r).match(/Sigilosa|sigilo@/));
  assert.ok((await dono.query(`select 1 from crm.auditoria where acao = 'entrou'`)).rowCount);
});

test('erros não revelam detalhes internos', async () => {
  const r = await k.nav.a.get('/contas/nao-e-uuid');
  assert.equal(r.status, 400);
  const s = await k.nav.a.get(`/contas?q=${encodeURIComponent("'; drop table crm.conta; --%_\\")}`);
  assert.equal(s.status, 200); assert.equal(s.d.total, 0);
  const j = await k.nav.a.pede('POST', '/contas', undefined, { 'content-type': 'application/json' });
  assert.equal(j.status, 400); assert.ok(!JSON.stringify(j.d).includes('at '));
});
