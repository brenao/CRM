import { BadRequestException, ConflictException, Controller, Get, NotFoundException, Post } from '@nestjs/common';
import { z } from 'zod';
import { como, type Usuario } from '../banco/banco.js';
import { Consulta, Corpo, dia, Id, opcional, pagina, positivo, texto, uuid } from '../comum/http.js';
import { Eu, Perfis } from '../acesso/guarda.js';
import { escaparLike } from '../contas/contas.js';
import { travar } from './pedidos.js';

export const codigoLote = z.string({ error: 'Informe o lote.' }).trim().toUpperCase().regex(/^[A-Z0-9._/-]{1,40}$/, 'Use letras, números, ponto, traço ou barra.');
const Entrega = z.object({
  data: dia, nota_fiscal: texto(1, 60), chave: z.uuid().optional(),
  itens: z.array(z.object({ pedido_item_id: uuid, quantidade: positivo(3), lotes: z.array(z.object({ codigo: codigoLote, quantidade: positivo(3) })).max(100).default([]) })).min(1, 'Informe a quantidade de ao menos um item.').max(200),
});
const Encerrar = z.object({ motivo: texto(3, 500) });
const Ajuste = z.object({
  tipo: z.enum(['quantidade', 'valor', 'nota', 'lote', 'outro'], { error: 'Escolha o tipo.' }), descricao: texto(3, 500), motivo: texto(3, 500),
  valor: z.union([z.literal(''), z.string().trim().regex(/^-?\d{1,11}(\.\d{1,2})?$/, 'Informe um valor válido.')]).nullish().transform((v) => v || null),
});
const Aviso = z.object({ conta_id: uuid, forma: z.enum(['email', 'telefone', 'whatsapp', 'visita'], { error: 'Escolha como avisou.' }), observacao: opcional(500) });
const Filtro = z.object({ q: z.string().trim().max(60).default(''), pagina });

@Controller()
export class EntregasController {
  @Perfis('representante', 'gerente', 'diretora') @Post('pedidos/:id/entregas')
  entregar(@Eu() u: Usuario, @Id() id: string, @Corpo(Entrega) d: z.infer<typeof Entrega>) {
    return como(u, async (tx) => {
      const p = await travar(tx, id);
      if (d.chave) {
        const ja = await tx.um('select pedido_id from crm.entrega where chave = $1', [d.chave]);
        if (ja) return { situacao: p.situacao };
      }
      if (!['confirmado', 'em_preparacao', 'entregue_parcial'].includes(p.situacao)) throw new BadRequestException({ mensagem: 'Só pedido confirmado recebe entrega.' });
      const itens = new Map((await tx.todos('select id, artigo_id, cor_id from crm.pedido_item where pedido_id = $1', [id])).map((i) => [i.id, i]));
      const e = await tx.um<{ id: string }>(`insert into crm.entrega (pedido_id, sequencia, data, nota_fiscal, chave) values ($1, (select coalesce(max(sequencia), 0) + 1 from crm.entrega where pedido_id = $1), $2, $3, $4) returning id`, [id, d.data, d.nota_fiscal, d.chave ?? null]);
      for (const i of d.itens) {
        const item = itens.get(i.pedido_item_id);
        if (!item) throw new BadRequestException({ mensagem: 'Um dos itens não é deste pedido.' });
        const ei = await tx.um<{ id: string }>('insert into crm.entrega_item (entrega_id, pedido_id, pedido_item_id, quantidade) values ($1,$2,$3,$4) returning id', [e!.id, id, i.pedido_item_id, i.quantidade]);
        for (const l of i.lotes) {
          const lote = await tx.um<{ id: string }>('select crm.lote_obter($1, $2, $3) as id', [item.artigo_id, item.cor_id, l.codigo]);
          await tx.roda('insert into crm.entrega_item_lote (entrega_item_id, lote_id, quantidade) values ($1,$2,$3)', [ei!.id, lote!.id, l.quantidade]);
        }
      }
      await tx.roda('set constraints all immediate');
      const falta = await tx.um('select 1 from crm.pedido_item i where i.pedido_id = $1 and coalesce((select sum(quantidade) from crm.entrega_item e where e.pedido_item_id = i.id), 0) < i.quantidade limit 1', [id]);
      const nova = falta ? 'entregue_parcial' : 'entregue';
      if (nova !== p.situacao) await tx.roda('update crm.pedido set situacao = $2 where id = $1', [id, nova]);
      return { situacao: nova };
    });
  }

  /** O cliente aceitou receber menos: fecha o pedido e guarda o motivo. */
  @Perfis('gerente', 'diretora') @Post('pedidos/:id/encerrar-saldo')
  encerrar(@Eu() u: Usuario, @Id() id: string, @Corpo(Encerrar) d: z.infer<typeof Encerrar>) {
    return como(u, async (tx) => {
      const p = await travar(tx, id);
      if (p.situacao !== 'entregue_parcial') throw new BadRequestException({ mensagem: 'Só pedido entregue em parte tem saldo a encerrar.' });
      await tx.motivo(`Saldo encerrado: ${d.motivo}`);
      await tx.roda(`update crm.pedido set situacao = 'entregue' where id = $1`, [id]);
      return { ok: true };
    });
  }

  @Perfis('gerente', 'diretora') @Post('pedidos/:id/ajustes')
  ajustar(@Eu() u: Usuario, @Id() id: string, @Corpo(Ajuste) d: z.infer<typeof Ajuste>) {
    return como(u, async (tx) => {
      const p = await tx.um('select situacao from crm.pedido where id = $1', [id]);
      if (!p) throw new NotFoundException();
      if (p.situacao !== 'entregue') throw new ConflictException({ mensagem: 'O ajuste é só para pedido entregue.' });
      await tx.roda('insert into crm.pedido_ajuste (pedido_id, tipo, descricao, valor, motivo) values ($1,$2,$3,$4,$5)', [id, d.tipo, d.descricao, d.valor, d.motivo]);
      return { ok: true };
    });
  }

  @Perfis('representante', 'gerente', 'diretora', 'atendimento', 'qualidade') @Get('lotes')
  lotes(@Eu() u: Usuario, @Consulta(Filtro) f: z.infer<typeof Filtro>) {
    return como(u, async (tx) => {
      const p = [f.q ? `%${escaparLike(f.q)}%` : null];
      const onde = `from crm.lote l join crm.artigo a on a.id = l.artigo_id join crm.artigo_cor c on c.id = l.cor_id where ($1::text is null or l.codigo ilike $1 or a.nome ilike $1)`;
      return {
        total: (await tx.um<{ n: number }>(`select count(*)::int as n ${onde}`, p))!.n, por_pagina: 25,
        itens: await tx.todos(`select l.id, l.codigo, a.nome as artigo, a.unidade, c.nome as cor, l.criado_em,
            (select coalesce(sum(x.quantidade), 0) from crm.entrega_item_lote x where x.lote_id = l.id) as quantidade,
            (select count(distinct p.conta_id)::int from crm.entrega_item_lote x join crm.entrega_item i on i.id = x.entrega_item_id join crm.pedido p on p.id = i.pedido_id where x.lote_id = l.id) as clientes
          ${onde} order by l.criado_em desc, l.codigo limit 25 offset $2`, [...p, (f.pagina - 1) * 25]),
      };
    });
  }

  @Perfis('representante', 'gerente', 'diretora', 'atendimento', 'qualidade') @Get('lotes/:id')
  lote(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      const l = await tx.um('select l.id, l.codigo, a.nome as artigo, a.unidade, c.nome as cor from crm.lote l join crm.artigo a on a.id = l.artigo_id join crm.artigo_cor c on c.id = l.cor_id where l.id = $1', [id]);
      if (!l) throw new NotFoundException();
      l.entregas = await tx.todos(`select p.id as pedido_id, p.numero, k.id as conta_id, k.nome_fantasia, k.cidade, k.uf, crm.nome_usuario(k.representante_id) as representante, e.data, e.nota_fiscal, x.quantidade
        from crm.entrega_item_lote x join crm.entrega_item i on i.id = x.entrega_item_id join crm.entrega e on e.id = i.entrega_id join crm.pedido p on p.id = i.pedido_id join crm.conta k on k.id = p.conta_id where x.lote_id = $1 order by e.data desc`, [id]);
      l.clientes = await tx.todos(`select k.id, k.nome_fantasia, k.cidade, k.uf, crm.nome_usuario(k.representante_id) as representante, sum(x.quantidade) as quantidade, max(e.data) as ultima, a.em as avisado_em, a.forma, a.observacao, crm.nome_usuario(a.autor_id) as avisado_por,
          (select count(*)::int from crm.caso z where z.lote_id = $1 and z.conta_id = k.id and z.situacao not in ('unido','cancelado')) as casos
        from crm.entrega_item_lote x join crm.entrega_item i on i.id = x.entrega_item_id join crm.entrega e on e.id = i.entrega_id join crm.pedido p on p.id = i.pedido_id join crm.conta k on k.id = p.conta_id left join crm.lote_aviso a on a.lote_id = $1 and a.conta_id = k.id
        where x.lote_id = $1 group by k.id, a.em, a.forma, a.observacao, a.autor_id order by a.em is not null, k.nome_fantasia`, [id]);
      l.casos = await tx.todos(`select z.id, z.protocolo, z.titulo, z.situacao, z.eh_principal, z.criado_em, coalesce(k.nome_fantasia, case when z.eh_principal then 'Caso principal' else 'Consumidor' end) as cliente, r.nome as causa_raiz
        from crm.caso z left join crm.conta k on k.id = z.conta_id left join crm.causa_raiz r on r.id = z.causa_raiz_id where z.lote_id = $1 and z.situacao <> 'cancelado' order by z.eh_principal desc, z.criado_em desc`, [id]);
      return l;
    });
  }

  @Perfis('atendimento', 'diretora', 'gerente', 'representante') @Post('lotes/:id/avisos')
  avisar(@Eu() u: Usuario, @Id() id: string, @Corpo(Aviso) d: z.infer<typeof Aviso>) {
    return como(u, async (tx) => {
      if (!(await tx.um('select 1 from crm.entrega_item_lote x join crm.entrega_item i on i.id = x.entrega_item_id join crm.pedido p on p.id = i.pedido_id where x.lote_id = $1 and p.conta_id = $2 limit 1', [id, d.conta_id]))) throw new NotFoundException();
      const n = await tx.roda('insert into crm.lote_aviso (lote_id, conta_id, forma, observacao) values ($1,$2,$3,$4) on conflict do nothing', [id, d.conta_id, d.forma, d.observacao]);
      if (!n) throw new ConflictException({ mensagem: 'Este cliente já foi avisado.' });
      return { ok: true };
    });
  }
}
