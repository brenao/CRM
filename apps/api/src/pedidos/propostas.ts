import { BadRequestException, ConflictException, Controller, Get, NotFoundException, Post, Put, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { como, type Tx, type Usuario } from '../banco/banco.js';
import { Consulta, Corpo, dia, Id, opcional, pagina, percentual, texto, uuid, uuidOpcional } from '../comum/http.js';
import { Eu, Perfis } from '../acesso/guarda.js';
import { escaparLike } from '../contas/contas.js';
import { contaParaVenda, gravarItens, Itens, somar } from './itens.js';
import { pdfProposta } from './pdf.js';

const Proposta = z.object({ conta_id: uuid, contato_id: uuidOpcional, condicao_id: uuid, validade: dia, desconto_pct: percentual.default('0'), observacao: opcional(1000), itens: Itens, versao: z.number().int().optional() });
const Filtro = z.object({ q: z.string().trim().max(100).default(''), conta: uuid.optional(), situacao: z.enum(['rascunho', 'enviada', 'aceita', 'recusada', 'vencida']).or(z.literal('')).optional(), pagina });
const Motivo = z.object({ motivo: texto(3, 500) });
const SITUACAO = `case when p.situacao in ('rascunho','enviada') and p.validade < current_date then 'vencida' else p.situacao end`;

export async function lerProposta(tx: Tx, id: string) {
  const p = await tx.um(`select p.*, ${SITUACAO} as situacao, c.nome_fantasia, c.razao_social, c.cnpj, c.cidade, c.uf, k.nome as contato, cp.nome as condicao, crm.nome_usuario(p.representante_id) as representante,
      p.desconto_pct > crm.limite_desconto('representante') as desconto_acima, (select jsonb_build_object('id', x.id, 'numero', x.numero) from crm.pedido x where x.proposta_id = p.id) as pedido
    from crm.proposta p join crm.conta c on c.id = p.conta_id join crm.condicao_pagamento cp on cp.id = p.condicao_id left join crm.contato k on k.id = p.contato_id where p.id = $1`, [id]);
  if (!p) throw new NotFoundException();
  p.itens = await tx.todos(`select i.id, i.artigo_id, i.cor_id, i.quantidade, i.unidade, i.preco, i.total, a.codigo, a.nome as artigo, c.nome as cor
    from crm.proposta_item i join crm.artigo a on a.id = i.artigo_id join crm.artigo_cor c on c.id = i.cor_id where i.proposta_id = $1 order by i.ordem`, [id]);
  return p;
}

@Perfis('representante', 'gerente', 'diretora')
@Controller('propostas')
export class PropostasController {
  @Get()
  lista(@Eu() u: Usuario, @Consulta(Filtro) f: z.infer<typeof Filtro>) {
    return como(u, async (tx) => {
      const p = [f.q ? `%${escaparLike(f.q)}%` : null, f.conta ?? null, f.situacao || null];
      const onde = `from crm.proposta p join crm.conta c on c.id = p.conta_id where ($1::text is null or c.busca like crm.normaliza($1) or p.numero::text like $1) and ($2::uuid is null or p.conta_id = $2) and ($3::text is null or ${SITUACAO} = $3)`;
      return {
        total: (await tx.um<{ n: number }>(`select count(*)::int as n ${onde}`, p))!.n, por_pagina: 25,
        itens: await tx.todos(`select p.id, p.numero, p.criado_em, p.validade, p.total, p.desconto_pct, ${SITUACAO} as situacao, c.nome_fantasia, crm.nome_usuario(p.representante_id) as representante ${onde} order by p.numero desc limit 25 offset $4`, [...p, (f.pagina - 1) * 25]),
      };
    });
  }

  @Post()
  criar(@Eu() u: Usuario, @Corpo(Proposta) d: z.infer<typeof Proposta>) {
    return como(u, async (tx) => {
      await validade(tx, d.validade);
      const c = await contaParaVenda(tx, d.conta_id, d.contato_id);
      const p = await tx.um<{ id: string }>(`insert into crm.proposta (conta_id, contato_id, representante_id, regiao_id, condicao_id, validade, desconto_pct, observacao) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
        [d.conta_id, d.contato_id, c.representante_id, c.regiao_id, d.condicao_id, d.validade, d.desconto_pct, d.observacao]);
      await gravarItens(tx, 'proposta', p!.id, d.itens);
      return p;
    });
  }

  @Get(':id')
  ver(@Eu() u: Usuario, @Id() id: string) { return como(u, (tx) => lerProposta(tx, id)); }

  @Put(':id')
  editar(@Eu() u: Usuario, @Id() id: string, @Corpo(Proposta) d: z.infer<typeof Proposta>) {
    return como(u, async (tx) => {
      const a = await tx.um<{ versao: number; situacao: string }>('select versao, situacao from crm.proposta where id = $1 for update', [id]);
      if (!a) throw new NotFoundException();
      if (a.situacao !== 'rascunho') throw new BadRequestException({ mensagem: 'Só proposta em rascunho pode ser alterada.' });
      if (a.versao !== d.versao) throw new ConflictException({ mensagem: 'Outra pessoa alterou esta proposta. Atualize a página antes de salvar.' });
      await validade(tx, d.validade);
      const c = await contaParaVenda(tx, d.conta_id, d.contato_id);
      await tx.roda('update crm.proposta set conta_id=$2, contato_id=$3, representante_id=$4, regiao_id=$5, condicao_id=$6, validade=$7, desconto_pct=$8, observacao=$9 where id=$1',
        [id, d.conta_id, d.contato_id, c.representante_id, c.regiao_id, d.condicao_id, d.validade, d.desconto_pct, d.observacao]);
      await gravarItens(tx, 'proposta', id, d.itens);
      return { ok: true };
    });
  }

  @Post(':id/enviar')
  enviar(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      const n = await tx.roda(`update crm.proposta set situacao = 'enviada' where id = $1 and situacao = 'rascunho' and validade >= current_date`, [id]);
      if (!n) throw new BadRequestException({ mensagem: 'Só proposta em rascunho e dentro da validade pode ser enviada.' });
      return { ok: true };
    });
  }

  @Post(':id/recusar')
  recusar(@Eu() u: Usuario, @Id() id: string, @Corpo(Motivo) d: z.infer<typeof Motivo>) {
    return como(u, async (tx) => {
      const n = await tx.roda(`update crm.proposta set situacao = 'recusada', motivo_recusa = $2 where id = $1 and situacao = 'enviada'`, [id, d.motivo]);
      if (!n) throw new BadRequestException({ mensagem: 'Só proposta enviada pode ser marcada como recusada.' });
      return { ok: true };
    });
  }

  /** O cliente aceitou: o pedido nasce com os mesmos itens, preços e condições da proposta. */
  @Post(':id/pedido')
  converter(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      const p = await tx.um('select *, validade < current_date as vencida from crm.proposta where id = $1 for update', [id]);
      if (!p) throw new NotFoundException();
      if (p.situacao !== 'enviada') throw new BadRequestException({ mensagem: 'Só proposta enviada vira pedido.' });
      if (p.vencida) throw new BadRequestException({ mensagem: 'A proposta venceu. Crie outra com os preços de hoje.' });
      const c = await contaParaVenda(tx, p.conta_id, null);
      const ped = await tx.um<{ id: string }>(`insert into crm.pedido (conta_id, contato_id, representante_id, regiao_id, proposta_id, condicao_id, desconto_pct, observacao) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
        [p.conta_id, p.contato_id, c.representante_id, c.regiao_id, id, p.condicao_id, p.desconto_pct, p.observacao]);
      await tx.roda(`insert into crm.pedido_item (pedido_id, ordem, artigo_id, cor_id, quantidade, unidade, preco) select $2, ordem, artigo_id, cor_id, quantidade, unidade, preco from crm.proposta_item where proposta_id = $1`, [id, ped!.id]);
      await somar(tx, 'pedido', ped!.id);
      await tx.roda(`update crm.proposta set situacao = 'aceita' where id = $1`, [id]);
      return ped;
    });
  }

  @Get(':id/pdf')
  async pdf(@Eu() u: Usuario, @Id() id: string, @Res() res: Response) {
    const p = await como(u, (tx) => lerProposta(tx, id));
    const arquivo = await pdfProposta(p);
    res.setHeader('content-type', 'application/pdf');
    res.setHeader('content-disposition', `attachment; filename="proposta-${p.numero}.pdf"`);
    res.end(arquivo);
  }
}

async function validade(tx: Tx, d: string) {
  if (!(await tx.um<{ ok: boolean }>('select $1::date >= current_date as ok', [d]))!.ok) throw new BadRequestException({ mensagem: 'Confira os campos destacados.', campos: { validade: 'A validade precisa ser hoje ou depois.' } });
}
