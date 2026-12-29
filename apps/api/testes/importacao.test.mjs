import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { after, before, test } from 'node:test';
import { cenario, cnpj, descer, dono, subir } from './apoio.mjs';

let k;
before(async () => { await subir(); k = await cenario(); });
after(descer);
const enviar = (tipo, conteudo, nome = 'planilha.csv', quem = 'adm') => { const f = new FormData(); f.append('tipo', tipo); f.append('arquivo', new Blob([conteudo]), nome); return k.nav[quem].post('/importacoes', f); };

test('planilha de clientes: aponta CNPJ repetido, corrige na tela e grava tudo', async () => {
  const [a, b, c, ja] = [cnpj(), cnpj(), cnpj(), cnpj()];
  await k.novaConta('a', { cnpj: ja });
  const csv = `CNPJ;RAZAO;Fantasia;Tipo;Segmento;UF;Cidade;REPRES;Matriz;Contato;Email\n` + [
    `${a};Um Ltda;Um;Confecção;Praia, Íntima;SP;Santos;${k.p.a.nome};;Ana;ana@x.com`,
    `${b};Dois Ltda;;loja;Fitness;sc;Blumenau;${k.p.c.email};${a};;`,
    `${a};Um de novo;;Marca;Praia;SP;Santos;${k.p.a.email};;;`,
    `${ja};Já existe;;Marca;Praia;SP;Santos;${k.p.a.email};;;`,
    `${c};Errada;;Marca;Neve;XX;Santos;Zé Ninguém;;;`].join('\n');
  const r = await enviar('contas', Buffer.from(csv, 'latin1'));
  assert.equal(r.status, 201, JSON.stringify(r.d));
  const id = r.d.id, v = (await k.nav.adm.get(`/importacoes/${id}`)).d;
  assert.deepEqual([v.totais.linhas, v.totais.erros], [5, 3]);
  const erro = (n) => v.linhas.find((l) => l.linha === n).erros.join(' ');
  assert.match(erro(4), /linha 2/); assert.match(erro(5), /já está no CRM/); assert.match(erro(6), /Neve.*XX.*Zé Ninguém/);
  assert.equal((await k.nav.adm.post(`/importacoes/${id}/gravar`)).d.pendentes, 3);
  assert.equal((await dono.query('select count(*)::int as n from crm.conta where cnpj = $1', [a])).rows[0].n, 0, 'nada entra com erro pendente');
  for (const n of [4, 5]) await k.nav.adm.patch(`/importacoes/${id}/linhas/${n}`, { ignorada: true });
  await k.nav.adm.patch(`/importacoes/${id}/linhas/6`, { dados: { segmentos: 'Outro', uf: 'PR', representante: k.p.c.nome, invalido: 'x' } });
  assert.equal((await k.nav.adm.post(`/importacoes/${id}/gravar`)).d.gravados, 3);
  assert.equal((await k.nav.adm.post(`/importacoes/${id}/gravar`)).status, 409);
  const l = (await k.nav.c.get('/contas')).d.itens; assert.equal(l.length, 2);
  assert.equal((await k.nav.c.get(`/contas/${l.find((x) => x.cnpj === b).id}`)).d.conta.matriz_id !== null, true);
  assert.equal((await dono.query('select count(*)::int as n from crm.importacao_linha')).rows[0].n, 0, 'dados pessoais da planilha não ficam guardados');
});

test('planilha de pedidos em .xlsx: entrega parcial, lotes e correção em bloco', async () => {
  const n1 = cnpj(); await k.novaConta('a', { cnpj: n1, nome_fantasia: 'Maré Alta' });
  const { default: escrever } = await import('write-excel-file/node');
  const H = ['Pedido', 'CLIENTE', 'DT PED', 'Artigo', 'Cor', 'Metros', 'Preço', 'Desconto', 'Prazo', 'Data da entrega', 'NF', 'Lote', 'Situação'];
  const D = (s) => ({ value: new Date(s + 'T00:00:00Z'), type: Date, format: 'dd/mm/yyyy' });
  const L = [
    ['501', 'mare alta', D('2026-10-05'), 'PF190', 'coral', 350.5, 39.9, 5, D('2026-11-05'), D('2026-11-03'), '45120', 'l-900', 'Entregue'],
    ['501', 'mare alta', D('2026-10-05'), 'PF190', 'Azulão', 100, 39.9, 5, D('2026-11-05'), null, null, null, null],
    ['502', 'Maré Alta', D('2026-10-06'), 'Praia Fit 190', 'Azulão', 1, 40, null, null, null, null, null, 'Cancelado'],
    ['503', 'Outra', D('2026-10-06'), 'PF190', 'Coral', 1, 40, null, null, null, null, null, null],
    ['503', 'Outra', D('2026-10-06'), 'PF190', 'Areia', 1, 40, null, null, null, null, null, null]];
  const xlsx = await escrever([H.map((value) => ({ value })), ...L.map((l) => l.map((c) => c === null ? null : typeof c === 'object' ? c : { value: c }))]).toBuffer();
  const r = await enviar('pedidos', xlsx, 'pedidos.xlsx', 'dir'); assert.equal(r.status, 201, JSON.stringify(r.d));
  const id = r.d.id; let v = (await k.nav.dir.get(`/importacoes/${id}`)).d;
  assert.equal(v.totais.erros, 4);
  await k.nav.dir.patch(`/importacoes/${id}/linhas/3`, { dados: { cor: 'Areia' }, repetir: true });
  await k.nav.dir.patch(`/importacoes/${id}/linhas/5`, { ignorada: true });
  v = (await k.nav.dir.get(`/importacoes/${id}`)).d;
  assert.deepEqual([v.totais.erros, v.totais.ignoradas, v.totais.pedidos], [0, 2, 2], JSON.stringify(v.linhas));
  assert.equal((await k.nav.dir.post(`/importacoes/${id}/gravar`)).d.gravados, 2);
  const p = (await k.nav.a.get('/pedidos?q=501')).d.itens[0], d = (await k.nav.a.get(`/pedidos/${p.id}`)).d;
  assert.equal(d.situacao, 'entregue_parcial'); assert.equal(d.data, '2026-10-05'); assert.equal(d.subtotal, '17974.95'); assert.equal(d.atrasado, true);
  assert.equal(d.entregas[0].itens[0].lotes[0].codigo, 'L-900'); assert.equal(d.entregas[0].atrasada, false);
  assert.equal((await enviar('pedidos', xlsx, 'de novo.xlsx')).status, 201);
  const de_novo = (await k.nav.adm.get(`/importacoes/${(await k.nav.adm.get('/importacoes')).d[0].id}`)).d;
  assert.match(de_novo.linhas[0].erros.join(' '), /já está no CRM/);
});

test('arquivos hostis são recusados', async () => {
  assert.equal((await enviar('contas', 'a;b\n1;2')).status, 400);
  assert.equal((await enviar('contas', Buffer.from([0x50, 0x4b, 3, 4, 0, 0, 1, 2, 3]))).status, 400);
  assert.equal((await enviar('contas', Buffer.alloc(1000))).status, 400);
  assert.equal((await enviar('contas', Buffer.alloc(5 * 1024 * 1024 + 1, 'a'))).status, 413);
  assert.equal((await enviar('contas', 'x', 'x.csv', 'a')).status, 403);
  assert.equal((await enviar('contas', 'x', 'x.csv', 'g1')).status, 403);
  // Zip pequeno que diz abrir em 100 MB.
  const dado = deflateRawSync(Buffer.alloc(100 * 1024 * 1024)), nome = Buffer.from('xl/workbook.xml');
  const cab = (sig, extra) => { const b = Buffer.alloc(extra ? 46 : 30); b.writeUInt32LE(sig, 0); const o = extra ? 2 : 0; b.writeUInt16LE(20, 4 + (extra ? 2 : 0)); b.writeUInt16LE(8, 8 + o); b.writeUInt32LE(dado.length, 18 + o); b.writeUInt32LE(100 * 1024 * 1024, 22 + o); b.writeUInt16LE(nome.length, 26 + o); return b; };
  const l = Buffer.concat([cab(0x04034b50), nome, dado]), c = Buffer.concat([cab(0x02014b50, true), nome]), f = Buffer.alloc(22);
  f.writeUInt32LE(0x06054b50, 0); f.writeUInt16LE(1, 8); f.writeUInt16LE(1, 10); f.writeUInt32LE(c.length, 12); f.writeUInt32LE(l.length, 16);
  const r = await enviar('contas', Buffer.concat([l, c, f])); assert.equal(r.status, 400); assert.match(r.d.mensagem, /grande demais/);
});

test('modelos baixados são aceitos de volta', async () => {
  for (const t of ['contas', 'pedidos']) {
    const r = await fetch((await import('./apoio.mjs')).base + `/importacoes/modelo/${t}`, { headers: { cookie: [...k.nav.adm.cookies].map((c) => c.join('=')).join('; ') } });
    assert.equal(r.status, 200);
    const e = await enviar(t, Buffer.from(await r.arrayBuffer()), 'modelo.xlsx');
    assert.equal(e.status, 201); assert.deepEqual(e.d.sobram, []);
  }
});
