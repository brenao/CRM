import { BadRequestException, ConflictException, Controller, Get, NotFoundException, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { como, type Tx, type Usuario } from '../banco/banco.js';
import { Consulta, Corpo, decimal, Id, opcional, pagina, positivo, texto, uf, uuid, uuidOpcional } from '../comum/http.js';
import { Eu, Perfis } from '../acesso/guarda.js';
import { escaparLike } from '../contas/contas.js';

export const CANAIS = ['portal', 'representante', 'email', 'telefone', 'reclame_aqui', 'consumidor_gov', 'procon', 'interno'] as const;
export const CATEGORIAS = ['qualidade', 'entrega', 'comercial', 'financeiro', 'atendimento'] as const;
const GRAVIDADES = ['baixa', 'media', 'critica'] as const;
const SITUACOES = ['novo', 'triagem', 'analise', 'aguardando_cliente', 'solucao_proposta', 'encerrado', 'unido', 'cancelado'] as const;
const vazio = <T extends z.ZodType>(e: T) => z.union([z.literal(''), e]).nullish().transform((v) => (v || null) as Exclude<z.infer<T>, ''> | null);

const Novo = z.object({
  canal: z.enum(CANAIS).exclude(['portal', 'interno']).default('representante'), protocolo_externo: opcional(80),
  conta_id: uuidOpcional, contato_id: uuidOpcional, pedido_id: uuidOpcional, pedido_item_id: uuidOpcional, lote_id: uuidOpcional,
  categoria_id: vazio(z.enum(CATEGORIAS)), subcategoria_id: uuidOpcional, gravidade: vazio(z.enum(GRAVIDADES)), quantidade_afetada: vazio(positivo(3)),
  titulo: texto(3, 140), descricao: texto(3, 5000), chave: z.uuid().optional(),
  consumidor: z.object({ nome: texto(2, 120), email: vazio(z.email('Informe um e-mail válido.').max(200)), telefone: opcional(30), cidade: opcional(120), uf: vazio(uf) }).nullish(),
});
const Triagem = Novo.pick({ conta_id: true, contato_id: true, pedido_id: true, pedido_item_id: true, lote_id: true, categoria_id: true, subcategoria_id: true, gravidade: true, quantidade_afetada: true }).extend({ responsavel_id: uuidOpcional, titulo: texto(3, 140), versao: z.number().int() });
const Filtro = z.object({
  q: z.string().trim().max(100).default(''), situacao: z.enum([...SITUACOES, 'abertos']).or(z.literal('')).optional(), categoria: z.enum(CATEGORIAS).or(z.literal('')).optional(), canal: z.enum(CANAIS).or(z.literal('')).optional(),
  quem: z.enum(['meus', 'sem']).or(z.literal('')).optional(), aprovacao: z.literal('pendente').or(z.literal('')).optional(), prazo: z.enum(['vencido', 'hoje']).or(z.literal('')).optional(), conta: uuid.optional(), pedido: uuid.optional(), lote: uuid.optional(), pagina,
});
const Versao = z.object({ versao: z.number().int() });
const Solucao = Versao.extend({ solucao: z.enum(['troca', 'credito', 'reposicao', 'explicacao'], { error: 'Escolha a solução.' }), resposta: texto(10, 5000), custo_estimado: decimal(2, 11) });
const Encerrar = Versao.extend({ causa_raiz_id: uuid, custo: decimal(2, 11) });
const Decisao = Versao.extend({ decisao: z.enum(['aprovada', 'recusada']), comentario: opcional(500) }).refine((d) => d.decisao === 'aprovada' || d.comentario, { path: ['comentario'], message: 'Explique a recusa para o atendimento.' });
const Mensagem = z.object({ texto: texto(2, 5000), tipo: z.enum(['comentario', 'resposta', 'cliente']).default('comentario') });
const Etapa = Versao.extend({ para: z.enum(['analise', 'aguardando_cliente']), motivo: texto(3, 500) });
const Laudo = Versao.extend({ laudo: texto(10, 5000), causa_raiz_id: uuidOpcional });
const Motivo = Versao.extend({ motivo: texto(3, 500) });
const Unir = Versao.extend({ destino: uuid });
const Aceite = z.object({ aceitou: z.boolean(), comentario: opcional(500) }).refine((d) => d.aceitou || d.comentario, { path: ['comentario'], message: 'Conte o que faltou resolver.' });

export const ABERTO = `(k.situacao not in ('encerrado','unido','cancelado'))`;
/** Vencido: passou do prazo da primeira resposta ou, fora da espera pelo cliente, do prazo da solução. */
export const VENCIDO = `(${ABERTO} and ((k.respondido_em is null and not k.eh_principal and k.prazo_resposta < now()) or (k.pausado_em is null and k.prazo_solucao < now())))`;
const PRAZO = `case when k.respondido_em is null and not k.eh_principal then k.prazo_resposta when k.pausado_em is null then k.prazo_solucao end`;
export const NOME = `coalesce(c.nome_fantasia, case when k.eh_principal then 'Caso principal do lote' when k.consumidor_id is not null then 'Consumidor' else 'Sem identificação' end)`;
const LISTA = `k.id, k.protocolo, k.titulo, k.canal, k.categoria_id, k.gravidade, k.situacao, k.criado_em, k.eh_principal, k.aprovacao, k.custo_estimado, k.solucao, (k.aprovacao = 'pendente' and (crm.perfil_atual() = 'diretora' or (crm.perfil_atual() = 'gerente' and k.aprovacao_nivel = 'gerente'))) is true as alcada, k.conta_id, ${NOME} as cliente, crm.nome_usuario(k.responsavel_id) as responsavel, crm.nome_usuario(k.representante_id) as representante, ${PRAZO} as prazo, ${VENCIDO} as vencido, k.respondido_em is null as sem_resposta`;

export async function travarCaso(tx: Tx, id: string, versao?: number) {
  const c = await tx.um('select * from crm.caso where id = $1 for update', [id]);
  if (!c) throw new NotFoundException();
  if (versao !== undefined && c.versao !== versao) throw new ConflictException({ mensagem: 'Outra pessoa alterou este caso. Atualize a página antes de continuar.' });
  return c;
}
const mudar = (tx: Tx, id: string, campos: Record<string, unknown>) => {
  const k = Object.keys(campos);
  return tx.roda(`update crm.caso set ${k.map((c, i) => `${c} = $${i + 2}`).join(', ')} where id = $1`, [id, ...Object.values(campos)]);
};

@Controller()
export class CasosController {
  @Perfis('representante', 'gerente', 'diretora', 'atendimento', 'qualidade') @Get('casos')
  lista(@Eu() u: Usuario, @Consulta(Filtro) f: z.infer<typeof Filtro>) {
    return como(u, async (tx) => {
      const p = [f.q ? `%${escaparLike(f.q)}%` : null, f.situacao === 'abertos' ? null : f.situacao || null, f.situacao === 'abertos' ? true : null, f.categoria || null, f.canal || null, f.quem || null, f.prazo || null, f.conta ?? null, f.pedido ?? null, f.lote ?? null, f.aprovacao || null];
      const onde = `from crm.caso k left join crm.conta c on c.id = k.conta_id where ($1::text is null or c.busca like crm.normaliza($1) or k.protocolo ilike $1 or k.protocolo_externo ilike $1 or k.titulo ilike $1)
        and ($2::crm.situacao_caso is null or k.situacao = $2) and ($3::boolean is null or ${ABERTO}) and ($4::text is null or k.categoria_id = $4) and ($5::text is null or k.canal = $5)
        and ($6::text is null or case $6 when 'meus' then k.responsavel_id = crm.uid() else k.responsavel_id is null and ${ABERTO} end)
        and ($7::text is null or case $7 when 'vencido' then ${VENCIDO} else ${ABERTO} and (${PRAZO})::date = current_date end)
        and ($8::uuid is null or k.conta_id = $8) and ($9::uuid is null or k.pedido_id = $9) and ($10::uuid is null or k.lote_id = $10) and ($11::text is null or k.aprovacao = $11)`;
      return {
        total: (await tx.um<{ n: number }>(`select count(*)::int as n ${onde}`, p))!.n, por_pagina: 25,
        numeros: await tx.um(`select count(*) filter (where ${ABERTO})::int as abertos, count(*) filter (where ${VENCIDO})::int as vencidos, count(*) filter (where ${ABERTO} and k.responsavel_id is null)::int as sem_dono, count(*) filter (where ${ABERTO} and k.gravidade = 'critica')::int as criticos from crm.caso k`),
        itens: await tx.todos(`select ${LISTA} ${onde} order by ${ABERTO} desc, ${VENCIDO} desc, (k.gravidade is not distinct from 'critica') desc, ${PRAZO} nulls last, k.criado_em desc limit 25 offset $12`, [...p, (f.pagina - 1) * 25]),
      };
    });
  }

  @Perfis('representante', 'gerente', 'diretora', 'atendimento') @Post('casos')
  criar(@Eu() u: Usuario, @Corpo(Novo) d: z.infer<typeof Novo>) {
    if (d.conta_id && d.consumidor) throw new BadRequestException({ mensagem: 'Escolha um cliente ou um consumidor, não os dois.' });
    if (u.perfil !== 'atendimento') {
      if (!d.conta_id) throw new BadRequestException({ mensagem: 'Confira os campos destacados.', campos: { conta_id: 'Escolha o cliente.' } });
      if (!['representante', 'telefone'].includes(d.canal)) throw new BadRequestException({ mensagem: 'Este canal é registrado pelo atendimento.' });
    }
    return como(u, async (tx) => {
      if (d.chave) {
        const ja = await tx.um('select id, protocolo from crm.caso where chave = $1 and aberto_por = $2', [d.chave, u.id]);
        if (ja) return ja;
      }
      if (d.protocolo_externo) {
        const ja = await tx.um('select id, protocolo, coalesce(unido_a, id) as vai from crm.caso where canal = $1 and protocolo_externo = $2', [d.canal, d.protocolo_externo]);
        if (ja) throw new ConflictException({ mensagem: `Este protocolo externo já está no caso ${ja.protocolo}.`, caso: ja.vai });
      }
      const consumidor = d.consumidor ? (await tx.um<{ id: string }>('select crm.consumidor_criar($1,$2,$3,$4,$5) as id', [d.consumidor.nome, d.consumidor.email, d.consumidor.telefone, d.consumidor.cidade, d.consumidor.uf]))!.id : null;
      return tx.um(`insert into crm.caso (canal, protocolo_externo, conta_id, consumidor_id, contato_id, pedido_id, pedido_item_id, lote_id, categoria_id, subcategoria_id, gravidade, quantidade_afetada, titulo, descricao, chave, aberto_por)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) returning id, protocolo`,
        [d.canal, d.protocolo_externo, d.conta_id, consumidor, d.contato_id, d.pedido_id, d.pedido_item_id, d.lote_id, d.categoria_id, d.subcategoria_id, d.gravidade, d.quantidade_afetada, d.titulo, d.descricao, d.chave ?? null, u.id]);
    });
  }

  /** Listas dos formulários de caso. */
  @Perfis('representante', 'gerente', 'diretora', 'atendimento', 'qualidade', 'administrador') @Get('casos/opcoes')
  opcoes(@Eu() u: Usuario) {
    return como(u, async (tx) => ({
      categorias: await tx.todos('select * from crm.categoria order by ordem'),
      subcategorias: await tx.todos('select * from crm.subcategoria order by nome'),
      causas: await tx.todos('select * from crm.causa_raiz order by nome'),
      equipe: ['atendimento', 'diretora'].includes(u.perfil) ? await tx.todos('select * from crm.equipe_atendimento()') : [],
    }));
  }

  /** Pedidos de uma conta com itens e lotes entregues, para apontar o que foi reclamado. */
  @Perfis('representante', 'gerente', 'diretora', 'atendimento') @Get('casos/pedidos/:id')
  pedidos(@Eu() u: Usuario, @Id() id: string) { return como(u, (tx) => pedidosParaCaso(tx, id)); }

  /** O atendente acha o cliente pelo que a pessoa tem em mãos: CNPJ, número do pedido ou nota. */
  @Perfis('atendimento', 'diretora') @Get('casos/identificar')
  identificar(@Eu() u: Usuario, @Consulta(z.object({ q: z.string().trim().min(2).max(60) })) f: { q: string }) {
    const q = `%${escaparLike(f.q)}%`, c = `%${escaparLike(f.q.replace(/[^0-9a-zA-Z]/g, '').toLowerCase())}%`;
    return como(u, (tx) => tx.todos(`select distinct k.id, k.nome_fantasia, k.cidade, k.uf from crm.conta k where k.ativa and (k.busca like crm.normaliza($1) or (length($2) > 5 and k.busca like $2)
        or exists (select 1 from crm.pedido p where p.conta_id = k.id and (p.numero::text = $3 or p.codigo_externo = $3 or exists (select 1 from crm.entrega e where e.pedido_id = p.id and e.nota_fiscal = $3)))) order by k.nome_fantasia limit 20`, [q, c, f.q]));
  }

  @Perfis('representante', 'gerente', 'diretora', 'atendimento', 'qualidade') @Get('casos/:id')
  ver(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      const c = await tx.um(`select k.*, ${NOME} as cliente, c.cidade, c.uf, ${PRAZO} as prazo, ${VENCIDO} as vencido, crm.nome_usuario(k.responsavel_id) as responsavel, crm.nome_usuario(k.representante_id) as representante, crm.nome_regiao(k.regiao_id) as regiao,
          crm.nome_usuario(k.laudo_por) as laudo_autor, crm.nome_usuario(k.aprovado_por) as aprovador, crm.nome_usuario(k.aberto_por) as autor, p.numero as pedido_numero, a.nome as artigo, co.nome as cor, i.unidade, l.codigo as lote,
          s.nome as subcategoria, s.exige_laudo or k.eh_principal as exige_laudo, r.nome as causa_raiz, (select protocolo from crm.caso x where x.id = k.principal_id) as principal_protocolo, (select protocolo from crm.caso x where x.id = k.unido_a) as unido_protocolo
        from crm.caso k left join crm.conta c on c.id = k.conta_id left join crm.pedido p on p.id = k.pedido_id left join crm.pedido_item i on i.id = k.pedido_item_id left join crm.artigo a on a.id = i.artigo_id left join crm.artigo_cor co on co.id = i.cor_id
          left join crm.lote l on l.id = k.lote_id left join crm.subcategoria s on s.id = k.subcategoria_id left join crm.causa_raiz r on r.id = k.causa_raiz_id where k.id = $1`, [id]);
      if (!c) throw new NotFoundException();
      delete c.codigo_email; delete c.chave;
      if (['atendimento', 'diretora'].includes(u.perfil) && c.contato_id) c.contato = await tx.um('select nome, email, telefone from crm.contato where id = $1', [c.contato_id]);
      // O histórico inclui o que veio dos casos unidos a este.
      c.eventos = await tx.todos(`select e.id, e.tipo, e.de, e.para, e.texto, e.publico, crm.nome_usuario(e.autor_id) as autor, e.em, case when e.caso_id <> $1 then x.protocolo end as veio_de
        from crm.caso_evento e join crm.caso x on x.id = e.caso_id where e.caso_id = $1 or x.unido_a = $1 order by e.em, e.id`, [id]);
      c.unidos = await tx.todos('select id, protocolo, canal, protocolo_externo, criado_em, descricao from crm.caso where unido_a = $1 order by criado_em', [id]);
      c.filhos = c.eh_principal ? await tx.todos(`select ${LISTA} from crm.caso k left join crm.conta c on c.id = k.conta_id where k.principal_id = $1 order by k.criado_em`, [id]) : [];
      c.publicacoes = await tx.todos('select id, texto, situacao, erro, tentativas, confirmado_em, publicada_em, crm.nome_usuario(confirmado_por) as autor from crm.publicacao where caso_id = $1 order by confirmado_em', [id]);
      c.publica_no_ra = c.canal === 'reclame_aqui' && (await tx.um<{ l: boolean }>(`select crm.integracao_ligada('reclame_aqui') as l`))!.l;
      c.alcada = c.aprovacao === 'pendente' && (u.perfil === 'diretora' || (u.perfil === 'gerente' && c.aprovacao_nivel === 'gerente'));
      return c;
    });
  }

  @Perfis('atendimento', 'diretora') @Post('casos/:id/assumir')
  assumir(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      const c = await travarCaso(tx, id);
      if (c.responsavel_id && c.responsavel_id !== u.id && u.perfil !== 'diretora') throw new ConflictException({ mensagem: 'Este caso já tem responsável.' });
      await mudar(tx, id, { responsavel_id: u.id, ...(c.situacao === 'novo' ? { situacao: 'triagem' } : {}) });
      return { ok: true };
    });
  }

  @Perfis('atendimento', 'diretora') @Patch('casos/:id/triagem')
  triar(@Eu() u: Usuario, @Id() id: string, @Corpo(Triagem) d: z.infer<typeof Triagem>) {
    const { versao, ...campos } = d;
    return como(u, async (tx) => {
      const c = await travarCaso(tx, id, versao);
      if (c.consumidor_id && d.conta_id) throw new BadRequestException({ mensagem: 'Este caso é de um consumidor.' });
      if (d.responsavel_id && !(await tx.um('select 1 from crm.equipe_atendimento() where id = $1', [d.responsavel_id]))) throw new BadRequestException({ mensagem: 'Escolha alguém do atendimento.' });
      await mudar(tx, id, { ...campos, ...(c.situacao === 'novo' ? { situacao: 'triagem' } : {}) });
      return { ok: true };
    });
  }

  @Perfis('atendimento', 'diretora') @Post('casos/:id/etapa')
  etapa(@Eu() u: Usuario, @Id() id: string, @Corpo(Etapa) d: z.infer<typeof Etapa>) {
    return como(u, async (tx) => {
      await travarCaso(tx, id, d.versao);
      await tx.motivo(d.motivo);
      await mudar(tx, id, { situacao: d.para });
      return { ok: true };
    });
  }

  @Perfis('atendimento', 'diretora') @Post('casos/:id/analisar')
  analisar(@Eu() u: Usuario, @Id() id: string, @Corpo(Versao) d: z.infer<typeof Versao>) {
    return como(u, async (tx) => { await travarCaso(tx, id, d.versao); await mudar(tx, id, { situacao: 'analise' }); return { ok: true }; });
  }

  @Perfis('atendimento', 'qualidade', 'diretora') @Post('casos/:id/laudo')
  laudo(@Eu() u: Usuario, @Id() id: string, @Corpo(Laudo) d: z.infer<typeof Laudo>) {
    return como(u, async (tx) => {
      const c = await travarCaso(tx, id, d.versao);
      if (!['triagem', 'analise', 'aguardando_cliente'].includes(c.situacao)) throw new BadRequestException({ mensagem: 'O laudo é registrado durante a análise.' });
      await mudar(tx, id, { laudo: d.laudo, laudo_por: u.id, laudo_em: new Date(), causa_raiz_id: d.causa_raiz_id ?? c.causa_raiz_id });
      if (c.responsavel_id) await tx.roda(`insert into crm.caso_evento (caso_id, tipo, texto, autor_id) values ($1, 'comentario', 'Laudo registrado.', $2)`, [id, u.id]);
      return { ok: true };
    });
  }

  @Perfis('atendimento', 'diretora') @Post('casos/:id/solucao')
  solucao(@Eu() u: Usuario, @Id() id: string, @Corpo(Solucao) d: z.infer<typeof Solucao>) {
    return como(u, async (tx) => {
      await travarCaso(tx, id, d.versao);
      await mudar(tx, id, { solucao: d.solucao, resposta: d.resposta, custo_estimado: d.custo_estimado, situacao: 'solucao_proposta' });
      return tx.um('select aprovacao, aprovacao_nivel from crm.caso where id = $1', [id]);
    });
  }

  @Perfis('gerente', 'diretora') @Post('casos/:id/decidir')
  decidir(@Eu() u: Usuario, @Id() id: string, @Corpo(Decisao) d: z.infer<typeof Decisao>) {
    return como(u, async (tx) => {
      const c = await travarCaso(tx, id, d.versao);
      if (c.aprovacao !== 'pendente') throw new ConflictException({ mensagem: 'Esta solução já foi decidida.' });
      await tx.motivo(d.decisao === 'recusada' ? 'Solução em revisão' : null);
      await mudar(tx, id, { aprovacao: d.decisao, aprovado_por: u.id, aprovado_em: new Date(), aprovacao_comentario: d.comentario, ...(d.decisao === 'recusada' ? { situacao: 'analise' } : {}) });
      return { ok: true };
    });
  }

  @Perfis('atendimento', 'diretora') @Post('casos/:id/encerrar')
  encerrar(@Eu() u: Usuario, @Id() id: string, @Corpo(Encerrar) d: z.infer<typeof Encerrar>) {
    return como(u, async (tx) => { await travarCaso(tx, id, d.versao); await mudar(tx, id, { causa_raiz_id: d.causa_raiz_id, custo: d.custo, situacao: 'encerrado' }); return { ok: true }; });
  }

  /** O cliente respondeu por telefone ou pelo representante se a solução serviu. "Não" reabre. */
  @Perfis('atendimento', 'diretora') @Post('casos/:id/aceite')
  aceite(@Eu() u: Usuario, @Id() id: string, @Corpo(Aceite) d: z.infer<typeof Aceite>) {
    return como(u, async (tx) => {
      const c = await travarCaso(tx, id);
      if (c.situacao !== 'encerrado') throw new BadRequestException({ mensagem: 'A pergunta ao cliente é feita depois de encerrar.' });
      if (!d.aceitou) await tx.motivo(d.comentario);
      await mudar(tx, id, { cliente_aceitou: d.aceitou, ...(d.aceitou ? {} : { situacao: 'analise' }) });
      return { ok: true };
    });
  }

  @Perfis('atendimento', 'diretora') @Post('casos/:id/cancelar')
  cancelar(@Eu() u: Usuario, @Id() id: string, @Corpo(Motivo) d: z.infer<typeof Motivo>) {
    return como(u, async (tx) => { await travarCaso(tx, id, d.versao); await tx.motivo(d.motivo); await mudar(tx, id, { motivo_fim: d.motivo, situacao: 'cancelado' }); return { ok: true }; });
  }

  @Perfis('atendimento', 'diretora') @Post('casos/:id/unir')
  unir(@Eu() u: Usuario, @Id() id: string, @Corpo(Unir) d: z.infer<typeof Unir>) {
    return como(u, async (tx) => {
      if (id === d.destino) throw new BadRequestException({ mensagem: 'Escolha outro caso.' });
      // Trava os dois sempre na mesma ordem, para duas uniões ao mesmo tempo não se cruzarem.
      for (const x of [id, d.destino].sort()) await travarCaso(tx, x);
      await travarCaso(tx, id, d.versao);
      if (await tx.um('select 1 from crm.caso where unido_a = $1', [id])) throw new BadRequestException({ mensagem: 'Este caso já recebeu outros. Una o mais novo a ele.' });
      await mudar(tx, id, { unido_a: d.destino, situacao: 'unido' });
      return { id: d.destino };
    });
  }

  @Perfis('representante', 'gerente', 'diretora', 'atendimento', 'qualidade') @Post('casos/:id/mensagens')
  mensagem(@Eu() u: Usuario, @Id() id: string, @Corpo(Mensagem) d: z.infer<typeof Mensagem>) {
    return como(u, async (tx) => {
      const c = await travarOuLer(tx, id, u);
      if (d.tipo !== 'comentario' && !['atendimento', 'diretora'].includes(u.perfil)) throw new BadRequestException({ mensagem: 'Quem responde ao cliente é o atendimento. Deixe um comentário interno.' });
      if (d.tipo !== 'comentario' && ['encerrado', 'unido', 'cancelado', 'novo'].includes(c.situacao)) throw new BadRequestException({ mensagem: c.situacao === 'novo' ? 'Assuma o caso antes de responder.' : 'Este caso não está aberto.' });
      if (d.tipo === 'resposta' && c.canal === 'reclame_aqui' && (await tx.um<{ l: boolean }>(`select crm.integracao_ligada('reclame_aqui') as l`))!.l) throw new BadRequestException({ mensagem: 'Neste caso, use Publicar no Reclame Aqui.' });
      return tx.um('insert into crm.caso_evento (caso_id, tipo, texto, publico, autor_id) values ($1,$2,$3,$4,$5) returning id', [id, d.tipo, d.texto, d.tipo !== 'comentario', u.id]);
    });
  }

  /** O texto só sai depois desta confirmação. Quem publica é o processo de tarefas. */
  @Perfis('atendimento', 'diretora') @Post('casos/:id/publicar')
  publicar(@Eu() u: Usuario, @Id() id: string, @Corpo(z.object({ texto: texto(10, 5000) })) d: { texto: string }) {
    return como(u, async (tx) => ({ id: (await tx.um<{ id: string }>('select crm.publicar_resposta($1, $2) as id', [id, d.texto]))!.id }));
  }
  @Perfis('atendimento') @Get('casos/:id/remetente')
  remetente(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => { const r = await tx.um('select * from crm.caso_remetente($1)', [id]); if (!r) throw new NotFoundException(); return r; });
  }
  @Perfis('atendimento') @Get('casos/:id/consumidor')
  consumidor(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      const c = await tx.um('select consumidor_id from crm.caso where id = $1', [id]);
      if (!c?.consumidor_id) throw new NotFoundException();
      return tx.um('select * from crm.consumidor_ver($1)', [c.consumidor_id]);
    });
  }
  @Perfis('atendimento') @Post('casos/:id/consumidor/anonimizar')
  anonimizar(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      const c = await tx.um('select consumidor_id from crm.caso where id = $1', [id]);
      if (!c?.consumidor_id) throw new NotFoundException();
      await tx.roda('select crm.consumidor_anonimizar($1)', [c.consumidor_id]);
      return { ok: true };
    });
  }
}

async function travarOuLer(tx: Tx, id: string, u: Usuario) {
  // "for update" exige permissão de alterar; representante só lê o caso.
  if (u.perfil !== 'representante') return travarCaso(tx, id);
  const c = await tx.um('select * from crm.caso where id = $1', [id]);
  if (!c) throw new NotFoundException();
  return c;
}

export const pedidosParaCaso = (tx: Tx, conta: string) => tx.todos(`select p.id, p.numero, p.codigo_externo, p.data, p.situacao,
    (select jsonb_agg(jsonb_build_object('id', i.id, 'artigo', a.nome, 'cor', c.nome, 'unidade', i.unidade, 'quantidade', i.quantidade::text,
        'lotes', coalesce((select jsonb_agg(distinct jsonb_build_object('id', l.id, 'codigo', l.codigo)) from crm.entrega_item e join crm.entrega_item_lote x on x.entrega_item_id = e.id join crm.lote l on l.id = x.lote_id where e.pedido_item_id = i.id), '[]')) order by i.ordem)
     from crm.pedido_item i join crm.artigo a on a.id = i.artigo_id join crm.artigo_cor c on c.id = i.cor_id where i.pedido_id = p.id) as itens
  from crm.pedido p where p.conta_id = $1 and p.situacao not in ('rascunho','em_aprovacao','cancelado') order by p.data desc, p.numero desc limit 40`, [conta]);
