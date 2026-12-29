import { Controller, Delete, Get, NotFoundException, Param, Patch, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { como, type Usuario } from '../banco/banco.js';
import { Corpo, decimal, dia, Id, texto, uuidOpcional } from '../comum/http.js';
import { Eu, Perfis, QualquerPerfil } from '../acesso/guarda.js';
import { CATEGORIAS } from './casos.js';

const inteiro = (min: number, max: number) => z.coerce.number({ error: 'Informe um número.' }).int('Use um número inteiro.').min(min, `Use ${min} ou mais.`).max(max, `Use até ${max}.`);
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:00)?$/, 'Informe a hora, por exemplo 08:00.');
const Regras = z.object({
  expediente_inicio: hora, expediente_fim: hora, aviso_antes_horas: inteiro(0, 40), casos_por_lote: inteiro(2, 20),
  limite_solucao_atendimento: decimal(2, 11), limite_solucao_gerente: decimal(2, 11), lider_atendimento_id: uuidOpcional,
}).refine((d) => d.expediente_inicio < d.expediente_fim, { path: ['expediente_fim'], message: 'O fim precisa ser depois do início.' })
  .refine((d) => Number(d.limite_solucao_atendimento) <= Number(d.limite_solucao_gerente), { path: ['limite_solucao_gerente'], message: 'Não pode ser menor que o limite do atendimento.' });
const Categoria = z.object({ nome: texto(2, 80), dias_resposta: inteiro(1, 60), dias_solucao: inteiro(1, 120) }).refine((d) => d.dias_resposta <= d.dias_solucao, { path: ['dias_solucao'], message: 'Não pode ser menor que o da resposta.' });
const Sub = z.object({ categoria_id: z.enum(CATEGORIAS), nome: texto(2, 80), exige_laudo: z.boolean().default(false) });
const EditaSub = z.object({ nome: texto(2, 80), exige_laudo: z.boolean(), ativa: z.boolean() });
const Causa = z.object({ nome: texto(2, 80), ativa: z.boolean().default(true) });
const Feriado = z.object({ dia, nome: texto(2, 80) });

@Perfis('administrador', 'diretora')
@Controller('ajustes')
export class AjustesController {
  @Get('casos')
  ler(@Eu() u: Usuario) {
    return como(u, async (tx) => ({
      regras: await tx.um('select expediente_inicio, expediente_fim, aviso_antes_horas, casos_por_lote, limite_solucao_atendimento, limite_solucao_gerente, lider_atendimento_id from crm.configuracao'),
      categorias: await tx.todos('select * from crm.categoria order by ordem'), subcategorias: await tx.todos('select * from crm.subcategoria order by nome'), causas: await tx.todos('select * from crm.causa_raiz order by nome'),
      feriados: await tx.todos('select * from crm.feriado where dia >= current_date order by dia limit 40'), equipe: await tx.todos('select * from crm.equipe_atendimento()'),
    }));
  }
  @Patch('casos')
  regras(@Eu() u: Usuario, @Corpo(Regras) d: z.infer<typeof Regras>) {
    return como(u, async (tx) => {
      await tx.roda('update crm.configuracao set expediente_inicio=$1, expediente_fim=$2, aviso_antes_horas=$3, casos_por_lote=$4, limite_solucao_atendimento=$5, limite_solucao_gerente=$6, lider_atendimento_id=$7',
        [d.expediente_inicio, d.expediente_fim, d.aviso_antes_horas, d.casos_por_lote, d.limite_solucao_atendimento, d.limite_solucao_gerente, d.lider_atendimento_id]);
      return { ok: true };
    });
  }
  @Put('categorias/:codigo')
  categoria(@Eu() u: Usuario, @Param('codigo') c: string, @Corpo(Categoria) d: z.infer<typeof Categoria>) {
    return como(u, async (tx) => { if (!(await tx.roda('update crm.categoria set nome=$2, dias_resposta=$3, dias_solucao=$4 where id=$1', [c, d.nome, d.dias_resposta, d.dias_solucao]))) throw new NotFoundException(); return { ok: true }; });
  }
  @Post('subcategorias')
  sub(@Eu() u: Usuario, @Corpo(Sub) d: z.infer<typeof Sub>) { return como(u, (tx) => tx.um('insert into crm.subcategoria (categoria_id, nome, exige_laudo) values ($1,$2,$3) returning id', [d.categoria_id, d.nome, d.exige_laudo])); }
  @Put('subcategorias/:id')
  editaSub(@Eu() u: Usuario, @Id() id: string, @Corpo(EditaSub) d: z.infer<typeof EditaSub>) {
    return como(u, async (tx) => { if (!(await tx.roda('update crm.subcategoria set nome=$2, exige_laudo=$3, ativa=$4 where id=$1', [id, d.nome, d.exige_laudo, d.ativa]))) throw new NotFoundException(); return { ok: true }; });
  }
  @Post('causas')
  causa(@Eu() u: Usuario, @Corpo(Causa) d: z.infer<typeof Causa>) { return como(u, (tx) => tx.um('insert into crm.causa_raiz (nome) values ($1) returning id', [d.nome])); }
  @Put('causas/:id')
  editaCausa(@Eu() u: Usuario, @Id() id: string, @Corpo(Causa) d: z.infer<typeof Causa>) {
    return como(u, async (tx) => { if (!(await tx.roda('update crm.causa_raiz set nome=$2, ativa=$3 where id=$1', [id, d.nome, d.ativa]))) throw new NotFoundException(); return { ok: true }; });
  }
  @Post('feriados')
  feriado(@Eu() u: Usuario, @Corpo(Feriado) d: z.infer<typeof Feriado>) { return como(u, async (tx) => { await tx.roda('insert into crm.feriado values ($1,$2)', [d.dia, d.nome]); return { ok: true }; }); }
  @Delete('feriados/:dia')
  tiraFeriado(@Eu() u: Usuario, @Param('dia') d: string) {
    const v = dia.safeParse(d);
    if (!v.success) throw new NotFoundException();
    return como(u, async (tx) => { if (!(await tx.roda('delete from crm.feriado where dia = $1', [v.data]))) throw new NotFoundException(); return { ok: true }; });
  }
}

@Controller('integracoes')
export class IntegracoesController {
  @Perfis('administrador', 'diretora') @Get()
  ler(@Eu() u: Usuario) {
    return como(u, async (tx) => ({
      integracoes: await tx.todos(`select *, visto_em > now() - interval '15 minutes' as no_ar from crm.integracao order by id`),
      fila: await tx.todos(`select tipo, situacao, count(*)::int as n from crm.fila where situacao <> 'feita' group by 1, 2`),
      falhas: await tx.todos(`select id, tipo, erro, tentativas, criado_em from crm.fila where situacao = 'falhou' order by id desc limit 20`),
    }));
  }
}

@QualquerPerfil()
@Controller('avisos')
export class AvisosController {
  @Get()
  lista(@Eu() u: Usuario) {
    return como(u, async (tx) => ({
      novos: (await tx.um<{ n: number }>('select count(*)::int as n from crm.notificacao where lida_em is null'))!.n,
      itens: await tx.todos('select id, tipo, titulo, link, lida_em, criado_em from crm.notificacao order by id desc limit 60'),
    }));
  }
  @Post('lidos')
  ler(@Eu() u: Usuario, @Corpo(z.object({ id: z.number().int().optional() })) d: { id?: number }) {
    return como(u, async (tx) => ({ lidos: await tx.roda('update crm.notificacao set lida_em = now() where lida_em is null and ($1::bigint is null or id = $1)', [d.id ?? null]) }));
  }
}
