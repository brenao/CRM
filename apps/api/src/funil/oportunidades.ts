import { ConflictException, Controller, Get, NotFoundException, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { Eu, Perfis } from '../acesso/guarda.js';
import { como, type Tx, type Usuario } from '../banco/banco.js';
import { Consulta, Corpo, decimal, dia, Id, opcional, texto, uuid, uuidOpcional } from '../comum/http.js';

const MOTIVOS = ['preco', 'prazo', 'qualidade', 'estoque', 'credito', 'concorrente', 'colecao_cancelada', 'reclamacao'] as const;
const Base = z.object({ titulo: texto(3, 140), contato_id: uuidOpcional, valor: decimal(2, 11), previsao: dia, colecao: opcional(80), concorrente: opcional(120), caso_id: uuidOpcional, proposta_id: uuidOpcional });
const Nova = Base.extend({ conta_id: uuid });
const Edita = Base.extend({ versao: z.number().int() });
const Etapa = z.object({ para: z.enum(['necessidade', 'amostra', 'proposta', 'negociacao', 'ganha', 'perdida']), motivo: z.union([z.literal(''), z.enum(MOTIVOS)]).nullish().transform((v) => v || null), detalhe: opcional(500) })
  .refine((d) => d.para !== 'perdida' || d.motivo, { path: ['motivo'], message: 'Escolha o motivo da perda.' });
const Filtro = z.object({ representante: uuidOpcional, regiao: uuidOpcional, conta: uuidOpcional });

async function travar(tx: Tx, id: string, versao?: number) {
  const o = await tx.um('select * from crm.oportunidade where id = $1 for update', [id]);
  if (!o) throw new NotFoundException();
  if (versao !== undefined && o.versao !== versao) throw new ConflictException({ mensagem: 'Outra pessoa alterou esta oportunidade. Atualize a página antes de salvar.' });
  return o;
}

@Perfis('representante', 'gerente', 'diretora')
@Controller('oportunidades')
export class OportunidadesController {
  @Get()
  funil(@Eu() u: Usuario, @Consulta(Filtro) f: z.infer<typeof Filtro>) {
    const p = [f.representante, f.regiao, f.conta], onde = '($1::uuid is null or o.representante_id = $1) and ($2::uuid is null or o.regiao_id = $2) and ($3::uuid is null or o.conta_id = $3)', aberta = `o.etapa not in ('ganha','perdida')`;
    return como(u, async (tx) => ({
      etapas: await tx.todos(`select o.etapa, count(*)::int as n, sum(o.valor) as valor from crm.oportunidade o where ${onde} and (${aberta} or o.encerrada_em > now() - interval '90 days') group by 1`, p),
      itens: await tx.todos(`select o.id, o.numero, o.titulo, o.etapa, o.valor, o.previsao, o.previsao < current_date and ${aberta} as atrasada, o.motivo, o.encerrada_em, c.nome_fantasia, o.conta_id, crm.nome_usuario(o.representante_id) as representante
        from crm.oportunidade o join crm.conta c on c.id = o.conta_id where ${onde} and (${aberta} or o.encerrada_em > now() - interval '90 days') order by o.previsao, o.numero limit 300`, p),
      // Soma do que está aberto, sem peso inventado por etapa.
      previsao: await tx.todos(`select to_char(greatest(o.previsao, current_date), 'YYYY-MM') as mes, crm.nome_usuario(o.representante_id) as representante, count(*)::int as n, sum(o.valor) as valor, coalesce(sum(o.valor) filter (where o.etapa = 'negociacao'), 0) as negociacao from crm.oportunidade o where ${onde} and ${aberta} group by 1, 2 order by 1, 4 desc`, p),
      perdas: await tx.todos(`select o.motivo, count(*)::int as n, sum(o.valor) as valor from crm.oportunidade o where ${onde} and o.etapa = 'perdida' and o.encerrada_em > now() - interval '12 months' group by 1 order by 3 desc`, p),
    }));
  }
  @Post()
  criar(@Eu() u: Usuario, @Corpo(Nova) d: z.infer<typeof Nova>) {
    return como(u, async (tx) => {
      const r = await tx.um(`insert into crm.oportunidade (titulo, conta_id, contato_id, valor, previsao, colecao, concorrente, caso_id, proposta_id, representante_id, regiao_id) select $1, c.id, $3, $4, $5, $6, $7, $8, $9, c.representante_id, c.regiao_id from crm.conta c where c.id = $2 and c.ativa returning id`,
        [d.titulo, d.conta_id, d.contato_id, d.valor, d.previsao, d.colecao, d.concorrente, d.caso_id, d.proposta_id]);
      if (!r) throw new NotFoundException();
      return r;
    });
  }
  @Get(':id')
  ver(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      const o = await tx.um(`select o.*, c.nome_fantasia, c.cidade, c.uf, k.nome as contato, crm.nome_usuario(o.representante_id) as representante, crm.nome_regiao(o.regiao_id) as regiao, l.empresa as lead, z.protocolo as caso, p.numero as proposta_numero, p.situacao as proposta_situacao
        from crm.oportunidade o join crm.conta c on c.id = o.conta_id left join crm.contato k on k.id = o.contato_id left join crm.lead l on l.id = o.lead_id left join crm.caso z on z.id = o.caso_id left join crm.proposta p on p.id = o.proposta_id where o.id = $1`, [id]);
      if (!o) throw new NotFoundException();
      o.eventos = await tx.todos('select de, para, texto, crm.nome_usuario(autor_id) as autor, em from crm.oportunidade_evento where oportunidade_id = $1 order by id desc', [id]);
      o.propostas = await tx.todos(`select p.id, p.numero, p.total from crm.proposta p where p.conta_id = $1 and p.situacao in ('rascunho','enviada') and not exists (select 1 from crm.oportunidade x where x.proposta_id = p.id and x.id <> $2) order by p.numero desc limit 20`, [o.conta_id, id]);
      o.casos = await tx.todos(`select id, protocolo, titulo from crm.caso where conta_id = $1 and situacao not in ('unido','cancelado') order by criado_em desc limit 20`, [o.conta_id]);
      o.contatos = await tx.todos('select id, nome from crm.contato where conta_id = $1 and anonimizado_em is null order by nome', [o.conta_id]);
      return o;
    });
  }
  @Put(':id')
  editar(@Eu() u: Usuario, @Id() id: string, @Corpo(Edita) d: z.infer<typeof Edita>) {
    return como(u, async (tx) => {
      await travar(tx, id, d.versao);
      await tx.roda('update crm.oportunidade set titulo=$2, contato_id=$3, valor=$4, previsao=$5, colecao=$6, concorrente=$7, caso_id=$8, proposta_id=$9 where id=$1', [id, d.titulo, d.contato_id, d.valor, d.previsao, d.colecao, d.concorrente, d.caso_id, d.proposta_id]);
      return { ok: true };
    });
  }
  @Post(':id/etapa')
  etapa(@Eu() u: Usuario, @Id() id: string, @Corpo(Etapa) d: z.infer<typeof Etapa>) {
    return como(u, async (tx) => {
      await travar(tx, id); await tx.motivo(d.detalhe);
      await tx.roda('update crm.oportunidade set etapa=$2, motivo=$3, motivo_detalhe=$4 where id=$1', [id, d.para, d.para === 'perdida' ? d.motivo : null, d.para === 'perdida' ? d.detalhe : null]);
      return { ok: true };
    });
  }
}
