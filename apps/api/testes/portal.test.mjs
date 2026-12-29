import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { after, before, test } from 'node:test';
import { cenario, descer, dia, dono, entrar, Navegador, SENHA, subir } from './apoio.mjs';

let s, x, cli, cliOutro;
const ok = (r, st = 201) => { assert.equal(r.status, st, JSON.stringify(r.d)); return r.d; };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const arq = (b, nome = 'foto.png', tipo = 'image/png') => { const f = new FormData(); f.append('arquivo', new Blob([b], { type: tipo }), nome); return f; };
const tarefa = async (sql, p) => { await dono.query('begin'); try { await dono.query('set local role crm_tarefas'); const r = await dono.query(sql, p); await dono.query('commit'); return r.rows; } catch (e) { await dono.query('rollback'); throw e; } };
async function clienteNovo(quem, conta, email) {
  const { id } = ok(await s.nav[quem].post(`/contas/${conta}/contatos`, { nome: 'Joana Compras', papel: 'compras', email }));
  const { link } = ok(await s.nav[quem].post(`/contatos/${id}/portal`));
  const nav = new Navegador(), a = ok(await nav.post('/convites/aceitar', { token: link.split('#')[1], senha: SENHA })); assert.equal(a.portal, true);
  assert.equal((await nav.post('/portal/auth/sign-in/email', { email, password: SENHA })).status, 200);
  return { nav, contato: id, email };
}
before(async () => {
  await subir(); s = await cenario();
  x = { conta: await s.novaConta('a', {}), outra: await s.novaConta('c', { uf: 'SC' }) };
  x.pedido = await s.criar('a', x.conta); ok(await s.confirmar('a', x.pedido)); x.item = ok(await s.nav.a.get(`/pedidos/${x.pedido}`), 200).itens[0].id;
  ok(await s.nav.a.post(`/pedidos/${x.pedido}/entregas`, { data: dia(0), nota_fiscal: 'NF1', itens: [{ pedido_item_id: x.item, quantidade: '100', lotes: [{ codigo: 'L-1', quantidade: '100' }] }] }));
  await dono.query(`update crm.integracao set ligada = true where id = 'email_saida'`);
  cli = await clienteNovo('a', x.conta, 'joana@cliente.com'); cliOutro = await clienteNovo('c', x.outra, 'outro@cliente.com');
});
after(descer);
const abrir = (o = {}) => ({ conta_id: x.conta, pedido_id: x.pedido, pedido_item_id: x.item, categoria_id: 'qualidade', titulo: 'Tecido com furos', descricao: 'Encontramos furos no meio do rolo.', quantidade_afetada: '12', chave: crypto.randomUUID(), ...o });

test('cliente escolhe o pedido, recebe o protocolo na hora e o representante é avisado', async () => {
  const p = ok(await cli.nav.get('/portal/pedidos'), 200); assert.equal(p.length, 1); assert.equal(p[0].itens[0].lotes[0].codigo, 'L-1');
  const d = abrir(), r = ok(await cli.nav.post('/portal/casos', d)); assert.match(r.protocolo, /^RC-/);
  assert.equal(ok(await cli.nav.post('/portal/casos', d)).id, r.id); // clique repetido
  ok(await cli.nav.pede('POST', `/portal/casos/${r.id}/anexos`, arq(PNG)));
  const c = ok(await s.nav.a.get(`/casos/${r.id}`), 200); assert.equal(c.canal, 'portal'); assert.equal(c.lote, 'L-1');
  assert.ok(ok(await s.nav.a.get('/avisos'), 200).itens.some((a) => a.titulo.includes('Tecido com furos')));
  assert.ok(ok(await s.nav.at.get('/casos?quem=sem'), 200).itens.some((k) => k.id === r.id));
  const an = ok(await s.nav.at.get(`/casos/${r.id}/anexos`), 200)[0], b = await s.nav.at.get(`/anexos/${an.id}`);
  assert.equal(b.status, 200); assert.equal(b.h.get('content-type'), 'image/png'); assert.match(b.h.get('content-security-policy'), /sandbox/);
  x.caso = r.id; x.anexo = an.id;
});

test('um cliente não alcança nada de outro nem do CRM interno', async () => {
  const n = cliOutro.nav;
  assert.deepEqual(ok(await n.get('/portal/casos'), 200), []); assert.deepEqual(ok(await n.get('/portal/pedidos'), 200), []);
  assert.equal((await n.get(`/portal/casos/${x.caso}`)).status, 404); assert.equal((await n.get(`/portal/anexos/${x.anexo}`)).status, 404);
  assert.equal((await n.post(`/portal/casos/${x.caso}/mensagens`, { texto: 'oi' })).status, 403);
  assert.equal((await n.pede('POST', `/portal/casos/${x.caso}/anexos`, arq(PNG))).status, 403);
  assert.equal((await n.post('/portal/casos', abrir())).status, 403);
  assert.equal((await n.post('/portal/casos', abrir({ conta_id: x.outra }))).status, 422); // pedido de outra empresa
  for (const r of ['/eu', '/casos', '/contas', '/configuracao', '/avisos', `/anexos/${x.anexo}`]) assert.equal((await cli.nav.get(r)).status, 401, r);
  // Cookie do portal renomeado não abre o CRM, e o da equipe não abre o portal.
  const troca = new Navegador(); for (const [k, v] of cli.nav.cookies) troca.cookies.set(k.replace('portal', 'crm'), v);
  assert.equal((await troca.get('/eu')).status, 401);
  const volta = new Navegador(); for (const [k, v] of s.nav.a.cookies) volta.cookies.set(k.replace('crm', 'portal'), v);
  assert.equal((await volta.get('/portal/eu')).status, 401);
  // Senha certa na porta errada é recusada como senha errada.
  await assert.rejects(entrar({ email: cli.email }), /login 401/);
  const eq = new Navegador(); assert.equal((await eq.post('/portal/auth/sign-in/email', { email: s.p.a.email, password: SENHA })).status, 401); assert.equal((await eq.get('/portal/eu')).status, 401);
  const { comoCliente } = await import('../dist/banco/banco.js');
  const eu = { id: (await dono.query('select id from crm.usuario where email = $1', [cli.email])).rows[0].id, ip: '', requisicao: '' };
  for (const sql of ['select * from crm.conta', 'select * from crm.caso', 'select crm.nome_usuario(crm.cliente_id())', 'select * from crm.portal_convidar(crm.cliente_id(), $$x$$)', 'select crm.rotina_prazos()'])
    await assert.rejects(comoCliente(eu, (tx) => tx.todos(sql)), /permission denied/, sql);
});

test('cliente só vê mensagens públicas; laudo, custo e comentários ficam dentro', async () => {
  const at = s.nav.at, ver = async () => ok(await at.get(`/casos/${x.caso}`), 200), op = ok(await at.get('/casos/opcoes'), 200);
  ok(await at.post(`/casos/${x.caso}/assumir`)); let c = await ver();
  ok(await at.patch(`/casos/${x.caso}/triagem`, { ...c, subcategoria_id: op.subcategorias.find((k) => k.nome === 'Furo').id, gravidade: 'media', responsavel_id: s.p.at.id, versao: c.versao }), 200);
  ok(await at.post(`/casos/${x.caso}/analisar`, { versao: (await ver()).versao }));
  ok(await at.post(`/casos/${x.caso}/mensagens`, { texto: 'SEGREDO interno' })); ok(await at.post(`/casos/${x.caso}/mensagens`, { tipo: 'resposta', texto: 'Estamos analisando a amostra.' }));
  ok(await s.nav.q.post(`/casos/${x.caso}/laudo`, { laudo: 'SEGREDO do laudo: agulha quebrada.', causa_raiz_id: op.causas[0].id, versao: (await ver()).versao }));
  ok(await s.nav.q.pede('POST', `/casos/${x.caso}/anexos`, arq(Buffer.from('%PDF-1.4 laudo'), 'laudo.pdf', 'application/pdf')));
  let p = ok(await cli.nav.get(`/portal/casos/${x.caso}`), 200), t = JSON.stringify(p);
  assert.ok(t.includes('Estamos analisando')); assert.ok(!/SEGREDO|laudo|custo|Pessoa /i.test(t), t); assert.equal(p.anexos.length, 1);
  const interno = ok(await at.get(`/casos/${x.caso}/anexos`), 200).find((a) => !a.publico); assert.equal((await cli.nav.get(`/portal/anexos/${interno.id}`)).status, 404);
  ok(await cli.nav.post(`/portal/casos/${x.caso}/mensagens`, { texto: 'Podem buscar a amostra na quinta.' }));
  assert.equal((await cli.nav.post(`/portal/casos/${x.caso}/aceite`, { aceitou: true })).status, 422);
  ok(await at.post(`/casos/${x.caso}/solucao`, { solucao: 'reposicao', resposta: 'Vamos repor os 12 metros.', custo_estimado: '400', versao: (await ver()).versao }));
  ok(await at.post(`/casos/${x.caso}/encerrar`, { causa_raiz_id: op.causas[0].id, custo: '400', versao: (await ver()).versao }));
  assert.equal(ok(await cli.nav.get('/portal/casos'), 200)[0].espera_voce, true);
  assert.equal((await cli.nav.post(`/portal/casos/${x.caso}/aceite`, { aceitou: false })).status, 400);
  ok(await cli.nav.post(`/portal/casos/${x.caso}/aceite`, { aceitou: false, comentario: 'A reposição não chegou.' }));
  c = await ver(); assert.equal(c.situacao, 'analise'); assert.equal(c.reaberturas, 1);
});

test('anexo: o conteúdo manda, não o nome; tamanho e tipo são limitados', async () => {
  const rota = `/portal/casos/${x.caso}/anexos`;
  assert.equal((await cli.nav.pede('POST', rota, arq(Buffer.from('<html><script>alert(1)</script>'), 'foto.png'))).status, 400);
  assert.equal((await cli.nav.pede('POST', rota, arq(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'a.svg', 'image/svg+xml'))).status, 400);
  assert.equal((await cli.nav.pede('POST', rota, arq(Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024)])))).status, 413);
  ok(await cli.nav.pede('POST', rota, arq(Buffer.concat([PNG, Buffer.from('2')]), '../../etc/"x\r\nSet-Cookie: a=b.png')));
  const a = ok(await s.nav.at.get(`/casos/${x.caso}/anexos`), 200).at(-1), b = await s.nav.at.get(`/anexos/${a.id}`);
  assert.equal(b.status, 200); assert.equal(b.h.get('set-cookie'), null); assert.ok(!a.nome.includes('/'));
  assert.equal((await s.nav.b.get(`/anexos/${a.id}`)).status, 404); assert.equal((await s.nav.mk.get(`/anexos/${a.id}`)).status, 403);
});

test('liberar o portal não permite tomar o acesso de cliente de outra carteira', async () => {
  // Mesmo e-mail cadastrado na carteira de outro representante.
  const { id } = ok(await s.nav.c.post(`/contas/${x.outra}/contatos`, { nome: 'Joana', papel: 'compras', email: cli.email }));
  const r = ok(await s.nav.c.post(`/contatos/${id}/portal`)); assert.equal(r.link, null);
  assert.equal(ok(await cli.nav.get('/portal/eu'), 200).contas.length, 2);
  assert.equal((await s.nav.b.post(`/contatos/${id}/portal`)).status, 403);
  const eq = ok(await s.nav.c.post(`/contas/${x.outra}/contatos`, { nome: 'Falso', papel: 'compras', email: s.p.dir.email }));
  assert.equal((await s.nav.c.post(`/contatos/${eq.id}/portal`)).status, 422);
  ok(await s.nav.c.del(`/contatos/${id}`), 200); assert.equal(ok(await cli.nav.get('/portal/eu'), 200).contas.length, 1);
  // Remover o contato apaga também o login.
  ok(await s.nav.c.del(`/contatos/${cliOutro.contato}`), 200); assert.equal((await cliOutro.nav.get('/portal/eu')).status, 401);
  assert.equal((await dono.query('select 1 from auth."user" where email = $1', ['outro@cliente.com'])).rowCount, 0);
  assert.equal((await dono.query('select 1 from crm.usuario where email = $1', ['outro@cliente.com'])).rowCount, 0);
});

test('e-mail de resposta volta ao caso certo; sem código abre um novo; repetido é ignorado', async () => {
  const cod = (await dono.query('select codigo_email from crm.caso where id = $1', [x.caso])).rows[0].codigo_email;
  const receber = async (...p) => (await tarefa('select * from crm.email_receber($1,$2,$3,$4,$5,$6)', p))[0];
  assert.deepEqual(await receber('<1@x>', cod.toUpperCase(), 'joana@cliente.com', 'Joana', 'Re: x', 'Chegou agora, obrigada.'), { caso_id: x.caso, situacao: 'resposta' });
  assert.equal((await receber('<1@x>', cod, 'joana@cliente.com', 'Joana', 'Re: x', 'de novo')).situacao, 'repetido');
  await receber('<2@x>', cod, 'estranho@x.com', 'X', 'Re', 'Cancele tudo.');
  const ev = ok(await s.nav.at.get(`/casos/${x.caso}`), 200).eventos.filter((e) => e.tipo === 'cliente').map((e) => e.texto);
  assert.equal(ev.filter((t) => t.startsWith('Chegou agora')).length, 1); assert.ok(ev.some((t) => t.startsWith('[Enviado por outro endereço')));
  const n = await receber('<3@x>', null, 'JOANA@cliente.com', 'Joana', 'Boleto errado', 'O valor veio dobrado.'); assert.equal(n.situacao, 'novo');
  assert.equal(ok(await s.nav.a.get(`/casos/${n.caso_id}`), 200).conta_id, x.conta);
  const d = await receber('<4@x>', '0'.repeat(32), 'novo@desconhecido.com', 'Fulano', '', 'Oi'); assert.equal(d.situacao, 'novo');
  assert.equal(ok(await s.nav.at.get(`/casos/${d.caso_id}/remetente`), 200).de, 'novo@desconhecido.com'); assert.equal((await s.nav.dir.get(`/casos/${d.caso_id}/remetente`)).status, 403);
  for (let i = 0; i < 6; i++) x.ult = await receber(`<s${i}@x>`, null, 'spam@x.com', 'S', 'Spam', 'spam');
  assert.equal(x.ult.situacao, 'excesso');
  const { semCitacao } = await import('../dist/tarefas/email.js');
  assert.equal(semCitacao('Tudo certo.\r\n\r\nEm seg., 4 de jan. de 2027 às 10:00, Rosset <a@b.com>\r\nescreveu:\r\n> Olá\r\n> tudo'), 'Tudo certo.');
  assert.equal(semCitacao('> só citação\nresposta embaixo'), 'resposta embaixo');
});

test('fila envia o protocolo com endereço de resposta do caso e tenta de novo após falha', async () => {
  const cartas = []; let falhar = 1;
  const smtp = createServer((c) => {
    let corpo = null; c.write('220 teste\r\n');
    c.on('error', () => {}); c.on('data', (b) => { for (const l of b.toString().split('\r\n').slice(0, -1)) {
      if (corpo !== null) { if (l === '.') { cartas.push(corpo); corpo = null; c.write('250 ok\r\n'); } else corpo += l + '\n'; continue; }
      const v = l.slice(0, 4).toUpperCase();
      if (v === 'EHLO') c.write('250 teste\r\n'); else if (v === 'MAIL' && falhar-- > 0) c.write('451 tente depois\r\n'); else if (v === 'DATA') { corpo = ''; c.write('354 ok\r\n'); } else if (v === 'QUIT') c.end('221 tchau\r\n'); else c.write('250 ok\r\n');
    } });
  });
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  const { EmailSaida } = await import('../dist/tarefas/email.js'), { rodarFila } = await import('../dist/tarefas/fila.js');
  const email = new EmailSaida(`smtp://127.0.0.1:${smtp.address().port}`, 'Rosset <reclamacoes@rosset.teste>', 'reclamacoes@rosset.teste');
  await dono.query(`update crm.fila set situacao = 'feita', feita_em = now()`);
  const r = ok(await cli.nav.post('/portal/casos', abrir({ titulo: 'Etiqueta trocada' })));
  await dono.query(`delete from crm.fila where chave like 'aviso:%'`);
  await rodarFila({ email }); assert.equal(cartas.length, 0);
  let f = (await dono.query(`select * from crm.fila where chave = 'protocolo:' || $1`, [r.id])).rows[0]; assert.equal(f.situacao, 'pendente'); assert.ok(f.erro); assert.ok(f.proxima_em > new Date());
  await dono.query('update crm.fila set proxima_em = now() where id = $1', [f.id]); await rodarFila({ email }); await rodarFila({ email });
  assert.equal(cartas.length, 1); smtp.close();
  const cod = (await dono.query('select codigo_email from crm.caso where id = $1', [r.id])).rows[0].codigo_email;
  assert.match(cartas[0], new RegExp(`^Reply-To: reclamacoes\\+${cod}@rosset.teste`, 'm')); assert.match(cartas[0], /^To: joana@cliente\.com/m); assert.ok(cartas[0].replace(/=\n/g, '').includes(r.protocolo));
});
