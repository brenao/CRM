import { BadRequestException, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { como, type Tx, type Usuario } from '../banco/banco.js';
import { Consulta, Corpo, diaOpcional, Id, opcional, pagina, percentual, texto, uuid, uuidOpcional } from '../comum/http.js';
import { Eu, Perfis } from '../acesso/guarda.js';
import { escaparLike } from '../contas/contas.js';
import { contaParaVenda, gravarItens, Itens } from './itens.js';

export const SITUACOES = ['rascunho', 'em_aprovacao', 'confirmado', 'em_preparacao', 'entregue_parcial', 'entregue', 'cancelado'] as const;
const Pedido = z.object({
  conta_id: uuid, contato_id: uuidOpcional, condicao_id: uuid, data_prometida: diaOpcional, desconto_pct: percentual.default('0'), motivo_desconto: opcional(500),
  observacao: opcional(1000), itens: Itens, chave: z.uuid().optional(), versao: z.number().int().optional(),
});
const Filtro = z.object({ q: z.string().trim().max(100).default(''), conta: uuid.optional(), situacao: z.enum(SITUACOES).or(z.literal('')).optional(), atrasados: z.literal('1').optional(), pagina });
const Versao = z.object({ versao: z.number().int() });
const Motivo = z.object({ motivo: texto(3, 500) });
const Decisao = z.object({ decisao: z.enum(['aprovada', 'recusada']), comentario: opcional(500) }).refine((d) => d.decisao === 'aprovada' || d.comentario, { path: ['comentario'], message: 'Explique a recusa para o representante.' });
export const ATRASADO = `(p.situacao in ('confirmado','em_preparacao','entregue_parcial') and p.data_prometida < current_date)`;

export async function travar(tx: Tx, id: string) {
  const p = await tx.um('select *, data_prometida < current_date as prometida_passou from crm.pedido where id = $1 for update', [id]);
  if (!p) throw new NotFoundException();
  return p;
}

@Controller()
export class PedidosController {
  @Perfis('representante', 'gerente', 'diretora', 'administrador', 'atendimento', 'qualidade') @Get('pedidos')
  lista(@Eu() u: Usuario, @Consulta(Filtro) f: z.infer<typeof Filtro>) {
    return como(u, async (tx) => {
      const p = [f.q ? `%${escaparLike(f.q)}%` : null, f.conta ?? null, f.situacao || null, f.atrasados ? true : null];
      const onde = `from crm.pedido p join crm.conta c on c.id = p.conta_id where ($1::text is null or c.busca like crm.normaliza($1) or p.numero::text like $1 or p.codigo_externo ilike $1 or exists (select 1 from crm.entrega e where e.pedido_id = p.id and e.nota_fiscal ilike $1))
        and ($2::uuid is null or p.conta_id = $2) and ($3::crm.situacao_pedido is null or p.situacao = $3) and ($4::boolean is null or ${ATRASADO})`;
      return {
        total: (await tx.um<{ n: number }>(`select count(*)::int as n ${onde}`, p))!.n, por_pagina: 25,
        itens: await tx.todos(`select p.id, p.numero, p.codigo_externo, p.data, p.data_prometida, p.total, p.situacao, ${ATRASADO} as atrasado, c.nome_fantasia, crm.nome_usuario(p.representante_id) as representante ${onde} order by p.data desc, p.numero desc limit 25 offset $5`, [...p, (f.pagina - 1) * 25]),
      };
    });
  }

  @Perfis('representante', 'gerente', 'diretora') @Post('pedidos')
  criar(@Eu() u: Usuario, @Corpo(Pedido) d: z.infer<typeof Pedido>) {
    return como(u, async (tx) => {
      const c = await contaParaVenda(tx, d.conta_id, d.contato_id);
      // A chave vem da tela: se o botão for apertado duas vezes ou a rede repetir o envio, o pedido é um só.
      const p = await tx.um<{ id: string }>(`insert into crm.pedido (conta_id, contato_id, representante_id, regiao_id, condicao_id, data_prometida, desconto_pct, motivo_desconto, observacao, chave)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict (chave) do nothing returning id`, [d.conta_id, d.contato_id, c.representante_id, c.regiao_id, d.condicao_id, d.data_prometida, d.desconto_pct, d.motivo_desconto, d.observacao, d.chave ?? null]);
      if (!p) {
        const ja = await tx.um<{ id: string }>('select id from crm.pedido where chave = $1 and criado_por = $2', [d.chave, u.id]);
        if (!ja) throw new ConflictException({ mensagem: 'Este pedido já foi enviado.' });
        return ja;
      }
      await gravarItens(tx, 'pedido', p.id, d.itens);
      return p;
    });
  }

  @Perfis('representante', 'gerente', 'diretora', 'administrador', 'atendimento', 'qualidade') @Get('pedidos/:id')
  ver(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      const p = await tx.um(`select p.*, ${ATRASADO} as atrasado, c.nome_fantasia, c.cidade, c.uf, k.nome as contato, cp.nome as condicao, crm.nome_usuario(p.representante_id) as representante, crm.nome_regiao(p.regiao_id) as regiao,
          crm.nome_usuario(p.criado_por) as autor, pr.numero as proposta_numero from crm.pedido p join crm.conta c on c.id = p.conta_id join crm.condicao_pagamento cp on cp.id = p.condicao_id
          left join crm.contato k on k.id = p.contato_id left join crm.proposta pr on pr.id = p.proposta_id where p.id = $1`, [id]);
      if (!p) throw new NotFoundException();
      delete p.chave;
      p.itens = await tx.todos(`select i.id, i.artigo_id, i.cor_id, i.quantidade, i.unidade, i.preco, i.total, a.codigo, a.nome as artigo, a.exige_lote, c.nome as cor,
          coalesce((select sum(quantidade) from crm.entrega_item e where e.pedido_item_id = i.id), 0) as entregue
        from crm.pedido_item i join crm.artigo a on a.id = i.artigo_id join crm.artigo_cor c on c.id = i.cor_id where i.pedido_id = $1 order by i.ordem`, [id]);
      p.entregas = await tx.todos(`select e.id, e.sequencia, e.data, e.nota_fiscal, crm.nome_usuario(e.autor_id) as autor, e.data > p.data_prometida as atrasada,
          (select jsonb_agg(jsonb_build_object('pedido_item_id', i.pedido_item_id, 'quantidade', i.quantidade::text, 'lotes', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'codigo', l.codigo, 'quantidade', x.quantidade::text) order by l.codigo) from crm.entrega_item_lote x join crm.lote l on l.id = x.lote_id where x.entrega_item_id = i.id), '[]')))
           from crm.entrega_item i where i.entrega_id = e.id) as itens
        from crm.entrega e join crm.pedido p on p.id = e.pedido_id where e.pedido_id = $1 order by e.sequencia`, [id]);
      p.eventos = await tx.todos('select de, para, motivo, crm.nome_usuario(autor_id) as autor, em from crm.pedido_evento where pedido_id = $1 order by id', [id]);
      p.aprovacoes = await tx.todos('select id, nivel, desconto_pct, motivo, situacao, comentario, crm.nome_usuario(solicitante_id) as solicitante, crm.nome_usuario(decidido_por) as decisor, criado_em, decidido_em from crm.aprovacao where pedido_id = $1 order by criado_em', [id]);
      p.ajustes = await tx.todos('select tipo, descricao, valor, motivo, crm.nome_usuario(autor_id) as autor, criado_em from crm.pedido_ajuste where pedido_id = $1 order by criado_em', [id]);
      return p;
    });
  }

  @Perfis('representante', 'gerente', 'diretora') @Put('pedidos/:id')
  editar(@Eu() u: Usuario, @Id() id: string, @Corpo(Pedido) d: z.infer<typeof Pedido>) {
    return como(u, async (tx) => {
      const a = await travar(tx, id);
      if (a.situacao !== 'rascunho') throw new BadRequestException({ mensagem: 'Só pedido em rascunho pode ser alterado.' });
      if (a.versao !== d.versao) throw new ConflictException({ mensagem: 'Outra pessoa alterou este pedido. Atualize a página antes de salvar.' });
      const c = await contaParaVenda(tx, d.conta_id, d.contato_id);
      await tx.roda('update crm.pedido set conta_id=$2, contato_id=$3, representante_id=$4, regiao_id=$5, condicao_id=$6, data_prometida=$7, desconto_pct=$8, motivo_desconto=$9, observacao=$10 where id=$1',
        [id, d.conta_id, d.contato_id, c.representante_id, c.regiao_id, d.condicao_id, d.data_prometida, d.desconto_pct, d.motivo_desconto, d.observacao]);
      // Itens iguais aos que já estavam mantêm o preço combinado na proposta; mudou algo, vale a tabela de hoje.
      const antes = await tx.todos('select artigo_id, cor_id, quantidade::float8 as q from crm.pedido_item where pedido_id = $1 order by ordem', [id]);
      const iguais = a.proposta_id && a.conta_id === d.conta_id && antes.length === d.itens.length && antes.every((x, k) => x.artigo_id === d.itens[k]!.artigo_id && x.cor_id === d.itens[k]!.cor_id && x.q === Number(d.itens[k]!.quantidade));
      if (!iguais) await gravarItens(tx, 'pedido', id, d.itens);
      return { ok: true };
    });
  }

  @Perfis('representante', 'gerente', 'diretora') @Post('pedidos/:id/confirmar')
  confirmar(@Eu() u: Usuario, @Id() id: string, @Corpo(Versao) d: z.infer<typeof Versao>) {
    return como(u, async (tx) => {
      const p = await travar(tx, id);
      if (p.situacao !== 'rascunho') throw new BadRequestException({ mensagem: 'Este pedido já saiu de rascunho.' });
      if (p.versao !== d.versao) throw new ConflictException({ mensagem: 'O pedido mudou. Atualize a página e confira antes de confirmar.' });
      if (!p.data_prometida) throw new BadRequestException({ mensagem: 'Informe a data prometida de entrega.' });
      if (p.prometida_passou) throw new BadRequestException({ mensagem: 'A data prometida já passou. Escolha outra.' });
      const c = await contaParaVenda(tx, p.conta_id, null);
      if (await precosMudaram(tx, p)) return { situacao: 'rascunho', precos_atualizados: true };
      const lim = (await tx.um<{ rep: boolean; meu: boolean; ger: boolean }>(`select $1::numeric <= crm.limite_desconto('representante') as rep, $1::numeric <= crm.limite_desconto(crm.perfil_atual()) as meu, $1::numeric <= crm.limite_desconto('gerente') as ger`, [p.desconto_pct]))!;
      const direto = lim.rep || lim.meu;
      if (!direto && !p.motivo_desconto) throw new BadRequestException({ mensagem: 'Explique o motivo do desconto para quem vai aprovar.', campos: { motivo_desconto: 'Explique o motivo do desconto.' } });
      await tx.motivo(direto && !lim.rep ? 'Desconto dentro da alçada de quem confirmou' : null);
      await tx.roda('update crm.pedido set data = current_date, representante_id = $2, regiao_id = $3, situacao = $4 where id = $1', [id, c.representante_id, c.regiao_id, direto ? 'confirmado' : 'em_aprovacao']);
      if (direto) return { situacao: 'confirmado' };
      const nivel = lim.ger ? 'gerente' : 'diretora';
      await tx.roda('insert into crm.aprovacao (pedido_id, nivel, desconto_pct, total, motivo) select id, $2, desconto_pct, total, motivo_desconto from crm.pedido where id = $1', [id, nivel]);
      return { situacao: 'em_aprovacao', nivel };
    });
  }

  @Perfis('representante', 'gerente', 'diretora') @Post('pedidos/:id/preparar')
  preparar(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      const p = await travar(tx, id);
      if (p.situacao !== 'confirmado') throw new BadRequestException({ mensagem: 'Só pedido confirmado entra em preparação.' });
      await tx.roda(`update crm.pedido set situacao = 'em_preparacao' where id = $1`, [id]);
      return { ok: true };
    });
  }

  @Perfis('representante', 'gerente', 'diretora') @Post('pedidos/:id/cancelar')
  cancelar(@Eu() u: Usuario, @Id() id: string, @Corpo(Motivo) d: z.infer<typeof Motivo>) {
    return como(u, async (tx) => {
      const p = await travar(tx, id);
      if (p.situacao === 'entregue_parcial') throw new BadRequestException({ mensagem: 'Parte já foi entregue. Encerre o saldo em vez de cancelar.' });
      if (p.situacao === 'em_preparacao' && u.perfil === 'representante') throw new ForbiddenException({ mensagem: 'O pedido já está em preparação. Peça o cancelamento à gerência.' });
      await tx.motivo(d.motivo);
      await tx.roda(`update crm.aprovacao set situacao = 'cancelada', decidido_em = now() where pedido_id = $1 and situacao = 'pendente'`, [id]);
      await tx.roda(`update crm.pedido set situacao = 'cancelado', motivo_cancelamento = $2 where id = $1`, [id, d.motivo]);
      return { ok: true };
    });
  }

  @Perfis('representante', 'gerente', 'diretora') @Post('pedidos/:id/repetir')
  repetir(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      const p = await tx.um('select conta_id, condicao_id from crm.pedido where id = $1', [id]);
      if (!p) throw new NotFoundException();
      const c = await contaParaVenda(tx, p.conta_id, null);
      const itens = await tx.todos('select artigo_id, cor_id, quantidade::text from crm.pedido_item where pedido_id = $1 order by ordem', [id]);
      const n = await tx.um<{ id: string }>('insert into crm.pedido (conta_id, representante_id, regiao_id, condicao_id) values ($1,$2,$3,$4) returning id', [p.conta_id, c.representante_id, c.regiao_id, p.condicao_id]);
      await gravarItens(tx, 'pedido', n!.id, itens as Itens);
      return n;
    });
  }

  @Perfis('gerente', 'diretora') @Get('aprovacoes')
  aprovacoes(@Eu() u: Usuario) {
    return como(u, async (tx) => ({
      pendentes: await tx.todos(`select a.id, a.nivel, a.desconto_pct, a.total, a.motivo, a.criado_em, p.id as pedido_id, p.numero, c.nome_fantasia, crm.nome_usuario(p.representante_id) as representante, crm.nome_regiao(p.regiao_id) as regiao,
          a.solicitante_id <> crm.uid() and (crm.perfil_atual() = 'diretora' or a.nivel = 'gerente' and a.desconto_pct <= crm.limite_desconto('gerente')) as pode
        from crm.aprovacao a join crm.pedido p on p.id = a.pedido_id join crm.conta c on c.id = p.conta_id where a.situacao = 'pendente' order by a.criado_em`),
      decididas: await tx.todos(`select a.id, a.situacao, a.desconto_pct, a.total, a.comentario, a.decidido_em, crm.nome_usuario(a.decidido_por) as decisor, p.id as pedido_id, p.numero, c.nome_fantasia
        from crm.aprovacao a join crm.pedido p on p.id = a.pedido_id join crm.conta c on c.id = p.conta_id where a.situacao in ('aprovada','recusada') order by a.decidido_em desc limit 20`),
    }));
  }

  @Perfis('gerente', 'diretora') @Post('aprovacoes/:id/decidir')
  decidir(@Eu() u: Usuario, @Id() id: string, @Corpo(Decisao) d: z.infer<typeof Decisao>) {
    return como(u, async (tx) => {
      const alvo = await tx.um<{ pedido_id: string }>('select pedido_id from crm.aprovacao where id = $1', [id]);
      if (!alvo) throw new NotFoundException();
      await travar(tx, alvo.pedido_id);
      const a = await tx.um<{ situacao: string; solicitante_id: string }>('select situacao, solicitante_id from crm.aprovacao where id = $1 for update', [id]);
      if (a!.situacao !== 'pendente') throw new ConflictException({ mensagem: 'Este desconto já foi decidido.' });
      if (a!.solicitante_id === u.id) throw new ForbiddenException({ mensagem: 'Quem pede o desconto não pode aprová-lo.' });
      await tx.motivo(d.comentario);
      await tx.roda('update crm.aprovacao set situacao = $2, decidido_por = $3, comentario = $4, decidido_em = now() where id = $1', [id, d.decisao, u.id, d.comentario]);
      await tx.roda('update crm.pedido set situacao = $2 where id = $1', [alvo.pedido_id, d.decisao === 'aprovada' ? 'confirmado' : 'rascunho']);
      return { ok: true };
    });
  }

  /** Números da tela inicial, sempre no alcance de quem está vendo. */
  @Perfis('representante', 'gerente', 'diretora', 'administrador', 'atendimento', 'qualidade') @Get('inicio')
  inicio(@Eu() u: Usuario) {
    return como(u, async (tx) => ({
      numeros: await tx.um(`select coalesce(sum(total) filter (where situacao not in ('rascunho','em_aprovacao','cancelado') and data >= date_trunc('month', current_date)), 0) as vendas_mes,
          count(*) filter (where situacao not in ('rascunho','em_aprovacao','cancelado') and data >= date_trunc('month', current_date))::int as pedidos_mes,
          count(*) filter (where situacao in ('confirmado','em_preparacao','entregue_parcial'))::int as em_andamento,
          count(*) filter (where ${ATRASADO})::int as atrasados, count(*) filter (where situacao = 'em_aprovacao')::int as em_aprovacao, count(*) filter (where situacao = 'rascunho')::int as rascunhos from crm.pedido p`),
      contas: (await tx.um<{ n: number }>('select count(*)::int as n from crm.conta where ativa'))!.n,
      atrasados: await tx.todos(`select p.id, p.numero, c.nome_fantasia, p.data_prometida, p.total, p.situacao, current_date - p.data_prometida as dias from crm.pedido p join crm.conta c on c.id = p.conta_id where ${ATRASADO} order by p.data_prometida limit 8`),
      rascunhos: await tx.todos(`select p.id, p.numero, c.nome_fantasia, p.total, p.situacao, p.data from crm.pedido p join crm.conta c on c.id = p.conta_id where p.situacao in ('rascunho','em_aprovacao') order by p.criado_em desc limit 8`),
    }));
  }
}

/** Rascunho antigo não pode ser confirmado com preço vencido. Pedido vindo de proposta mantém o preço combinado. */
async function precosMudaram(tx: Tx, p: any) {
  if (p.proposta_id) return false;
  const itens = await tx.todos(`select artigo_id, cor_id, quantidade::text, preco is distinct from crm.preco_vigente(artigo_id) as mudou from crm.pedido_item where pedido_id = $1 order by ordem`, [p.id]);
  if (!itens.some((i) => i.mudou)) return false;
  await gravarItens(tx, 'pedido', p.id, itens as Itens);
  return true;
}
