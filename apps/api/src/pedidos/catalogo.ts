import { BadRequestException, Controller, Get, NotFoundException, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { como, type Usuario } from '../banco/banco.js';
import { Corpo, dia, diaOpcional, Id, opcional, positivo, texto, uuid } from '../comum/http.js';
import { Eu, Perfis, QualquerPerfil } from '../acesso/guarda.js';

const codigo = z.string({ error: 'Informe o código.' }).trim().toUpperCase().regex(/^[A-Z0-9._-]{1,40}$/, 'Use letras, números, ponto, traço ou sublinhado.');
const Artigo = z.object({ codigo, nome: texto(2, 160), unidade: z.enum(['m', 'kg', 'pc'], { error: 'Escolha a unidade.' }), exige_lote: z.boolean().default(true), codigo_externo: opcional(60), ativo: z.boolean().default(true), cores: z.array(texto(2, 80)).min(1, 'Informe ao menos uma cor.').max(200) });
const Condicao = z.object({ nome: texto(2, 80) });
const Tabela = z.object({ nome: texto(2, 80), inicio: dia, fim: diaOpcional, itens: z.array(z.object({ artigo_id: uuid, preco: positivo(4) })).min(1, 'Informe o preço de ao menos um artigo.').max(5000) })
  .refine((t) => !t.fim || t.fim >= t.inicio, { path: ['fim'], message: 'O fim não pode ser antes do início.' });

@Controller()
export class CatalogoController {
  @QualquerPerfil() @Get('artigos')
  artigos(@Eu() u: Usuario) {
    return como(u, (tx) => tx.todos(`select a.*, case when crm.perfil_atual() in ('representante','gerente','diretora','administrador') then crm.preco_vigente(a.id) end as preco,
        coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome) order by c.nome) from crm.artigo_cor c where c.artigo_id = a.id and c.ativa), '[]') as cores
      from crm.artigo a order by a.ativo desc, a.nome`));
  }

  @Perfis('administrador', 'diretora') @Post('artigos')
  criar(@Eu() u: Usuario, @Corpo(Artigo) d: z.infer<typeof Artigo>) {
    return como(u, async (tx) => {
      const a = await tx.um<{ id: string }>('insert into crm.artigo (codigo, nome, unidade, exige_lote, codigo_externo, ativo) values ($1,$2,$3,$4,$5,$6) returning id', [d.codigo, d.nome, d.unidade, d.exige_lote, d.codigo_externo, d.ativo]);
      await tx.roda('insert into crm.artigo_cor (artigo_id, nome) select distinct $1::uuid, unnest($2::text[])', [a!.id, d.cores]);
      return a;
    });
  }

  @Perfis('administrador', 'diretora') @Put('artigos/:id')
  editar(@Eu() u: Usuario, @Id() id: string, @Corpo(Artigo) d: z.infer<typeof Artigo>) {
    return como(u, async (tx) => {
      const atual = await tx.um<{ unidade: string; usado: boolean }>('select unidade, exists(select 1 from crm.pedido_item where artigo_id = a.id) as usado from crm.artigo a where id = $1 for update', [id]);
      if (!atual) throw new NotFoundException();
      if (atual.usado && atual.unidade !== d.unidade) throw new BadRequestException({ mensagem: 'Este artigo já tem pedidos, e a unidade não pode mudar.' });
      await tx.roda('update crm.artigo set codigo=$2, nome=$3, unidade=$4, exige_lote=$5, codigo_externo=$6, ativo=$7 where id=$1', [id, d.codigo, d.nome, d.unidade, d.exige_lote, d.codigo_externo, d.ativo]);
      await tx.roda('update crm.artigo_cor set ativa = false where artigo_id = $1 and ativa and nome <> all($2::text[])', [id, d.cores]);
      await tx.roda('insert into crm.artigo_cor (artigo_id, nome) select distinct $1::uuid, unnest($2::text[]) on conflict (artigo_id, nome) do update set ativa = true where not artigo_cor.ativa', [id, d.cores]);
      return { ok: true };
    });
  }

  @QualquerPerfil() @Get('condicoes')
  condicoes(@Eu() u: Usuario) { return como(u, (tx) => tx.todos('select id, nome from crm.condicao_pagamento where ativa order by nome')); }

  @Perfis('administrador', 'diretora') @Post('condicoes')
  criarCondicao(@Eu() u: Usuario, @Corpo(Condicao) d: z.infer<typeof Condicao>) {
    return como(u, (tx) => tx.um('insert into crm.condicao_pagamento (nome) values ($1) returning id', [d.nome]));
  }

  @Perfis('administrador', 'diretora') @Get('tabelas')
  tabelas(@Eu() u: Usuario) {
    return como(u, (tx) => tx.todos(`select t.*, t.publicada and daterange(t.inicio, t.fim, '[]') @> current_date as vigente,
      (select count(*)::int from crm.tabela_preco_item where tabela_id = t.id) as itens from crm.tabela_preco t order by t.inicio desc, t.criado_em desc`));
  }

  @Perfis('administrador', 'diretora') @Get('tabelas/:id')
  tabela(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      const t = await tx.um('select * from crm.tabela_preco where id = $1', [id]);
      if (!t) throw new NotFoundException();
      return { ...t, itens: await tx.todos('select i.artigo_id, i.preco, a.codigo, a.nome, a.unidade from crm.tabela_preco_item i join crm.artigo a on a.id = i.artigo_id where i.tabela_id = $1 order by a.nome', [id]) };
    });
  }

  @Perfis('administrador', 'diretora') @Post('tabelas')
  criarTabela(@Eu() u: Usuario, @Corpo(Tabela) d: z.infer<typeof Tabela>) {
    return como(u, async (tx) => {
      const t = await tx.um<{ id: string }>('insert into crm.tabela_preco (nome, inicio, fim) values ($1,$2,$3) returning id', [d.nome, d.inicio, d.fim]);
      await tx.roda('insert into crm.tabela_preco_item (tabela_id, artigo_id, preco) select $1::uuid, * from unnest($2::uuid[], $3::numeric[])', [t!.id, d.itens.map((i) => i.artigo_id), d.itens.map((i) => i.preco)]);
      return t;
    });
  }

  @Perfis('administrador', 'diretora') @Put('tabelas/:id')
  editarTabela(@Eu() u: Usuario, @Id() id: string, @Corpo(Tabela) d: z.infer<typeof Tabela>) {
    return como(u, async (tx) => {
      const n = await tx.roda('update crm.tabela_preco set nome=$2, inicio=$3, fim=$4 where id=$1 and not publicada', [id, d.nome, d.inicio, d.fim]);
      if (!n) throw new BadRequestException({ mensagem: 'Tabela publicada não muda. Crie uma nova tabela com a nova vigência.' });
      await tx.roda('delete from crm.tabela_preco_item where tabela_id = $1', [id]);
      await tx.roda('insert into crm.tabela_preco_item (tabela_id, artigo_id, preco) select $1::uuid, * from unnest($2::uuid[], $3::numeric[])', [id, d.itens.map((i) => i.artigo_id), d.itens.map((i) => i.preco)]);
      return { ok: true };
    });
  }

  /** Publicar encerra, na véspera, a tabela sem data de fim que estava valendo. */
  @Perfis('administrador', 'diretora') @Post('tabelas/:id/publicar')
  publicar(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      const t = await tx.um<{ inicio: string; passada: boolean }>('select inicio, inicio < current_date as passada from crm.tabela_preco where id = $1 and not publicada for update', [id]);
      if (!t) throw new NotFoundException();
      if (t.passada) throw new BadRequestException({ mensagem: 'A vigência precisa começar hoje ou depois.' });
      await tx.roda('update crm.tabela_preco set fim = $1::date - 1 where publicada and fim is null and inicio < $1::date', [t.inicio]);
      await tx.roda('update crm.tabela_preco set publicada = true where id = $1', [id]);
      return { ok: true };
    });
  }
}
