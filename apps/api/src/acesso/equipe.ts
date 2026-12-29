import { BadRequestException, ConflictException, Controller, Get, NotFoundException, Patch, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { como, type Tx, type Usuario } from '../banco/banco.js';
import { Corpo, decimal, Id, percentual, texto, uf, uuid, uuidOpcional } from '../comum/http.js';
import { encerrarSessoes } from './acesso.js';
import { Eu, Perfis, QualquerPerfil } from './guarda.js';

const PERFIS = ['representante', 'gerente', 'diretora', 'atendimento', 'qualidade', 'marketing', 'administrador'] as const;
const meta = z.union([decimal(2, 11), z.literal('')]).nullish().transform((v) => v || null);
const Equipe = z.object({ regioes: z.array(uuid).max(20).default([]), ufs: z.array(uf).max(27).default([]) });
const NovoUsuario = Equipe.extend({ nome: texto(2, 120), email: z.email('Informe um e-mail válido.').max(200).transform((v) => v.toLowerCase()), perfil: z.enum(PERFIS, { error: 'Escolha o perfil.' }), meta_mensal: meta });
const EditaUsuario = Equipe.extend({ nome: texto(2, 120), perfil: z.enum(PERFIS), meta_mensal: meta, ativo: z.boolean(), substituto_id: uuidOpcional });
const Regiao = z.object({ nome: texto(2, 60), gerente_id: uuidOpcional, meta_mensal: meta, ativa: z.boolean().default(true), ufs: z.array(uf).min(1, 'Escolha ao menos um estado.').max(27) });
const Config = z.object({
  limite_representante: percentual, limite_gerente: percentual, tolerancia_entrega_pct: percentual,
  uf_em_uma_regiao: z.boolean(), representante_uma_regiao: z.boolean(), dias_validade_proposta: z.coerce.number().int().min(1).max(180),
}).refine((c) => Number(c.limite_representante) <= Number(c.limite_gerente), { path: ['limite_gerente'], message: 'O limite do gerente não pode ser menor que o do representante.' });
const Transferencia = z.object({ de: uuid, para: uuid, regiao_id: uuidOpcional, contas: z.array(uuid).max(5000).nullish(), motivo: texto(3, 300) });

async function ligarEquipe(tx: Tx, id: string, d: z.infer<typeof Equipe>) {
  await tx.roda('delete from crm.representante_regiao where representante_id = $1 and regiao_id <> all($2::uuid[])', [id, d.regioes]);
  await tx.roda('update crm.representante_regiao set principal = false where representante_id = $1 and principal', [id]);
  for (const [i, r] of d.regioes.entries()) {
    await tx.roda('insert into crm.representante_regiao (representante_id, regiao_id, principal) values ($1,$2,$3) on conflict (representante_id, regiao_id) do update set principal = excluded.principal', [id, r, i === 0]);
  }
  await tx.roda('delete from crm.representante_uf where representante_id = $1 and uf <> all($2::text[])', [id, d.ufs]);
  await tx.roda('insert into crm.representante_uf select $1, unnest($2::text[]) on conflict do nothing', [id, d.ufs]);
}

function conferePerfil(d: { perfil: string; regioes: string[]; ufs: string[] }) {
  if (d.perfil !== 'representante') { d.regioes = []; d.ufs = []; return; }
  if (!d.regioes.length) throw new BadRequestException({ mensagem: 'Confira os campos destacados.', campos: { regioes: 'Escolha a região do representante.' } });
  if (!d.ufs.length) throw new BadRequestException({ mensagem: 'Confira os campos destacados.', campos: { ufs: 'Escolha ao menos um estado.' } });
}

@Controller()
export class EquipeController {
  @Perfis('gerente', 'diretora', 'administrador') @Get('equipe')
  equipe(@Eu() u: Usuario) {
    return como(u, async (tx) => ({
      regioes: await tx.todos(`select r.id, r.nome, r.gerente_id, crm.nome_usuario(r.gerente_id) as gerente, r.meta_mensal, r.ativa,
          coalesce((select array_agg(uf::text order by uf::text) from crm.regiao_uf where regiao_id = r.id), '{}') as ufs,
          (select count(*)::int from crm.conta c where c.regiao_id = r.id and c.ativa) as contas,
          (select count(*)::int from crm.representante_regiao x where x.regiao_id = r.id) as representantes
        from crm.regiao r order by r.nome`),
      representantes: await tx.todos(`select u.id, u.nome, u.ativo, u.meta_mensal,
          coalesce((select array_agg(uf::text order by uf::text) from crm.representante_uf where representante_id = u.id), '{}') as ufs,
          (select string_agg(crm.nome_regiao(x.regiao_id), ', ' order by x.principal desc) from crm.representante_regiao x where x.representante_id = u.id) as regiao,
          (select coalesce(array_agg(x.regiao_id order by x.principal desc), '{}') from crm.representante_regiao x where x.representante_id = u.id) as regioes,
          (select count(*)::int from crm.conta c where c.representante_id = u.id and c.ativa) as contas,
          coalesce((select sum(p.total) from crm.pedido p where p.representante_id = u.id and p.situacao not in ('rascunho','em_aprovacao','cancelado') and p.data >= date_trunc('month', current_date)), 0) as vendas_mes
        from crm.usuario u where u.perfil = 'representante' order by u.ativo desc, u.nome`),
    }));
  }

  @Perfis('administrador') @Get('usuarios')
  usuarios(@Eu() u: Usuario) {
    return como(u, (tx) => tx.todos(`select u.id, u.nome, u.email, u.perfil, u.ativo, u.meta_mensal, u.substituto_id, u.auth_id is not null as com_senha,
        coalesce((select array_agg(uf::text order by uf::text) from crm.representante_uf where representante_id = u.id), '{}') as ufs,
        coalesce((select array_agg(x.regiao_id order by x.principal desc) from crm.representante_regiao x where x.representante_id = u.id), '{}') as regioes
      from crm.usuario u order by u.ativo desc, u.nome`));
  }

  @Perfis('administrador') @Post('usuarios')
  criar(@Eu() u: Usuario, @Corpo(NovoUsuario) d: z.infer<typeof NovoUsuario>) {
    conferePerfil(d);
    return como(u, async (tx) => {
      const r = await tx.um<{ id: string }>('insert into crm.usuario (nome, email, perfil, meta_mensal) values ($1,$2,$3,$4) returning id', [d.nome, d.email, d.perfil, d.meta_mensal]);
      if (d.perfil === 'representante') await ligarEquipe(tx, r!.id, d);
      return r;
    });
  }

  @Perfis('administrador') @Put('usuarios/:id')
  async editar(@Eu() u: Usuario, @Id() id: string, @Corpo(EditaUsuario) d: z.infer<typeof EditaUsuario>) {
    conferePerfil(d);
    if (id === u.id && (!d.ativo || d.perfil !== 'administrador')) throw new BadRequestException({ mensagem: 'Você não pode tirar o próprio acesso de administrador.' });
    const antes = await como(u, async (tx) => {
      const a = await tx.um<{ auth_id: string | null; perfil: string; ativo: boolean }>('select auth_id, perfil, ativo from crm.usuario where id = $1 for update', [id]);
      if (!a) throw new NotFoundException();
      await tx.roda('update crm.usuario set nome=$2, perfil=$3, meta_mensal=$4, ativo=$5, substituto_id=$6 where id=$1', [id, d.nome, d.perfil, d.meta_mensal, d.ativo, d.substituto_id]);
      if (d.perfil === 'representante') await ligarEquipe(tx, id, d);
      else await tx.roda('delete from crm.representante_regiao where representante_id = $1', [id]);
      return a;
    });
    // Mudança de perfil ou desativação vale na hora, em todos os aparelhos.
    if (antes.auth_id && (!d.ativo || antes.perfil !== d.perfil)) await encerrarSessoes(antes.auth_id);
    return { ok: true };
  }

  @Perfis('administrador', 'diretora') @Post('regioes')
  criarRegiao(@Eu() u: Usuario, @Corpo(Regiao) d: z.infer<typeof Regiao>) {
    return como(u, async (tx) => {
      const r = await tx.um<{ id: string }>('insert into crm.regiao (nome, gerente_id, meta_mensal, ativa) values ($1,$2,$3,$4) returning id', [d.nome, d.gerente_id, d.meta_mensal, d.ativa]);
      await tx.roda('insert into crm.regiao_uf select $1, unnest($2::text[])', [r!.id, d.ufs]);
      return r;
    });
  }

  @Perfis('administrador', 'diretora') @Put('regioes/:id')
  editarRegiao(@Eu() u: Usuario, @Id() id: string, @Corpo(Regiao) d: z.infer<typeof Regiao>) {
    return como(u, async (tx) => {
      const n = await tx.roda('update crm.regiao set nome=$2, gerente_id=$3, meta_mensal=$4, ativa=$5 where id=$1', [id, d.nome, d.gerente_id, d.meta_mensal, d.ativa]);
      if (!n) throw new NotFoundException();
      await tx.roda('delete from crm.regiao_uf where regiao_id = $1 and uf <> all($2::text[])', [id, d.ufs]);
      await tx.roda('insert into crm.regiao_uf select $1, unnest($2::text[]) on conflict do nothing', [id, d.ufs]);
      return { ok: true };
    });
  }

  @Perfis('administrador', 'diretora') @Get('gerentes')
  gerentes(@Eu() u: Usuario) {
    return como(u, (tx) => tx.todos(`select id, nome from crm.usuario where perfil = 'gerente' and ativo order by nome`));
  }

  @QualquerPerfil() @Get('configuracao')
  configuracao(@Eu() u: Usuario) { return como(u, (tx) => tx.um('select * from crm.configuracao')); }

  @Perfis('administrador', 'diretora') @Patch('configuracao')
  configurar(@Eu() u: Usuario, @Corpo(Config) d: z.infer<typeof Config>) {
    return como(u, async (tx) => {
      await tx.roda('update crm.configuracao set limite_representante=$1, limite_gerente=$2, tolerancia_entrega_pct=$3, uf_em_uma_regiao=$4, representante_uma_regiao=$5, dias_validade_proposta=$6',
        [d.limite_representante, d.limite_gerente, d.tolerancia_entrega_pct, d.uf_em_uma_regiao, d.representante_uma_regiao, d.dias_validade_proposta]);
      return { ok: true };
    });
  }

  /** Em bloco: ou todas as contas mudam, ou nenhuma. O gerente só alcança representantes da própria região. */
  @Perfis('gerente', 'diretora', 'administrador') @Post('transferencias')
  transferir(@Eu() u: Usuario, @Corpo(Transferencia) d: z.infer<typeof Transferencia>) {
    if (d.de === d.para) throw new BadRequestException({ mensagem: 'Escolha representantes diferentes.' });
    return como(u, async (tx) => {
      const nomes = await tx.todos<{ id: string }>(`select id from crm.usuario where id = any($1::uuid[]) and perfil = 'representante'`, [[d.de, d.para]]);
      if (nomes.length !== 2) throw new NotFoundException({ mensagem: 'Escolha representantes que você gerencia.' });
      await tx.motivo(d.motivo);
      const n = await tx.roda(`update crm.conta set representante_id = $2, regiao_id = coalesce($3::uuid,
            (select rr.regiao_id from crm.representante_regiao rr left join crm.regiao_uf x on x.regiao_id = rr.regiao_id and x.uf = conta.uf
             where rr.representante_id = $2 order by (x.uf is not null) desc, rr.principal desc limit 1))
          where representante_id = $1 and ativa and ($4::uuid[] is null or id = any($4))`, [d.de, d.para, d.regiao_id, d.contas ?? null]);
      if (d.contas && n !== new Set(d.contas).size) throw new ConflictException({ mensagem: 'Parte das contas mudou de responsável. Atualize a lista e tente de novo.' });
      return { transferidas: n };
    });
  }
}
