import { ConflictException, Controller, Get, NotFoundException, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { como, type Usuario } from '../banco/banco.js';
import { Consulta, Corpo, Id, opcional, pagina, texto, uf, uuid, uuidOpcional } from '../comum/http.js';
import { Eu, Perfis, QualquerPerfil } from '../acesso/guarda.js';
import { cnpjValido, limparCnpj } from './cnpj.js';

export const SEGMENTOS = ['praia', 'intima', 'esportiva', 'outro'] as const;
export const TIPOS = ['confeccao', 'marca', 'lojista'] as const;
const Conta = z.object({
  cnpj: z.string({ error: 'Informe o CNPJ.' }).transform(limparCnpj).refine(cnpjValido, 'CNPJ inválido. Confira os números e letras.'),
  razao_social: texto(2, 200), nome_fantasia: texto(2, 200), tipo: z.enum(TIPOS, { error: 'Escolha o tipo.' }),
  segmentos: z.array(z.enum(SEGMENTOS)).min(1, 'Escolha ao menos um segmento.').transform((v) => [...new Set(v)]),
  uf, cidade: texto(2, 120), matriz_id: uuidOpcional, representante_id: uuidOpcional, codigo_externo: opcional(60), observacao: opcional(2000),
});
const EditaConta = Conta.omit({ representante_id: true }).extend({ versao: z.number().int(), ativa: z.boolean().default(true) });
const Filtro = z.object({ q: z.string().trim().max(100).default(''), uf: uf.or(z.literal('')).optional(), segmento: z.enum(SEGMENTOS).or(z.literal('')).optional(), representante: uuid.or(z.literal('')).optional(), situacao: z.enum(['ativa', 'inativa']).default('ativa'), pagina });
const Busca = z.object({ q: z.string().trim().max(100).default('') });
const POR_PAGINA = 25;
export const escaparLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');

@Controller('contas')
export class ContasController {
  @QualquerPerfil() @Get()
  lista(@Eu() u: Usuario, @Consulta(Filtro) f: z.infer<typeof Filtro>) {
    return como(u, async (tx) => {
      const termo = f.q ? `%${escaparLike(f.q)}%` : null;
      const cnpj = f.q && /^[\dA-Za-z./-]+$/.test(f.q) && limparCnpj(f.q).length >= 3 ? `%${limparCnpj(f.q).toLowerCase()}%` : null;
      const p = [termo, cnpj, f.uf || null, f.segmento || null, f.representante || null, f.situacao === 'ativa'];
      const onde = `where ($1::text is null or c.busca like crm.normaliza($1) or ($2::text is not null and c.busca like $2)) and ($3::text is null or c.uf = $3)
        and ($4::text is null or $4 = any(c.segmentos)) and ($5::uuid is null or c.representante_id = $5) and c.ativa = $6`;
      return {
        total: (await tx.um<{ n: number }>(`select count(*)::int as n from crm.conta c ${onde}`, p))!.n, por_pagina: POR_PAGINA,
        itens: await tx.todos(`select c.id, c.cnpj, c.nome_fantasia, c.razao_social, c.cidade, c.uf, c.segmentos, c.tipo, crm.nome_usuario(c.representante_id) as representante,
            crm.nome_regiao(c.regiao_id) as regiao, (select max(data) from crm.pedido p where p.conta_id = c.id and p.situacao not in ('rascunho','em_aprovacao','cancelado')) as ultimo_pedido, crm.tem_critico(c.id) as critico
          from crm.conta c ${onde} order by c.nome_fantasia, c.id limit ${POR_PAGINA} offset $7`, [...p, (f.pagina - 1) * POR_PAGINA]),
      };
    });
  }

  /** Lista curta para os campos de escolha. */
  @Perfis('representante', 'gerente', 'diretora') @Get('busca')
  busca(@Eu() u: Usuario, @Consulta(Busca) f: z.infer<typeof Busca>) {
    return como(u, (tx) => tx.todos(`select id, nome_fantasia, cidade, uf, cnpj, matriz_id from crm.conta where ativa and busca like crm.normaliza($1) order by nome_fantasia limit 20`, [`%${escaparLike(f.q)}%`]));
  }

  @Perfis('representante', 'gerente', 'diretora') @Post()
  criar(@Eu() u: Usuario, @Corpo(Conta) d: z.infer<typeof Conta>) {
    const rep = u.perfil === 'representante' ? u.id : d.representante_id;
    if (!rep) throw new ConflictException({ mensagem: 'Confira os campos destacados.', campos: { representante_id: 'Escolha o representante.' } });
    return como(u, (tx) => tx.um(`insert into crm.conta (cnpj, razao_social, nome_fantasia, tipo, segmentos, uf, cidade, matriz_id, representante_id, codigo_externo, observacao)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`, [d.cnpj, d.razao_social, d.nome_fantasia, d.tipo, d.segmentos, d.uf, d.cidade, d.matriz_id, rep, d.codigo_externo, d.observacao]));
  }

  @QualquerPerfil() @Get(':id')
  ver(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      const conta = await tx.um(`select c.*, crm.nome_usuario(c.representante_id) as representante, crm.nome_regiao(c.regiao_id) as regiao, crm.nome_usuario(r.gerente_id) as gerente, crm.tem_critico(c.id) as critico,
          m.nome_fantasia as matriz from crm.conta c left join crm.regiao r on r.id = c.regiao_id left join crm.conta m on m.id = c.matriz_id where c.id = $1`, [id]);
      if (!conta) throw new NotFoundException();
      delete conta.busca;
      const raiz = conta.matriz_id ?? conta.id;
      return {
        conta,
        carteira: await tx.todos('select crm.nome_usuario(representante_id) as representante, crm.nome_regiao(regiao_id) as regiao, inicio, fim, motivo, crm.nome_usuario(autor_id) as autor from crm.carteira where conta_id = $1 order by id desc', [id]),
        // Soma só as contas que a pessoa pode ver: o filtro por linha do banco vale também aqui.
        grupo: await tx.todos(`select c.id, c.nome_fantasia, c.cidade, c.uf, c.matriz_id is null as matriz,
            coalesce(sum(p.total) filter (where p.situacao not in ('rascunho','em_aprovacao','cancelado') and p.data > current_date - interval '12 months'), 0) as compras_12m
          from crm.conta c left join crm.pedido p on p.conta_id = c.id where c.id = $1 or c.matriz_id = $1 group by c.id order by matriz desc, c.nome_fantasia`, [raiz]),
        resumo: await tx.um(`select coalesce(sum(total) filter (where data > current_date - interval '12 months'), 0) as compras_12m, count(*) filter (where data > current_date - interval '12 months')::int as pedidos_12m,
            max(data) as ultimo_pedido, count(*) filter (where situacao not in ('entregue') and data_prometida < current_date)::int as atrasados
          from crm.pedido where conta_id = $1 and situacao not in ('rascunho','em_aprovacao','cancelado')`, [id]),
      };
    });
  }

  @Perfis('representante', 'gerente', 'diretora') @Put(':id')
  editar(@Eu() u: Usuario, @Id() id: string, @Corpo(EditaConta) d: z.infer<typeof EditaConta>) {
    return como(u, async (tx) => {
      const atual = await tx.um<{ versao: number }>('select versao from crm.conta where id = $1 for update', [id]);
      if (!atual) throw new NotFoundException();
      if (atual.versao !== d.versao) throw new ConflictException({ mensagem: 'Outra pessoa alterou esta conta. Atualize a página antes de salvar.' });
      await tx.roda(`update crm.conta set cnpj=$2, razao_social=$3, nome_fantasia=$4, tipo=$5, segmentos=$6, uf=$7, cidade=$8, matriz_id=$9, codigo_externo=$10, observacao=$11, ativa=$12 where id=$1`,
        [id, d.cnpj, d.razao_social, d.nome_fantasia, d.tipo, d.segmentos, d.uf, d.cidade, d.matriz_id, d.codigo_externo, d.observacao, d.ativa]);
      return { ok: true };
    });
  }
}
