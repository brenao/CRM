// Conversa com um servidor de e-mail de verdade. Roda só com TESTE_CORREIO=1 e o GreenMail ligado:
// docker run -d --rm -p 127.0.0.1:3025:3025 -p 127.0.0.1:3143:3143 -e GREENMAIL_OPTS='-Dgreenmail.setup.test.smtp -Dgreenmail.setup.test.imap -Dgreenmail.hostname=0.0.0.0 -Dgreenmail.users=reclamacoes:senha@rosset.teste -Dgreenmail.users.login=email' greenmail/standalone:2.1.9
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createTransport } from 'nodemailer';
import { dono, descer, subir } from './apoio.mjs';

const pular = !process.env.TESTE_CORREIO && 'defina TESTE_CORREIO=1';
before(async () => { if (!pular) await subir(); }); after(async () => { if (!pular) await descer(); });
test('lê a caixa, abre caso, junta a resposta pelo código e ignora resposta automática', { skip: pular }, async () => {
  const { lerCaixa } = await import('../dist/tarefas/email.js'), t = createTransport('smtp://127.0.0.1:3025');
  const url = 'imap://reclamacoes%40rosset.teste:senha@127.0.0.1:3143/INBOX', eu = 'reclamacoes@rosset.teste', manda = (x) => t.sendMail({ from: 'Ana Souza <ana@cliente.teste>', to: eu, ...x });
  const foto = Buffer.concat([Buffer.from('ffd8ffe000104a464946', 'hex'), Buffer.alloc(9000, 7)]);
  await lerCaixa(url, eu); const antes = (await dono.query('select count(*)::int as n from crm.caso')).rows[0].n;
  await manda({ subject: 'Reclamação: tecido manchado', text: 'Olá, o tecido chegou manchado. Há solução?', attachments: [{ filename: 'manchas ção.jpg', content: foto }, { filename: 'virus.exe', content: Buffer.from('MZ....') }] });
  await manda({ subject: 'Só HTML', html: '<style>p{}</style><p>Texto em <b>HTML</b> &amp; acento: ação</p>' });
  await manda({ subject: 'Fora do escritório', text: 'Estou de férias', headers: { 'Auto-Submitted': 'auto-replied' } });
  assert.equal(await lerCaixa(url, eu), 2); assert.equal(await lerCaixa(url, eu), 0);
  const { rows } = await dono.query('select * from crm.caso order by criado_em'); assert.equal(rows.length, antes + 2);
  const c = rows.find((r) => r.titulo === 'Reclamação: tecido manchado'); assert.match(c.descricao, /chegou manchado\. Há solução\?/);
  assert.match(rows.find((r) => r.titulo === 'Só HTML').descricao, /^Texto em HTML & acento: ação$/);
  const a = (await dono.query('select nome, tipo, tamanho from crm.anexo where caso_id = $1', [c.id])).rows; assert.deepEqual(a, [{ nome: 'manchas ção.jpg', tipo: 'image/jpeg', tamanho: foto.length }]);
  // GreenMail não entrega "+código" na mesma caixa: o endereço original vai no cabeçalho To, como nos provedores que entregam.
  await t.sendMail({ envelope: { from: 'ana@cliente.teste', to: eu }, from: 'ana@cliente.teste', to: `reclamacoes+${c.codigo_email}@rosset.teste`, subject: 'Re: Recebemos', text: 'Seguem as medidas: 12 metros.\n\nEm 04/01/2027 10:00, Rosset escreveu:\n> Recebemos' });
  assert.equal(await lerCaixa(url, eu), 1);
  const e = (await dono.query(`select texto from crm.caso_evento where caso_id = $1 and tipo = 'cliente'`, [c.id])).rows; assert.deepEqual(e, [{ texto: 'Seguem as medidas: 12 metros.' }]);
});
