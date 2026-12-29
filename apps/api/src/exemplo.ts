import { randomBytes } from 'node:crypto';
import { identidade } from './acesso/identidade.js';
import { como, poolApp, poolAuth, type Usuario } from './banco/banco.js';
import { producao } from './comum/ambiente.js';
import { digitosCnpj } from './contas/cnpj.js';
import { type ContaPronta, gravarContas, gravarPedidos, type PedidoPronto } from './importacao/regras.js';
import { EntregasController } from './pedidos/entregas.js';
import { PedidosController } from './pedidos/pedidos.js';
import { PropostasController } from './pedidos/propostas.js';
import pg from 'pg';
import { AcessoController } from './acesso/acesso.js';
import { CasosController } from './casos/casos.js';
import { LeadsController } from './funil/leads.js';
import { OportunidadesController } from './funil/oportunidades.js';
import { AjustesPerdasController, PerdasController } from './perdas/perdas.js';
import { PortalAcessoController } from './portal/portal.js';

/** Dados inventados para desenvolvimento: 50 contas, 26 meses de pedidos, reclamações, quedas, leads e funil. Nunca roda em produção. */
if (producao && process.env.PERMITIR_EXEMPLO !== 'sim') { console.error('Dados de exemplo não entram em produção.'); process.exit(1); }
const dono = new pg.Client({ connectionString: process.env.BANCO_MIGRACAO_URL });
await dono.connect();
if ((await dono.query('select 1 from crm.usuario limit 1')).rowCount) { console.error('O banco já tem usuários. Os exemplos só entram em um banco vazio.'); process.exit(1); }

let s = 20261229;
const ac = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const um = <T,>(l: readonly T[]) => l[Math.floor(ac() * l.length)]!;
const senha = process.env.SENHA_EXEMPLO || randomBytes(9).toString('base64url') + 'aA1';
const iso = (dias: number) => new Date(Date.now() - 3 * 3600e3 + dias * 864e5).toISOString().slice(0, 10);

const ctx = await identidade.$context;
const hash = await ctx.password.hash(senha);
async function pessoa(nome: string, perfil: string, meta: number | null = null) {
  const email = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ /g, '.') + '@exemplo.com.br';
  const a = await ctx.internalAdapter.createUser({ name: nome, email, emailVerified: true }, { method: 'admin' });
  await ctx.internalAdapter.linkAccount({ userId: a.id, providerId: 'credential', accountId: a.id, password: hash });
  const r = await dono.query('insert into crm.usuario (auth_id, nome, email, perfil, meta_mensal) values ($1,$2,$3,$4,$5) returning id', [a.id, nome, email, perfil, meta]);
  return { id: r.rows[0].id as string, nome, email };
}
const eu = (p: { id: string; nome: string; email: string }, perfil: Usuario['perfil']): Usuario => ({ ...p, perfil, segundoFator: true, sessao: '', ip: '', requisicao: 'exemplo' });

const admin = await pessoa('Paulo Nunes', 'administrador');
const diretora = await pessoa('Cláudia Sampaio', 'diretora');
const carla = await pessoa('Carla Dias', 'atendimento'), otavio = await pessoa('Otávio Reis', 'qualidade'); await pessoa('Lívia Prado', 'marketing');
const REG = [
  ['São Paulo e MS', 'Helena Duarte', ['SP', 'MS'], ['Renata Lima', 'Bruno Castro', 'Marcos Vieira'], [['São Paulo', 'SP'], ['Campinas', 'SP'], ['Americana', 'SP'], ['Campo Grande', 'MS']]],
  ['Sul', 'Ricardo Menezes', ['PR', 'SC', 'RS'], ['Júlia Becker', 'André Fontana'], [['Blumenau', 'SC'], ['Brusque', 'SC'], ['Curitiba', 'PR'], ['Porto Alegre', 'RS']]],
  ['Sudeste', 'Patrícia Moura', ['RJ', 'MG', 'ES'], ['Fábio Teles', 'Sônia Braga Leal'], [['Nova Friburgo', 'RJ'], ['Rio de Janeiro', 'RJ'], ['Juiz de Fora', 'MG'], ['Vitória', 'ES']]],
  ['Nordeste', 'Sérgio Albuquerque', ['BA', 'SE', 'AL', 'PE', 'PB', 'RN', 'CE', 'PI', 'MA'], ['Tânia Rocha', 'Diego Freire'], [['Fortaleza', 'CE'], ['Recife', 'PE'], ['Salvador', 'BA'], ['Natal', 'RN']]],
  ['Centro-Norte', 'Mônica Farias', ['GO', 'DF', 'MT', 'TO', 'PA', 'AP', 'AM', 'RR', 'RO', 'AC'], ['Luís Peixoto'], [['Goiânia', 'GO'], ['Brasília', 'DF'], ['Belém', 'PA'], ['Cuiabá', 'MT']]],
] as const;
const reps: { id: string; nome: string; email: string; cidades: readonly (readonly [string, string])[] }[] = [];
let helena: Awaited<ReturnType<typeof pessoa>> | undefined;
for (const [nome, ger, ufs, rs, cidades] of REG) {
  const g = await pessoa(ger, 'gerente');
  helena ??= g;
  const r = await dono.query('insert into crm.regiao (nome, gerente_id, meta_mensal) values ($1,$2,$3) returning id', [nome, g.id, rs.length * 120000]);
  await dono.query('insert into crm.regiao_uf select $1, unnest($2::text[])', [r.rows[0].id, ufs]);
  for (const n of rs) {
    const p = await pessoa(n, 'representante', 120000);
    await dono.query('insert into crm.representante_regiao values ($1,$2,true)', [p.id, r.rows[0].id]);
    await dono.query('insert into crm.representante_uf select $1, unnest($2::text[])', [p.id, ufs]);
    reps.push({ ...p, cidades: cidades as never });
  }
}
await dono.query(`insert into crm.condicao_pagamento (nome) values ('30, 60 e 90 dias'), ('30 e 60 dias'), ('28 dias'), ('À vista')`);
const ART = [['PF190', 'Praia Fit 190', 'm', '39', 'praia'], ['RE120', 'Renda Elastano 120', 'm', '46', 'intima'], ['DF160', 'Dry Fit 160', 'm', '34', 'esportiva'], ['FL090', 'Forro Leve 90', 'm', '17.5', 'praia'], ['MC240', 'Malha Compressão 240', 'kg', '78.9', 'esportiva'], ['BQ-CLA', 'Biquíni Clássico', 'pc', '64.9', 'praia']] as const;
const CORES = ['Azul petróleo', 'Coral', 'Areia', 'Preto', 'Branco'];
const arts: { id: string; un: string; preco: string; seg: string; cores: string[] }[] = [];
for (const [cod, nome, un, preco, seg] of ART) {
  const a = await dono.query('insert into crm.artigo (codigo, nome, unidade, exige_lote) values ($1,$2,$3,$4) returning id', [cod, nome, un, un !== 'pc']);
  const c = await dono.query('insert into crm.artigo_cor (artigo_id, nome) select $1, unnest($2::text[]) returning id', [a.rows[0].id, CORES]);
  arts.push({ id: a.rows[0].id, un, preco, seg, cores: c.rows.map((x) => x.id) });
}
const tab = (await dono.query(`insert into crm.tabela_preco (nome, inicio) values ('Tabela verão', $1) returning id`, [iso(-200)])).rows[0].id;
for (const a of arts) await dono.query('insert into crm.tabela_preco_item values ($1,$2,$3)', [tab, a.id, a.preco]);
await dono.query('update crm.tabela_preco set publicada = true');

const A = ['Maré', 'Onda', 'Brisa', 'Sol', 'Aurora', 'Vento', 'Lua', 'Duna', 'Recife', 'Flor'], B = ['Alta', 'Nova', 'Azul', 'Norte', 'Bela'];
const nomes = A.flatMap((a) => B.map((b) => `${a} ${b}`));
const contas: ContaPronta[] = nomes.map((n, i) => {
  const r = reps[i % reps.length]!, [cidade, uf] = um(r.cidades), base = (i % 9 === 4 ? 'A' : '1') + String(1000000 + i * 7919).slice(1) + (i % 9 === 4 ? 'B' : '4') + '0001';
  const b12 = (base + '000').slice(0, 12), seg = um(['praia', 'intima', 'esportiva']);
  return { linha: i, cnpj: b12 + digitosCnpj(b12), razao: `${n} ${um(['Confecções', 'Indústria Têxtil', 'Moda'])} Ltda`, fantasia: n, tipo: um(['confeccao', 'confeccao', 'marca', 'lojista']), segmentos: [seg], uf, cidade, representante_id: r.id, matriz: null, codigo: null,
    contato: { nome: um(['Ana', 'João', 'Bia', 'Caio', 'Rita', 'Davi']) + ' ' + um(['Souza', 'Melo', 'Pires', 'Lopes']), email: `compras${i + 1}@exemplo.com.br`, telefone: `(11) 90000-${String(1000 + i)}` } };
});
for (const i of [10, 20]) contas[i]!.matriz = contas[0]!.cnpj;
const dir = eu(diretora, 'diretora');
await como(dir, (tx) => gravarContas(tx, contas));
const ids = (await dono.query('select id, representante_id from crm.conta order by criado_em, cnpj')).rows as { id: string; representante_id: string }[];
const conds = ['30, 60 e 90 dias', '30 e 60 dias', '28 dias'];
const pedidos: PedidoPronto[] = [];
// Cada cliente compra em um ritmo próprio, por 26 meses. Alguns passam a comprar menos (3) e outros param (7), para a análise de perdas ter o que mostrar.
const ritmo = (i: number) => (i % 10 === 3 ? 'queda' : i % 10 === 7 ? 'parada' : i % 10 === 5 ? 'alta' : 'estavel');
for (const [i, c] of ids.entries()) {
  const passo = 28 + (i % 4) * 5, a = arts[i % arts.length]!, volume = 150 + Math.floor(ac() * 10) * 50;
  for (let dt = -790 + (i % 20); dt < -2; dt += passo + Math.floor(ac() * 5) - 2) {
    if (ritmo(i) === 'parada' && dt > -100) break;
    const k = pedidos.length, prazo = 15 + Math.floor(ac() * 12), atraso = ac() < 0.12, e = dt + prazo + (atraso ? 6 : -2), entregue = e < -1, fator = (ritmo(i) === 'queda' && dt > -95 ? 0.4 : ritmo(i) === 'alta' && dt > -95 ? 1.5 : 1) * (0.95 + ac() * 0.1);
    pedidos.push({ linha: k, numero: String(9000 + k), conta_id: c.id, data: iso(dt), prometida: iso(dt + prazo), desconto: um(['0', '0', '3', '5', '8']), condicao: um(conds), cancelado: false,
      itens: [{ artigo_id: a.id, cor_id: um(a.cores), unidade: a.un, quantidade: String(Math.round(volume * fator)), preco: a.preco, entrega: entregue ? iso(e) : null, nota: String(44000 + k), lote: entregue && a.un !== 'pc' ? `L-${6000 + Math.floor((dt + 800) / 7)}` : null }] });
  }
}
await como(dir, (tx) => gravarPedidos(tx, pedidos));

// Pedidos feitos pelo próprio CRM, em etapas diferentes, para mostrar a rotina.
const P = new PedidosController(), E = new EntregasController(), O = new PropostasController();
const cond = (await dono.query(`select id from crm.condicao_pagamento where nome = '30, 60 e 90 dias'`)).rows[0].id;
const base = (conta: string, desc = '0', motivo: string | null = null) => ({ conta_id: conta, contato_id: null, condicao_id: cond, data_prometida: iso(20), desconto_pct: desc, motivo_desconto: motivo, observacao: null, itens: Array.from({ length: 2 }, () => { const a = um(arts.slice(0, 4)); return { artigo_id: a.id, cor_id: um(a.cores), quantidade: String(200 + Math.floor(ac() * 10) * 50) }; }) });
for (const [i, r] of reps.entries()) {
  const u = eu(r, 'representante'), minhas = ids.filter((c) => c.representante_id === r.id);
  const novo = async (d: ReturnType<typeof base>) => (await P.criar(u, d as never))!.id;
  const conf = async (id: string) => { const v = (await dono.query('select versao from crm.pedido where id = $1', [id])).rows[0].versao; await P.confirmar(u, id, { versao: v }); return id; };
  await novo(base(minhas[0]!.id));
  await conf(await novo(base(minhas[1]!.id, '5')));
  if (i % 2 === 0) await conf(await novo(base(minhas[2]!.id, i % 4 === 0 ? '12' : '18', um(['Cliente fechou o dobro do volume da coleção passada.', 'Concorrente ofereceu preço menor na renda.', 'Recompra depois de seis meses parado.']))));
  if (i % 3 === 0) {
    // Mesmo tecido e mesmo lote em clientes diferentes, para o caso principal do lote.
    const mesmo = base(minhas[3]!.id); mesmo.itens = [{ artigo_id: arts[0]!.id, cor_id: arts[0]!.cores[0]!, quantidade: '300' }];
    const id = await conf(await novo(mesmo));
    await P.preparar(u, id);
    const it = (await P.ver(u, id)).itens[0];
    await E.entregar(u, id, { data: iso(0), nota_fiscal: String(45100 + i), itens: [{ pedido_item_id: it.id, quantidade: '100', lotes: [{ codigo: 'L-7731', quantidade: '60' }, { codigo: 'L-7732', quantidade: '40' }] }] } as never);
  }
  const d = base(minhas[2]!.id, '4');
  const pr = await O.criar(u, { ...d, validade: iso(12), itens: d.itens } as never);
  if (i % 2) await O.enviar(u, pr!.id);
}

// ---------- Reclamações ----------
const ped = async (conta: string, ate: number) => (await dono.query(`select p.id as pedido_id, i.id as item, l.lote_id, i.quantidade from crm.pedido p join crm.pedido_item i on i.pedido_id = p.id join crm.entrega_item e on e.pedido_item_id = i.id left join crm.entrega_item_lote l on l.entrega_item_id = e.id where p.conta_id = $1 and e.pedido_id = p.id and (select data from crm.entrega where id = e.entrega_id) <= $2 order by p.data desc limit 1`, [conta, iso(ate)])).rows[0];
const sub = async (cat: string, nome: string) => (await dono.query('select id from crm.subcategoria where categoria_id = $1 and nome = $2', [cat, nome])).rows[0].id as string;
const causa = async (nome: string) => (await dono.query('select id from crm.causa_raiz where nome = $1', [nome])).rows[0].id as string;
const TIPOS = [['qualidade', 'Tonalidade', 'Diferença de cor entre os rolos', 'Tingimento', 'troca'], ['qualidade', 'Encolhimento', 'Tecido encolheu na primeira lavagem', 'Acabamento', 'credito'], ['entrega', 'Atraso', 'Entrega chegou depois do combinado', 'Transporte', 'explicacao'],
  ['financeiro', 'Nota fiscal', 'Valor da nota diferente do pedido', 'Cadastro ou digitação', 'credito'], ['atendimento', 'Falta de retorno', 'Pedi retorno e ninguém ligou', 'Comunicação com o cliente', 'explicacao']] as const;
// Histórico: gravado direto, com as datas do passado que as regras do CRM não deixam ninguém digitar.
await dono.query('begin'); await dono.query('alter table crm.caso disable trigger user'); await dono.query('alter table crm.caso_evento disable trigger user');
for (let n = 0; n < 28; n++) {
  const caindo = n < 9, i = caindo ? [3, 13, 23, 33, 43, 7, 17, 27, 37][n]! : (n * 7 + 1) % 50, [cat, prob, titulo, raiz, solucao] = caindo ? TIPOS[n % 3]! : TIPOS[n % 5]!, c = (await dono.query('select * from crm.conta where id = $1', [ids[i]!.id])).rows[0];
  const dias = -(caindo ? 100 + n * 4 : 15 + n * 9), tarde = caindo && n % 2 === 0, x = ['qualidade', 'entrega'].includes(cat) ? await ped(c.id, dias) : null, abertoAinda = n === 10 || n === 12, fim = dias + (tarde ? 24 : 6), custo = solucao === 'explicacao' ? 0 : 400 + Math.floor(ac() * 9) * 150;
  const k = (await dono.query(`insert into crm.caso (canal, conta_id, representante_id, regiao_id, pedido_id, pedido_item_id, lote_id, quantidade_afetada, categoria_id, subcategoria_id, gravidade, titulo, descricao, situacao, setor, responsavel_id, laudo, laudo_por, laudo_em, causa_raiz_id, solucao, resposta, custo_estimado, custo, cliente_aceitou, prazo_resposta, respondido_em, prazo_solucao, encerrado_em, aberto_por, criado_em)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$9,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25::date + interval '1 day',$25::date + interval '20 hours',$25::date + interval '12 days',$26,$15,$25::date + interval '9 hours') returning id`.replace('$14,$9,', "$14,case $9 when 'entrega' then 'logistica' else $9 end,"),
    [um(['representante', 'telefone', 'email']), c.id, c.representante_id, c.regiao_id, x?.pedido_id ?? null, x?.item ?? null, x?.lote_id ?? null, x ? 50 : null, cat, await sub(cat, prob), n % 9 === 0 ? 'critica' : 'media', titulo, `${titulo}. O cliente pediu uma posição.`, abertoAinda ? 'analise' : 'encerrado', carla.id,
      cat === 'qualidade' ? 'Amostra testada no laboratório: defeito confirmado.' : null, cat === 'qualidade' ? otavio.id : null, cat === 'qualidade' ? iso(dias + 3) : null, abertoAinda ? null : await causa(raiz), abertoAinda ? null : solucao, abertoAinda ? null : 'Confirmamos o problema e já combinamos a solução com você.', abertoAinda ? null : custo, abertoAinda ? null : custo, abertoAinda ? null : !tarde, iso(dias), abertoAinda ? null : iso(fim)])).rows[0].id;
  await dono.query(`insert into crm.caso_evento (caso_id, tipo, para, publico, autor_id, em) values ($1,'abertura','novo',true,$2,$3::date + interval '9 hours')`, [k, carla.id, iso(dias)]);
  if (!abertoAinda) await dono.query(`insert into crm.caso_evento (caso_id, tipo, de, para, publico, autor_id, em) values ($1,'etapa','solucao_proposta','encerrado',true,$2,$3::date + interval '15 hours')`, [k, carla.id, iso(fim)]);
}
await dono.query('alter table crm.caso enable trigger user'); await dono.query('alter table crm.caso_evento enable trigger user'); await dono.query('commit');
// Em andamento: passam pelas mesmas regras de quem usa o CRM.
const K = new CasosController(), at = eu(carla, 'atendimento'), ver = async (id: string) => (await dono.query('select versao, laudo from crm.caso where id = $1', [id])).rows[0];
const doLote = (await dono.query(`select p.conta_id, p.id as pedido_id, i.id as item, l.lote_id, c.representante_id from crm.pedido p join crm.conta c on c.id = p.conta_id join crm.pedido_item i on i.pedido_id = p.id join crm.entrega_item e on e.pedido_item_id = i.id join crm.entrega_item_lote l on l.entrega_item_id = e.id join crm.lote o on o.id = l.lote_id where o.codigo = 'L-7731' order by p.numero`)).rows;
for (const [n, x] of doLote.entries()) {
  const u = eu(reps.find((r) => r.id === x.representante_id)!, 'representante');
  const c = (await K.criar(u, { canal: 'representante', conta_id: x.conta_id, pedido_id: x.pedido_id, pedido_item_id: x.item, lote_id: x.lote_id, categoria_id: 'qualidade', subcategoria_id: await sub('qualidade', 'Tonalidade'), gravidade: n ? 'media' : 'critica', quantidade_afetada: '60', titulo: 'Rolo com tom diferente do aprovado', descricao: 'O cliente cortou e só percebeu na costura. Está com a produção parada.' } as never))!;
  if (n < 2) {
    await K.assumir(at, c.id); await K.analisar(at, c.id, { versao: (await ver(c.id)).versao });
    if (!n) { await K.laudo(eu(otavio, 'qualidade'), c.id, { versao: (await ver(c.id)).versao, laudo: 'Diferença de tom acima do limite entre os rolos 3 e 4 do lote.', causa_raiz_id: await causa('Tingimento') }); await K.solucao(at, c.id, { versao: (await ver(c.id)).versao, solucao: 'troca', resposta: 'Vamos trocar os rolos com defeito. A coleta será feita em até dois dias úteis.', custo_estimado: '2340' }); }
  }
}
const novos = [['entrega', 'Atraso', 'Pedido prometido para a semana passada', 'telefone'], ['financeiro', 'Cobrança', 'Boleto cobrado duas vezes', 'email'], ['comercial', 'Preço', 'Preço da nota maior que o combinado', 'telefone'], ['atendimento', 'Falta de retorno', 'Sem resposta sobre amostras', 'email']] as const;
for (const [n, [cat, prob, titulo, canal]] of novos.entries()) {
  const conta = ids[(n * 9 + 2) % 50]!.id, x = cat === 'entrega' ? await ped(conta, 0) : null, c = (await K.criar(at, { canal, conta_id: conta, pedido_id: x?.pedido_id ?? null, pedido_item_id: x?.item ?? null, categoria_id: cat, subcategoria_id: await sub(cat, prob), gravidade: 'media', titulo, descricao: `${titulo}. Cliente aguarda posição.` } as never))!;
  if (n < 2) { await K.assumir(at, c.id); await K.mensagem(at, c.id, { tipo: 'resposta', texto: 'Recebemos sua reclamação e já estamos verificando. Volto a falar com você ainda hoje.' } as never); }
}
await K.criar(at, { canal: 'consumidor_gov', protocolo_externo: '2026.12/00001234', consumidor: { nome: 'Consumidora de Exemplo', email: 'consumidora@exemplo.com.br', telefone: null, cidade: 'Campinas', uf: 'SP' }, categoria_id: 'qualidade', gravidade: 'media', titulo: 'Biquíni desbotou na segunda lavagem', descricao: 'Comprei em loja e desbotou. Quero a troca.' } as never);

// ---------- Quedas, leads e funil ----------
const Q = new PerdasController(); await new AjustesPerdasController().recalcular(dir);
const quedas = (await dono.query('select q.id, q.representante_id from crm.queda q order by q.valor_perdido desc')).rows, motivos = (await dono.query(`select id from crm.motivo_queda where nome in ('Preço','Qualidade','Prazo de entrega','Concorrente') order by nome`)).rows;
for (const [n, q] of quedas.entries()) if (n % 3 === 1) { const u = eu(reps.find((r) => r.id === q.representante_id)!, 'representante'); await Q.motivo(u, q.id, { motivo_id: um(motivos).id, detalhe: 'Informado pelo comprador, por telefone.' }); if (n % 2) await Q.etapa(u, q.id, { para: 'em_recuperacao', nota: 'Vai receber amostras da nova coleção.' }); }
const L = new LeadsController(), F = new OportunidadesController();
const EMP = ['Praia Sul', 'Corpo Ativo', 'Renda Fina', 'Mar Aberto', 'Fit Mais', 'Bela Peça', 'Costa Verde', 'Linha Viva', 'Ponto Firme', 'Areia Branca', 'Ritmo Esporte', 'Doce Laço'];
for (const [n, empresa] of EMP.entries()) {
  const r = reps[n % reps.length]!, [cidade, uf] = r.cidades[0]!, solto = n < 4, u = solto ? dir : eu(r, 'representante'), base12 = String(30000000 + n * 7919) + '0001';
  const l = await L.criar(u, { empresa, cnpj: base12 + digitosCnpj(base12), contato: um(['Paula Reis', 'Hugo Dantas', 'Nina Prado']), email: `contato${n + 1}@exemplo.com.br`, telefone: null, cidade, uf, origem: um(['feira', 'indicacao', 'telefone']), segmento: um(['praia', 'intima', 'esportiva']), volume_estimado: String(30000 + n * 5000), tecido: 'Malha com elastano', mensagem: null, representante_id: null } as never) as { id: string };
  if (solto || n < 6) continue;
  await L.etapa(u, l.id, { para: 'em_contato', motivo: null, nota: 'Pediu amostras e tabela.' });
  if (n === 7) { await L.etapa(u, l.id, { para: 'desqualificado', motivo: 'sem_volume', nota: null }); continue; }
  if (n > 7) await L.etapa(u, l.id, { para: 'qualificado', motivo: null, nota: null });
  if (n > 9) await L.converter(u, l.id, { razao_social: `${empresa} Confecções Ltda`, cidade: null, tipo: 'confeccao', titulo: `Primeira compra de ${empresa}`, valor: '25000', previsao: iso(25), ligar: false });
}
const ETAPAS = ['necessidade', 'amostra', 'proposta', 'negociacao', 'ganha', 'perdida'] as const;
for (let n = 0; n < 18; n++) {
  const c = ids[(n * 3 + 1) % 50]!, u = eu(reps.find((r) => r.id === c.representante_id)!, 'representante'), ate = ETAPAS[n % 6]!;
  const o = await F.criar(u, { conta_id: c.id, titulo: um(['Coleção verão', 'Linha fitness', 'Reposição de renda', 'Malha para maiôs', 'Uniformes esportivos']), contato_id: null, valor: String(8000 + n * 3500), previsao: iso(10 + (n % 5) * 18), colecao: null, concorrente: null, caso_id: null, proposta_id: null }) as { id: string };
  if (n % 6) await F.etapa(u, o.id, { para: ate, motivo: ate === 'perdida' ? um(['preco', 'prazo', 'concorrente']) : null, detalhe: null } as never);
}
// Um cliente com acesso ao portal.
const alvo = doLote[0], ct = (await dono.query('select id, email from crm.contato where conta_id = $1 limit 1', [alvo.conta_id])).rows[0];
const { link } = await new PortalAcessoController().liberar(eu(reps.find((r) => r.id === alvo.representante_id)!, 'representante'), ct.id);
await new AcessoController().aceitar({ token: link!.split('#')[1]!, senha }, { ip: '127.0.0.1' } as never);
await dono.end(); await poolApp.end(); await poolAuth.end();
console.log(`Exemplos prontos. Todos usam a senha: ${senha}\n administrador  ${admin.email}\n diretora       ${diretora.email}\n gerente        ${helena!.email}\n representante  ${reps[0]!.email}\n atendimento    carla.dias@exemplo.com.br\n qualidade      otavio.reis@exemplo.com.br\n\n Portal do cliente, em /portal/entrar: ${ct.email}`);
process.exit(0);
