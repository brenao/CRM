import { BadRequestException, ConflictException, Controller, Get, NotFoundException, Post, Patch, Put } from '@nestjs/common';
import { z } from 'zod';
import { como, type Tx, type Usuario } from '../banco/banco.js';
import { Consulta, Corpo, dia, Id, opcional, percentual, texto, uf, uuid, uuidOpcional } from '../comum/http.js';
import { Eu, Perfis } from '../acesso/guarda.js';
import { ABERTO, VENCIDO } from '../casos/casos.js';
import { SEGMENTOS } from '../contas/contas.js';

const VENDA = `p.situacao not in ('rascunho','em_aprovacao','cancelado')`;
const CRITICO = `exists (select 1 from crm.caso k where k.conta_id = c.id and k.gravidade = 'critica' and ${ABERTO})`;
/** Risco: caso crítico aberto ou compras em queda. Atenção: caso vencido ou entrega atrasada. Boa: o resto. */
const SAUDE = `case when ${CRITICO} or i.situacao in ('queda','parada') then 'risco'
  when exists (select 1 from crm.caso k where k.conta_id = c.id and ${VENCIDO}) or exists (select 1 from crm.pedido p where p.conta_id = c.id and p.situacao in ('confirmado','em_preparacao','entregue_parcial') and p.data_prometida < current_date) then 'atencao' else 'boa' end`;
const vazio = <T extends z.ZodType>(e: T) => z.union([z.literal(''), e]).nullish().transform((v) => (v || null) as Exclude<z.infer<T>, ''> | null);
const Alcance = z.object({ regiao: uuidOpcional, uf: vazio(uf), representante: uuidOpcional });
const Painel = Alcance.extend({ por: z.enum(['regiao', 'uf', 'representante']).default('regiao') });
const Analise = Alcance.extend({ segmento: vazio(z.enum(SEGMENTOS)), dias: z.enum(['30', '90', '180']).default('90').transform(Number) });
const Motivo = z.object({ motivo_id: uuid, detalhe: opcional(500) });
const Etapa = z.object({ para: z.enum(['em_contato', 'em_recuperacao', 'perdida']), nota: opcional(500) });
const Tarefa = z.object({ conta_id: uuid, titulo: texto(3, 200), vence_em: dia, responsavel: z.enum(['eu', 'representante']).default('eu'), queda_id: uuidOpcional });
const inteiro = (min: number, max: number) => z.coerce.number({ error: 'Informe um número.' }).int('Use um número inteiro.').min(min, `Use ${min} ou mais.`).max(max, `Use até ${max}.`);
const Regras = z.object({
  queda_pct: percentual.refine((v) => Number(v) >= 5 && Number(v) <= 95, 'Use entre 5 e 95.'), queda_dias: inteiro(30, 180), crescimento_pct: percentual.refine((v) => Number(v) >= 1, 'Use 1 ou mais.'),
  parada_fator: z.string().regex(/^\d{1,2}(\.\d)?$/, 'Use um número com até uma casa decimal.').refine((v) => Number(v) >= 1.2 && Number(v) <= 10, 'Use entre 1,2 e 10.'), parada_minimo_dias: inteiro(7, 180), queda_dias_sem_acao: inteiro(1, 30), queda_casos_dias: inteiro(30, 365),
});

async function travarQueda(tx: Tx, id: string) {
  const q = await tx.um('select * from crm.queda where id = $1 for update', [id]);
  if (!q) throw new NotFoundException();
  if (['recuperada', 'perdida'].includes(q.situacao)) throw new ConflictException({ mensagem: 'Este aviso de queda já foi encerrado.' });
  return q;
}

@Perfis('representante', 'gerente', 'diretora')
@Controller()
export class PerdasController {
  /** Uma consulta serve Brasil, região, estado e representante. O alcance de cada pessoa vem das regras do banco. */
  @Get('painel')
  painel(@Eu() u: Usuario, @Consulta(Painel) f: z.infer<typeof Painel>) {
    if (u.perfil === 'representante') f = { ...f, por: 'uf' };
    const p = [f.regiao, f.uf, f.representante];
    const filtro = '($1::uuid is null or c.regiao_id = $1) and ($2::text is null or c.uf = $2) and ($3::uuid is null or c.representante_id = $3)';
    const [grupo, grupoVenda, nome, meta] = { regiao: ['c.regiao_id', 'p.regiao_id', 'crm.nome_regiao(g.chave::uuid)', '(select meta_mensal from crm.regiao r where r.id = g.chave::uuid)'], uf: ['c.uf', 'c.uf', 'g.chave', 'null::numeric'],
      representante: ['c.representante_id', 'p.representante_id', 'crm.nome_usuario(g.chave::uuid)', '(select meta_mensal from crm.usuario r where r.id = g.chave::uuid)'] }[f.por];
    // Venda do mês conta para quem vendeu; carteira, queda e risco contam para quem atende hoje.
    const linhas = (chave: string, chaveVenda: string) => `with g as (
        select ${chave}::text as chave, count(*)::int as contas, coalesce(sum(i.perdida), 0) as perdida, coalesce(sum(i.atual), 0) as atual, coalesce(sum(i.anterior), 0) as anterior, count(*) filter (where i.situacao in ('queda','parada'))::int as contas_queda,
          coalesce(sum(i.compras_12m) filter (where ${CRITICO}), 0) as em_risco, sum((select count(*) from crm.caso k where k.conta_id = c.id and ${ABERTO}))::int as casos, sum((select count(*) from crm.caso k where k.conta_id = c.id and ${VENCIDO}))::int as casos_vencidos,
          count(q.id) filter (where q.situacao = 'detectada' and q.acao_em is null)::int as sem_acao
        from crm.conta c left join crm.conta_indicador i on i.conta_id = c.id left join crm.queda q on q.conta_id = c.id and q.situacao not in ('recuperada','perdida') where c.ativa and ${filtro} group by 1),
      v as (select ${chaveVenda}::text as chave, sum(p.total) as vendas from crm.pedido p join crm.conta c on c.id = p.conta_id where ${VENDA} and p.data >= date_trunc('month', current_date) and ($1::uuid is null or p.regiao_id = $1) and ($2::text is null or c.uf = $2) and ($3::uuid is null or p.representante_id = $3) group by 1)`;
    return como(u, async (tx) => ({
      calculado_em: (await tx.um('select max(calculado_em) as em from crm.conta_indicador'))!.em,
      total: await tx.um(`${linhas(`'x'`, `'x'`)} select coalesce(g.contas, 0) as contas, coalesce(g.perdida, 0) as perdida, coalesce(g.atual, 0) as atual, coalesce(g.anterior, 0) as anterior, coalesce(g.contas_queda, 0) as contas_queda, coalesce(g.em_risco, 0) as em_risco, coalesce(g.casos, 0) as casos, coalesce(g.casos_vencidos, 0) as casos_vencidos, coalesce(g.sem_acao, 0) as sem_acao, coalesce(v.vendas, 0) as vendas from (select 1) um left join g on true left join v on true`, p),
      grupos: await tx.todos(`${linhas(grupo!, grupoVenda!)} select g.*, ${nome} as nome, coalesce(v.vendas, 0) as vendas, ${meta} as meta from (select coalesce(g.chave, v.chave) as chave, coalesce(contas, 0) as contas, coalesce(perdida, 0) as perdida, coalesce(atual, 0) as atual, coalesce(anterior, 0) as anterior, coalesce(contas_queda, 0) as contas_queda, coalesce(em_risco, 0) as em_risco, coalesce(casos, 0) as casos, coalesce(casos_vencidos, 0) as casos_vencidos, coalesce(sem_acao, 0) as sem_acao from g full join v using (chave)) g left join v using (chave) order by g.perdida desc, nome`, p),
      quedas: await tx.todos(`select q.id, q.conta_id, c.nome_fantasia, c.cidade, c.uf, crm.nome_usuario(c.representante_id) as representante, q.situacao, q.regra, q.inicio, q.valor_perdido, q.acao_em, m.nome as motivo, (select count(*)::int from crm.queda_caso x where x.queda_id = q.id) as casos
        from crm.queda q join crm.conta c on c.id = q.conta_id left join crm.motivo_queda m on m.id = q.motivo_id where q.situacao not in ('recuperada','perdida') and ${filtro} order by (q.acao_em is null) desc, q.valor_perdido desc limit 12`, p),
    }));
  }

  /** Carteira do representante, com quem precisa de atenção primeiro. */
  @Get('painel/carteira')
  carteira(@Eu() u: Usuario, @Consulta(Alcance) f: z.infer<typeof Alcance>) {
    return como(u, async (tx) => ({
      contas: await tx.todos(`select * from (select c.id, c.nome_fantasia, c.cidade, c.uf, i.situacao, i.perdida, i.compras_12m, i.ultimo_pedido, ${SAUDE} as saude, case when ${CRITICO} then i.compras_12m else 0 end as em_risco,
          (select count(*)::int from crm.caso k where k.conta_id = c.id and ${ABERTO}) as casos from crm.conta c left join crm.conta_indicador i on i.conta_id = c.id where c.ativa and ($1::uuid is null or c.representante_id = $1) and ($2::text is null or c.uf = $2) and ($3::uuid is null or c.regiao_id = $3)) x
        order by greatest(coalesce(em_risco, 0), coalesce(perdida, 0)) desc, (saude = 'boa'), nome_fantasia limit 40`, [f.representante, f.uf, f.regiao]),
      tarefas: await tarefas(tx, 'and responsavel_id = crm.uid()'),
    }));
  }

  @Get('contas/:id/perdas')
  conta(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      const c = await tx.um(`select c.id, ${SAUDE} as saude, i.dia, i.atual, i.anterior, i.compras_12m, i.ultimo_pedido, i.intervalo_dias, i.situacao, i.perdida, (select queda_dias from crm.configuracao) as dias from crm.conta c left join crm.conta_indicador i on i.conta_id = c.id where c.id = $1`, [id]);
      if (!c) throw new NotFoundException();
      c.quedas = await tx.todos(`select q.*, m.nome as motivo, crm.nome_usuario(q.representante_id) as representante,
          (select coalesce(jsonb_agg(jsonb_build_object('tipo', e.tipo, 'para', e.para, 'texto', e.texto, 'em', e.em, 'autor', crm.nome_usuario(e.autor_id)) order by e.id desc), '[]') from crm.queda_evento e where e.queda_id = q.id) as eventos,
          (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'protocolo', k.protocolo, 'titulo', k.titulo, 'situacao', k.situacao, 'criado_em', k.criado_em) order by k.criado_em desc), '[]') from crm.queda_caso x join crm.caso k on k.id = x.caso_id where x.queda_id = q.id) as casos
        from crm.queda q left join crm.motivo_queda m on m.id = q.motivo_id where q.conta_id = $1 order by q.criado_em desc limit 10`, [id]);
      c.tarefas = await tarefas(tx, 'and t.conta_id = $1', [id]);
      c.motivos = await tx.todos('select id, nome from crm.motivo_queda where ativo order by nome');
      return c;
    });
  }

  /** Meses sem compra aparecem com zero. */
  @Get('contas/:id/historico')
  historico(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      if (!(await tx.um('select 1 from crm.conta where id = $1', [id]))) throw new NotFoundException();
      return {
        meses: await tx.todos(`select to_char(m, 'YYYY-MM') as mes, coalesce(sum(p.total), 0) as total from generate_series(date_trunc('month', current_date) - interval '23 months', date_trunc('month', current_date), interval '1 month') m
          left join crm.pedido p on p.conta_id = $1 and ${VENDA} and p.data >= m and p.data < m + interval '1 month' group by m order by m`, [id]),
        linha: await tx.todos(`select * from (
            select p.data::timestamptz as em, 'pedido' as tipo, 'Pedido ' || p.numero as titulo, p.total::text as valor, '/pedidos/' || p.id as link from crm.pedido p where p.conta_id = $1 and ${VENDA}
            union all select e.data::timestamptz, 'atraso', 'Entrega fora do prazo do pedido ' || p.numero, null, '/pedidos/' || p.id from crm.entrega e join crm.pedido p on p.id = e.pedido_id where p.conta_id = $1 and e.data > p.data_prometida
            union all select k.criado_em, 'caso', 'Reclamação ' || k.protocolo || ': ' || k.titulo, null, '/casos/' || k.id from crm.caso k where k.conta_id = $1 and k.situacao not in ('unido','cancelado')
            union all select k.encerrado_em, 'caso_fim', 'Reclamação ' || k.protocolo || ' encerrada', null, '/casos/' || k.id from crm.caso k where k.conta_id = $1 and k.encerrado_em is not null
            union all select q.criado_em, 'queda', case q.regra when 'parada' then 'Parou de comprar' else 'Compras em queda' end, q.valor_perdido::text, null from crm.queda q where q.conta_id = $1
            union all select q.encerrada_em, case q.situacao when 'recuperada' then 'recuperada' else 'perdida' end, case q.situacao when 'recuperada' then 'Voltou a comprar' else 'Queda encerrada como perda' end, null, null from crm.queda q where q.conta_id = $1 and q.encerrada_em is not null
            union all select t.concluida_em, 'tarefa', t.titulo || coalesce(': ' || t.resultado, ''), null, null from crm.tarefa t where t.conta_id = $1 and t.concluida_em is not null and t.criado_por is not null
          ) x order by em desc limit 60`, [id]),
      };
    });
  }

  /** Análise de perdas: compara o período com o mesmo período do ano passado. Relação não é prova de causa. */
  @Perfis('gerente', 'diretora') @Get('perdas')
  analise(@Eu() u: Usuario, @Consulta(Analise) f: z.infer<typeof Analise>) {
    const p = [f.dias, f.regiao, f.uf, f.representante, f.segmento];
    const base = `with b as materialized (select x.*, c.nome_fantasia, c.cidade, c.uf, c.segmentos, crm.nome_usuario(c.representante_id) as representante, x.situacao in ('queda','parada') as caiu, q.motivo_id, m.nome as motivo, q.id as queda_id, q.situacao as queda_situacao,
        (select count(*)::int from crm.caso k where k.conta_id = c.id and k.situacao not in ('unido','cancelado') and k.criado_em > now() - make_interval(days => (select queda_casos_dias from crm.configuracao))) as casos,
        (select bool_or(coalesce(k.encerrado_em, now()) > k.prazo_solucao) from crm.caso k where k.conta_id = c.id and k.situacao not in ('unido','cancelado') and k.criado_em > now() - make_interval(days => (select queda_casos_dias from crm.configuracao))) as caso_tarde
      from crm.calcular_contas(current_date, $1) x join crm.conta c on c.id = x.conta_id left join lateral (select * from crm.queda q where q.conta_id = c.id and q.situacao <> 'recuperada' and q.voltou_em is null order by q.criado_em desc limit 1) q on true left join crm.motivo_queda m on m.id = q.motivo_id
      where ($2::uuid is null or c.regiao_id = $2) and ($3::text is null or c.uf = $3) and ($4::uuid is null or c.representante_id = $4) and ($5::text is null or $5 = any(c.segmentos)))`;
    return como(u, async (tx) => ({
      total: await tx.um(`${base} select count(*)::int as contas, count(*) filter (where caiu)::int as contas_queda, coalesce(sum(atual), 0) as atual, coalesce(sum(anterior), 0) as anterior, coalesce(sum(perdida), 0) as perdida from b`, p),
      origem: await tx.todos(`${base} select case when casos > 0 then 'reclamacao' when motivo_id is not null then 'outro' else 'sem_motivo' end as tipo, count(*)::int as contas, sum(perdida) as perdida from b where caiu group by 1 order by 3 desc`, p),
      motivos: await tx.todos(`${base} select coalesce(motivo, 'Sem motivo registrado') as nome, count(*)::int as contas, sum(perdida) as perdida from b where caiu group by 1 order by 3 desc`, p),
      // Segmento e porte juntos, para não comparar cliente grande com pequeno.
      comparacao: await tx.todos(`${base}, t as (select percentile_cont(0.5) within group (order by greatest(anterior, atual)) as meio from b), l as (select unnest(segmentos) as segmento, case when greatest(anterior, atual) > (select meio from t) then 'maior' else 'menor' end as porte, casos > 0 as com, caiu from b)
        select segmento, porte, count(*) filter (where com)::int as com, count(*) filter (where com and caiu)::int as com_queda, count(*) filter (where not com)::int as sem, count(*) filter (where not com and caiu)::int as sem_queda from l group by 1, 2 order by 1, 2`, p),
      prazo: await tx.todos(`${base} select caso_tarde as tarde, count(*)::int as contas, count(*) filter (where caiu)::int as contas_queda, coalesce(sum(perdida), 0) as perdida from b where casos > 0 group by 1 order by 1`, p),
      contas: await tx.todos(`${base} select conta_id, nome_fantasia, cidade, uf, representante, situacao, atual, anterior, perdida, casos, motivo, queda_situacao from b where caiu order by perdida desc limit 50`, p),
    }));
  }
  @Perfis('gerente', 'diretora', 'qualidade') @Get('perdas/origens')
  origens(@Eu() u: Usuario) { return como(u, (tx) => tx.todos('select * from crm.perdas_por_origem()')); }

  @Post('quedas/:id/motivo')
  motivo(@Eu() u: Usuario, @Id() id: string, @Corpo(Motivo) d: z.infer<typeof Motivo>) {
    return como(u, async (tx) => {
      const q = await travarQueda(tx, id);
      const m = await tx.um<{ nome: string }>('select nome from crm.motivo_queda where id = $1 and ativo', [d.motivo_id]);
      if (!m) throw new BadRequestException({ mensagem: 'Escolha um motivo da lista.' });
      await tx.roda('update crm.queda set motivo_id = $2, motivo_detalhe = $3, situacao = $4 where id = $1', [id, d.motivo_id, d.detalhe, q.situacao === 'detectada' ? 'em_contato' : q.situacao]);
      await tx.roda(`insert into crm.queda_evento (queda_id, tipo, texto, autor_id) values ($1, 'motivo', $2, $3)`, [id, d.detalhe ? `${m.nome}: ${d.detalhe}` : m.nome, u.id]);
      return { ok: true };
    });
  }
  @Post('quedas/:id/etapa')
  etapa(@Eu() u: Usuario, @Id() id: string, @Corpo(Etapa) d: z.infer<typeof Etapa>) {
    return como(u, async (tx) => {
      await travarQueda(tx, id);
      await tx.motivo(d.nota);
      await tx.roda('update crm.queda set situacao = $2 where id = $1', [id, d.para]);
      if (d.para === 'perdida') await tx.roda(`update crm.tarefa set concluida_em = now(), resultado = coalesce($2, 'Queda encerrada como perda.') where queda_id = $1 and concluida_em is null`, [id, d.nota]);
      return { ok: true };
    });
  }
  @Perfis('gerente', 'diretora') @Post('quedas/:id/cobrar')
  cobrar(@Eu() u: Usuario, @Id() id: string, @Corpo(z.object({ mensagem: texto(3, 500) })) d: { mensagem: string }) {
    return como(u, async (tx) => {
      if (!(await tx.um('select 1 from crm.queda where id = $1', [id]))) throw new NotFoundException();
      await tx.roda(`insert into crm.queda_evento (queda_id, tipo, texto, autor_id) values ($1, 'cobranca', $2, $3)`, [id, d.mensagem, u.id]);
      return { ok: true };
    });
  }

  @Post('tarefas')
  novaTarefa(@Eu() u: Usuario, @Corpo(Tarefa) d: z.infer<typeof Tarefa>) {
    return como(u, async (tx) => {
      const c = await tx.um('select representante_id, $2::date < current_date as passou from crm.conta where id = $1', [d.conta_id, d.vence_em]);
      if (!c) throw new NotFoundException();
      if (c.passou) throw new BadRequestException({ mensagem: 'Confira os campos destacados.', campos: { vence_em: 'A data já passou.' } });
      if (d.queda_id && !(await tx.um('select 1 from crm.queda where id = $1 and conta_id = $2', [d.queda_id, d.conta_id]))) throw new NotFoundException();
      return tx.um('insert into crm.tarefa (titulo, conta_id, queda_id, responsavel_id, vence_em, criado_por) values ($1,$2,$3,$4,$5,$6) returning id', [d.titulo, d.conta_id, d.queda_id, d.responsavel === 'eu' ? u.id : c.representante_id, d.vence_em, u.id]);
    });
  }
  @Post('tarefas/:id/concluir')
  concluir(@Eu() u: Usuario, @Id() id: string, @Corpo(z.object({ resultado: texto(3, 1000) })) d: { resultado: string }) {
    return como(u, async (tx) => {
      const n = await tx.roda('update crm.tarefa set concluida_em = now(), resultado = $2 where id = $1 and concluida_em is null', [id, d.resultado]);
      if (!n) throw new NotFoundException({ mensagem: 'Esta tarefa já foi concluída ou não está com você.' });
      return { ok: true };
    });
  }
}
const tarefas = (tx: Tx, onde: string, p: unknown[] = []) => tx.todos(`select t.id, t.titulo, t.vence_em, t.vence_em < current_date as atrasada, t.conta_id, c.nome_fantasia, crm.nome_usuario(t.responsavel_id) as responsavel, t.responsavel_id = crm.uid() as minha, t.automatica
  from crm.tarefa t left join crm.conta c on c.id = t.conta_id where t.concluida_em is null ${onde} order by t.vence_em, t.criado_em limit 50`, p);

@Perfis('administrador', 'diretora')
@Controller('ajustes/perdas')
export class AjustesPerdasController {
  @Get()
  ler(@Eu() u: Usuario) {
    return como(u, async (tx) => ({ regras: await tx.um('select queda_pct, queda_dias, crescimento_pct, parada_fator, parada_minimo_dias, queda_dias_sem_acao, queda_casos_dias from crm.configuracao'), motivos: await tx.todos('select * from crm.motivo_queda order by nome') }));
  }
  @Patch()
  mudar(@Eu() u: Usuario, @Corpo(Regras) d: z.infer<typeof Regras>) {
    return como(u, async (tx) => {
      await tx.roda('update crm.configuracao set queda_pct=$1, queda_dias=$2, crescimento_pct=$3, parada_fator=$4, parada_minimo_dias=$5, queda_dias_sem_acao=$6, queda_casos_dias=$7', [d.queda_pct, d.queda_dias, d.crescimento_pct, d.parada_fator, d.parada_minimo_dias, d.queda_dias_sem_acao, d.queda_casos_dias]);
      return { ok: true };
    });
  }
  @Post('motivos')
  motivo(@Eu() u: Usuario, @Corpo(z.object({ nome: texto(2, 80) })) d: { nome: string }) { return como(u, (tx) => tx.um('insert into crm.motivo_queda (nome) values ($1) returning id', [d.nome])); }
  @Put('motivos/:id')
  editaMotivo(@Eu() u: Usuario, @Id() id: string, @Corpo(z.object({ nome: texto(2, 80), ativo: z.boolean() })) d: { nome: string; ativo: boolean }) {
    return como(u, async (tx) => { if (!(await tx.roda('update crm.motivo_queda set nome=$2, ativo=$3 where id=$1', [id, d.nome, d.ativo]))) throw new NotFoundException(); return { ok: true }; });
  }
  @Post('recalcular')
  recalcular(@Eu() u: Usuario) { return como(u, async (tx) => ({ novos: (await tx.um<{ n: number }>('select crm.recalcular_agora() as n'))!.n })); }
}
