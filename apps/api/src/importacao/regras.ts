import type { Tx } from '../banco/banco.js';
import { cnpjValido, limparCnpj } from '../contas/cnpj.js';
import { UFS } from '../comum/http.js';

export type Tipo = 'contas' | 'pedidos';
type Dados = Record<string, string>;
export type Linha = { linha: number; dados: Dados; ignorada: boolean; erros: string[] };
type Campo = { nome: string; rotulo: string; obrigatorio?: boolean; sinonimos: string[]; exemplo: string };

export const CAMPOS: Record<Tipo, Campo[]> = {
  contas: [
    { nome: 'cnpj', rotulo: 'CNPJ', obrigatorio: true, sinonimos: ['cnpj cpf', 'cnpj cliente', 'documento'], exemplo: '12.ABC.345/01DE-35' },
    { nome: 'razao_social', rotulo: 'Razão social', obrigatorio: true, sinonimos: ['razao', 'nome'], exemplo: 'Maré Alta Confecções Ltda' },
    { nome: 'nome_fantasia', rotulo: 'Nome fantasia', sinonimos: ['fantasia', 'cliente'], exemplo: 'Maré Alta' },
    { nome: 'tipo', rotulo: 'Tipo', obrigatorio: true, sinonimos: ['tipo de cliente'], exemplo: 'Confecção' },
    { nome: 'segmentos', rotulo: 'Segmentos', obrigatorio: true, sinonimos: ['segmento'], exemplo: 'Praia, Esportiva' },
    { nome: 'uf', rotulo: 'Estado', obrigatorio: true, sinonimos: ['uf', 'est'], exemplo: 'SP' },
    { nome: 'cidade', rotulo: 'Cidade', obrigatorio: true, sinonimos: ['municipio'], exemplo: 'São Paulo' },
    { nome: 'representante', rotulo: 'Representante', obrigatorio: true, sinonimos: ['repres', 'rep', 'vendedor'], exemplo: 'renata@exemplo.com.br' },
    { nome: 'cnpj_matriz', rotulo: 'CNPJ da matriz', sinonimos: ['matriz', 'grupo'], exemplo: '' },
    { nome: 'codigo_externo', rotulo: 'Código externo', sinonimos: ['codigo', 'cod', 'cod cliente'], exemplo: '' },
    { nome: 'contato_nome', rotulo: 'Contato', sinonimos: ['nome do contato', 'comprador'], exemplo: 'Ana Souza' },
    { nome: 'contato_email', rotulo: 'E-mail do contato', sinonimos: ['email', 'e mail'], exemplo: 'ana@exemplo.com.br' },
    { nome: 'contato_telefone', rotulo: 'Telefone do contato', sinonimos: ['telefone', 'fone', 'celular'], exemplo: '(11) 90000-0000' },
  ],
  pedidos: [
    { nome: 'numero', rotulo: 'Número do pedido', obrigatorio: true, sinonimos: ['pedido', 'numero', 'n pedido', 'num pedido', 'nr pedido'], exemplo: '9874' },
    { nome: 'cnpj', rotulo: 'CNPJ', sinonimos: ['cnpj cliente', 'cnpj do cliente'], exemplo: '12.ABC.345/01DE-35' },
    { nome: 'cliente', rotulo: 'Cliente', sinonimos: ['nome fantasia', 'razao social'], exemplo: 'Maré Alta' },
    { nome: 'data', rotulo: 'Data do pedido', obrigatorio: true, sinonimos: ['data', 'dt ped', 'dt pedido', 'emissao'], exemplo: '05/10/2026' },
    { nome: 'artigo', rotulo: 'Artigo', obrigatorio: true, sinonimos: ['art', 'codigo do artigo', 'produto', 'cod artigo'], exemplo: 'PF190' },
    { nome: 'cor', rotulo: 'Cor', obrigatorio: true, sinonimos: [], exemplo: 'Azul petróleo' },
    { nome: 'quantidade', rotulo: 'Quantidade', obrigatorio: true, sinonimos: ['qtd', 'qtde', 'metros', 'metragem'], exemplo: '350,5' },
    { nome: 'preco', rotulo: 'Preço', obrigatorio: true, sinonimos: ['preco unitario', 'valor unitario', 'vlr unit'], exemplo: '39,00' },
    { nome: 'desconto', rotulo: 'Desconto (%)', sinonimos: ['desconto', 'desc'], exemplo: '5' },
    { nome: 'condicao', rotulo: 'Condição de pagamento', sinonimos: ['condicao', 'pagamento', 'cond pagto'], exemplo: '30, 60 e 90 dias' },
    { nome: 'data_prometida', rotulo: 'Entrega prometida', sinonimos: ['data prometida', 'prazo', 'previsao'], exemplo: '05/11/2026' },
    { nome: 'data_entrega', rotulo: 'Data da entrega', sinonimos: ['entrega', 'dt entrega', 'entregue em'], exemplo: '03/11/2026' },
    { nome: 'nota_fiscal', rotulo: 'Nota fiscal', sinonimos: ['nota', 'nf', 'nfe'], exemplo: '45120' },
    { nome: 'lote', rotulo: 'Lote', sinonimos: ['n lote'], exemplo: 'L-7731' },
    { nome: 'situacao', rotulo: 'Situação', sinonimos: ['status'], exemplo: 'Entregue' },
  ],
};

export const normal = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function mapear(tipo: Tipo, cabecalho: string[]) {
  const usados = new Set<number>();
  const mapa: Record<string, number> = {};
  const cab = cabecalho.map(normal);
  for (const exato of [true, false]) for (const c of CAMPOS[tipo]) {
    if (c.nome in mapa) continue;
    const aceitos = exato ? [normal(c.rotulo), normal(c.nome)] : c.sinonimos.map(normal);
    const i = cab.findIndex((h, k) => !usados.has(k) && aceitos.includes(h));
    if (i >= 0) { mapa[c.nome] = i; usados.add(i); }
  }
  const faltam = CAMPOS[tipo].filter((c) => c.obrigatorio && !(c.nome in mapa)).map((c) => c.rotulo);
  if (tipo === 'pedidos' && !('cnpj' in mapa) && !('cliente' in mapa)) faltam.push('CNPJ ou Cliente');
  return { mapa, faltam, sobram: cabecalho.filter((h, k) => h && !usados.has(k)) };
}

/** Lê número no formato brasileiro sem passar por ponto flutuante. Devolve null se não for número. */
export function numeroBr(s: string, casas: number): string | null {
  let v = s.replace(/^R\$\s*/, '').replace(/\s/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(v)) v = v.replaceAll('.', '');
  v = v.replace(',', '.');
  if (!/^\d{1,9}(\.\d+)?$/.test(v)) return null;
  const [i, f = ''] = v.split('.');
  if (f.slice(casas).replace(/0/g, '')) return null;
  return f ? `${i}.${f.slice(0, casas)}` : i!;
}
export function dataBr(s: string): string | null {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(s) ?? (/^(\d{4})-(\d{2})-(\d{2})$/.exec(s)?.slice(0) as RegExpExecArray | undefined);
  if (!m) return null;
  const iso = m[1]!.length === 4 ? s : `${m[3]!.length === 2 ? '20' + m[3] : m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  const d = new Date(iso + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) && iso >= '1990-01-01' ? iso : null;
}
const cnpjPlanilha = (s: string) => { const c = limparCnpj(s); return /^\d{11,13}$/.test(c) ? c.padStart(14, '0') : c; };
const TIPO: Record<string, string> = { confeccao: 'confeccao', confeccoes: 'confeccao', marca: 'marca', lojista: 'lojista', loja: 'lojista', multimarca: 'lojista', multimarcas: 'lojista' };
const SEG: Record<string, string> = { praia: 'praia', 'moda praia': 'praia', intima: 'intima', 'moda intima': 'intima', lingerie: 'intima', esportiva: 'esportiva', esporte: 'esportiva', fitness: 'esportiva', 'moda esportiva': 'esportiva', outro: 'outro', outros: 'outro' };

export type ContaPronta = { linha: number; cnpj: string; razao: string; fantasia: string; tipo: string; segmentos: string[]; uf: string; cidade: string; representante_id: string; matriz: string | null; codigo: string | null; contato: { nome: string; email: string | null; telefone: string | null } | null };
export type PedidoPronto = { linha: number; numero: string; conta_id: string; data: string; prometida: string | null; desconto: string; condicao: string; cancelado: boolean; itens: { artigo_id: string; cor_id: string; unidade: string; quantidade: string; preco: string; entrega: string | null; nota: string; lote: string | null }[] };

export async function conferirContas(tx: Tx, linhas: Linha[]) {
  const reps = await tx.todos<{ id: string; nome: string; email: string; codigo_externo: string | null; tem: boolean }>(`select u.id, u.nome, u.email, u.codigo_externo, exists(select 1 from crm.representante_regiao r where r.representante_id = u.id) as tem from crm.usuario u where u.perfil = 'representante' and u.ativo`);
  const porChave = new Map<string, (typeof reps)[number][]>();
  for (const r of reps) for (const k of new Set([normal(r.nome), normal(r.email), r.codigo_externo ? normal(r.codigo_externo) : ''])) if (k) porChave.set(k, [...(porChave.get(k) ?? []), r]);
  const todos = linhas.flatMap((l) => [cnpjPlanilha(l.dados.cnpj ?? ''), cnpjPlanilha(l.dados.cnpj_matriz ?? '')]);
  const noBanco = new Map((await tx.todos<{ cnpj: string; filial: boolean }>('select cnpj, matriz_id is not null as filial from crm.conta where cnpj = any($1::text[])', [todos])).map((c) => [c.cnpj, c.filial]));
  const codigos = new Set((await tx.todos('select codigo_externo from crm.conta where codigo_externo = any($1::text[])', [linhas.map((l) => l.dados.codigo_externo ?? '')])).map((c) => c.codigo_externo));
  const ativas = linhas.filter((l) => !l.ignorada);
  const noArquivo = new Map(ativas.map((l) => [cnpjPlanilha(l.dados.cnpj ?? ''), !!l.dados.cnpj_matriz]).reverse() as [string, boolean][]);
  const vistos = new Map<string, number>(), codVistos = new Map<string, number>();
  const prontas: ContaPronta[] = [];
  for (const l of linhas) {
    l.erros = [];
    if (l.ignorada) continue;
    const d = l.dados, e = l.erros;
    const cnpj = cnpjPlanilha(d.cnpj ?? '');
    if (!cnpj) e.push('Falta o CNPJ.');
    else if (!cnpjValido(cnpj)) e.push(`O CNPJ “${d.cnpj}” não é válido.`);
    else if (vistos.has(cnpj)) e.push(`CNPJ repetido: já aparece na linha ${vistos.get(cnpj)}.`);
    else if (noBanco.has(cnpj)) e.push('Este CNPJ já está no CRM.');
    vistos.set(cnpj, vistos.get(cnpj) ?? l.linha);
    const razao = d.razao_social ?? '', fantasia = d.nome_fantasia || razao;
    if (razao.length < 2 || razao.length > 200) e.push('Falta a razão social.');
    if (fantasia.length > 200) e.push('O nome fantasia é longo demais.');
    const tipo = TIPO[normal(d.tipo ?? '')];
    if (!tipo) e.push(d.tipo ? `O tipo “${d.tipo}” não existe. Use Confecção, Marca ou Lojista.` : 'Falta o tipo.');
    const segs = (d.segmentos ?? '').split(/[,;/|]+| e /).map((s) => s.trim()).filter(Boolean);
    const ruim = segs.find((s) => !SEG[normal(s)]);
    if (!segs.length) e.push('Falta o segmento.'); else if (ruim) e.push(`O segmento “${ruim}” não existe. Use Praia, Íntima, Esportiva ou Outro.`);
    const uf = (d.uf ?? '').toUpperCase();
    if (!(UFS as readonly string[]).includes(uf)) e.push(uf ? `O estado “${d.uf}” não existe. Use a sigla.` : 'Falta o estado.');
    if ((d.cidade ?? '').length < 2 || d.cidade!.length > 120) e.push('Falta a cidade.');
    const rep = porChave.get(normal(d.representante ?? '')) ?? [];
    if (!d.representante) e.push('Falta o representante.');
    else if (rep.length === 0) e.push(`O representante “${d.representante}” não está no CRM.`);
    else if (rep.length > 1) e.push(`Há mais de um representante “${d.representante}”. Use o e-mail.`);
    else if (!rep[0]!.tem) e.push(`${rep[0]!.nome} ainda não tem região.`);
    const matriz = cnpjPlanilha(d.cnpj_matriz ?? '') || null;
    if (matriz) {
      if (matriz === cnpj) e.push('A matriz é a própria conta. Deixe em branco.');
      else if (!noBanco.has(matriz) && !noArquivo.has(matriz)) e.push('A matriz informada não está no CRM nem na planilha.');
      else if (noBanco.get(matriz) ?? noArquivo.get(matriz)) e.push('A matriz informada já é filial de outra conta.');
    }
    if (d.codigo_externo) {
      if (codigos.has(d.codigo_externo) || codVistos.has(d.codigo_externo)) e.push(`O código externo “${d.codigo_externo}” já é de outra conta.`);
      codVistos.set(d.codigo_externo, l.linha);
    }
    const email = d.contato_email || null, fone = d.contato_telefone || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) e.push(`O e-mail “${email}” não é válido.`);
    if (fone && fone.length > 30) e.push('O telefone é longo demais.');
    if ((email || fone) && (d.contato_nome ?? '').length < 2) e.push('Falta o nome do contato.');
    if (!e.length) prontas.push({ linha: l.linha, cnpj, razao, fantasia, tipo: tipo!, segmentos: [...new Set(segs.map((s) => SEG[normal(s)]!))], uf, cidade: d.cidade!, representante_id: rep[0]!.id, matriz, codigo: d.codigo_externo || null,
      contato: d.contato_nome && (email || fone) ? { nome: d.contato_nome.slice(0, 120), email, telefone: fone } : null });
  }
  return prontas;
}

const SIT: Record<string, 'aberto' | 'entregue' | 'cancelado'> = { '': 'aberto', aberto: 'aberto', confirmado: 'aberto', 'em aberto': 'aberto', 'em preparacao': 'aberto', parcial: 'aberto', 'entregue parcial': 'aberto', entregue: 'entregue', faturado: 'entregue', concluido: 'entregue', cancelado: 'cancelado' };

export async function conferirPedidos(tx: Tx, linhas: Linha[]) {
  const contas = await tx.todos<{ id: string; cnpj: string; nomes: string[] }>('select id, cnpj, array[nome_fantasia, razao_social] as nomes from crm.conta');
  const porCnpj = new Map(contas.map((c) => [c.cnpj, c.id]));
  const porNome = new Map<string, Set<string>>();
  for (const c of contas) for (const n of c.nomes) { const k = normal(n); porNome.set(k, (porNome.get(k) ?? new Set()).add(c.id)); }
  const artigos = await tx.todos<{ id: string; codigo: string; nome: string; unidade: string; cores: { id: string; nome: string }[] }>(`select a.id, a.codigo, a.nome, a.unidade, coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome)) from crm.artigo_cor c where c.artigo_id = a.id), '[]') as cores from crm.artigo a`);
  const porArtigo = new Map<string, (typeof artigos)[number]>();
  for (const a of artigos) { porArtigo.set(normal(a.nome), a); }
  for (const a of artigos) { porArtigo.set(normal(a.codigo), a); }
  const numeros = new Set((await tx.todos('select codigo_externo from crm.pedido where codigo_externo = any($1::text[])', [linhas.map((l) => l.dados.numero ?? '')])).map((p) => p.codigo_externo));
  const hoje = (await tx.um<{ d: string }>('select current_date as d'))!.d;
  const grupos = new Map<string, { primeira: number; ok: boolean; cabeca: string; p: PedidoPronto }>();
  for (const l of linhas) {
    l.erros = [];
    if (l.ignorada) continue;
    const d = l.dados, e = l.erros, numero = d.numero ?? '';
    if (!numero) e.push('Falta o número do pedido.');
    else if (numero.length > 60) e.push('O número do pedido é longo demais.');
    else if (numeros.has(numero)) e.push(`O pedido ${numero} já está no CRM.`);
    let conta: string | undefined;
    if (d.cnpj) { conta = porCnpj.get(cnpjPlanilha(d.cnpj)); if (!conta) e.push(`Nenhum cliente com o CNPJ “${d.cnpj}”.`); }
    else if (d.cliente) {
      const s = porNome.get(normal(d.cliente));
      if (!s) e.push(`O cliente “${d.cliente}” não está no CRM. Informe o CNPJ.`); else if (s.size > 1) e.push(`Há mais de um cliente “${d.cliente}”. Informe o CNPJ.`); else conta = [...s][0];
    } else e.push('Falta o cliente.');
    const data = (campo: string, rotulo: string, obrigatoria = false) => {
      const v = d[campo] ?? '';
      if (!v) { if (obrigatoria) e.push(`Falta ${rotulo}.`); return null; }
      const r = dataBr(v);
      if (!r) e.push(`A data “${v}” não existe.`);
      return r;
    };
    const dt = data('data', 'a data do pedido', true), prometida = data('data_prometida', 'a data prometida'), entrega = data('data_entrega', 'a data da entrega');
    if (dt && dt > hoje) e.push('A data do pedido está no futuro.');
    if (entrega && entrega > hoje) e.push('A data da entrega está no futuro.');
    if (entrega && dt && entrega < dt) e.push('A entrega é anterior ao pedido.');
    const art = porArtigo.get(normal(d.artigo ?? ''));
    if (!art) e.push(d.artigo ? `O artigo “${d.artigo}” não está cadastrado.` : 'Falta o artigo.');
    const cor = art?.cores.find((c) => normal(c.nome) === normal(d.cor ?? ''));
    if (!d.cor) e.push('Falta a cor.'); else if (art && !cor) e.push(`${art.nome} não tem a cor “${d.cor}”.`);
    const q = numeroBr(d.quantidade ?? '', 3), preco = numeroBr(d.preco ?? '', 4), desc = d.desconto ? numeroBr(d.desconto.replace('%', ''), 2) : '0';
    if (!q || Number(q) <= 0) e.push(`A quantidade “${d.quantidade ?? ''}” não é válida.`);
    if (preco === null) e.push(`O preço “${d.preco ?? ''}” não é válido.`);
    if (desc === null || Number(desc) >= 100) e.push(`O desconto “${d.desconto}” não é válido.`);
    const sit = SIT[normal(d.situacao ?? '')];
    if (!sit) e.push(`A situação “${d.situacao}” não existe. Use Aberto, Entregue ou Cancelado.`);
    if (sit === 'entregue' && !d.data_entrega) e.push('Pedido entregue precisa da data da entrega.');
    if (sit === 'cancelado' && entrega) e.push('Pedido cancelado não pode ter entrega.');
    const lote = d.lote ? d.lote.toUpperCase().replace(/\s+/g, '') : null;
    if (lote && !/^[A-Z0-9._/-]{1,40}$/.test(lote)) e.push(`O lote “${d.lote}” tem caracteres não aceitos.`);
    if (lote && !d.data_entrega) e.push('Há lote, mas falta a data da entrega.');
    if ((d.nota_fiscal ?? '').length > 60) e.push('A nota fiscal é longa demais.');
    if ((d.condicao ?? '').length > 80 || d.condicao?.length === 1) e.push('A condição de pagamento não é válida.');
    const cabeca = JSON.stringify([conta, dt, prometida, desc === null ? null : Number(desc), normal(d.condicao ?? ''), sit === 'cancelado']);
    let g = grupos.get(numero);
    if (!g) grupos.set(numero, g = { primeira: l.linha, ok: true, cabeca, p: { linha: l.linha, numero, conta_id: conta!, data: dt!, prometida, desconto: desc!, condicao: d.condicao || 'Não informada', cancelado: sit === 'cancelado', itens: [] } });
    else if (g.cabeca !== cabeca && g.ok && !e.length) e.push(`Cliente, datas, desconto ou pagamento não batem com a linha ${g.primeira}, do mesmo pedido.`);
    if (e.length) { g.ok = false; continue; }
    g.p.itens.push({ artigo_id: art!.id, cor_id: cor!.id, unidade: art!.unidade, quantidade: q!, preco: preco!, entrega, nota: d.nota_fiscal || 'Sem nota (importado)', lote });
  }
  return [...grupos.values()].filter((g) => g.ok).map((g) => g.p);
}

export async function gravarContas(tx: Tx, contas: ContaPronta[]) {
  await tx.roda(`select set_config('app.importacao', 'sim', true)`);
  await tx.motivo('Importação de planilha');
  for (const c of contas) {
    await tx.roda(`with n as (insert into crm.conta (cnpj, razao_social, nome_fantasia, tipo, segmentos, uf, cidade, representante_id, codigo_externo) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)) select 1`, [c.cnpj, c.razao, c.fantasia, c.tipo, c.segmentos, c.uf, c.cidade, c.representante_id, c.codigo]);
    if (c.contato) await tx.roda(`insert into crm.contato (conta_id, nome, papel, email, telefone, principal) select id, $2, 'compras', $3, $4, true from crm.conta where cnpj = $1`, [c.cnpj, c.contato.nome, c.contato.email, c.contato.telefone]);
  }
  for (const c of contas) if (c.matriz) await tx.roda('update crm.conta set matriz_id = (select id from crm.conta where cnpj = $2) where cnpj = $1', [c.cnpj, c.matriz]);
  return contas.length;
}

export async function gravarPedidos(tx: Tx, pedidos: PedidoPronto[]) {
  await tx.motivo('Importação de planilha');
  const condicoes = new Map<string, string>((await tx.todos('select id, nome from crm.condicao_pagamento')).map((c) => [normal(c.nome), c.id]));
  for (const p of pedidos) {
    let cond = condicoes.get(normal(p.condicao));
    if (!cond) condicoes.set(normal(p.condicao), cond = (await tx.um<{ id: string }>('insert into crm.condicao_pagamento (nome) values ($1) returning id', [p.condicao]))!.id);
    // O pedido antigo fica com quem tinha a carteira naquela data; sem histórico, com o responsável atual.
    const ped = await tx.um<{ id: string }>(`insert into crm.pedido (codigo_externo, origem, conta_id, representante_id, regiao_id, data, data_prometida, condicao_id, desconto_pct)
      select $1, 'importacao', c.id, coalesce(k.representante_id, c.representante_id), coalesce(k.regiao_id, c.regiao_id), $3::date, $4, $5, $6 from crm.conta c
      left join crm.carteira k on k.conta_id = c.id and tstzrange(k.inicio, k.fim) @> $3::date::timestamptz where c.id = $2 returning id`, [p.numero, p.conta_id, p.data, p.prometida, cond, p.desconto]);
    const itens = await tx.todos<{ id: string; ordem: number }>(`insert into crm.pedido_item (pedido_id, ordem, artigo_id, cor_id, quantidade, unidade, preco)
      select $1::uuid, i, a, c, q, un::crm.unidade, v from unnest($2::int[], $3::uuid[], $4::uuid[], $5::numeric[], $6::text[], $7::numeric[]) x(i, a, c, q, un, v) returning id, ordem`,
      [ped!.id, p.itens.map((_, k) => k + 1), p.itens.map((i) => i.artigo_id), p.itens.map((i) => i.cor_id), p.itens.map((i) => i.quantidade), p.itens.map((i) => i.unidade), p.itens.map((i) => i.preco)]);
    const idItem = new Map(itens.map((i) => [i.ordem, i.id]));
    await tx.roda('update crm.pedido set subtotal = (select sum(total) from crm.pedido_item where pedido_id = $1) where id = $1', [ped!.id]);
    const entregas = new Map<string, number[]>();
    p.itens.forEach((i, k) => { if (i.entrega) { const c = `${i.entrega}|${i.nota}`; entregas.set(c, [...(entregas.get(c) ?? []), k]); } });
    let seq = 0;
    for (const [chave, ks] of [...entregas].sort(([a], [b]) => a.localeCompare(b))) {
      const primeira = p.itens[ks[0]!]!;
      const e = await tx.um<{ id: string }>('insert into crm.entrega (pedido_id, sequencia, data, nota_fiscal) values ($1,$2,$3,$4) returning id', [ped!.id, ++seq, chave.slice(0, 10), primeira.nota]);
      for (const k of ks) {
        const i = p.itens[k]!;
        const ei = await tx.um<{ id: string }>('insert into crm.entrega_item (entrega_id, pedido_id, pedido_item_id, quantidade) values ($1,$2,$3,$4) returning id', [e!.id, ped!.id, idItem.get(k + 1), i.quantidade]);
        if (i.lote) await tx.roda('insert into crm.entrega_item_lote (entrega_item_id, lote_id, quantidade) values ($1, crm.lote_obter($2,$3,$4), $5)', [ei!.id, i.artigo_id, i.cor_id, i.lote, i.quantidade]);
      }
    }
    const sit = p.cancelado ? 'cancelado' : seq === 0 ? 'confirmado' : p.itens.every((i) => i.entrega) ? 'entregue' : 'entregue_parcial';
    await tx.roda(`update crm.pedido set situacao = $2 where id = $1`, [ped!.id, sit]);
  }
  return pedidos.length;
}
