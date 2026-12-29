import { createHash, randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, Controller, Get, Headers, HttpException, NotFoundException, Post, Put, UnauthorizedException } from '@nestjs/common';
import { z } from 'zod';
import { Eu, Perfis, Publica } from '../acesso/guarda.js';
import { como, poolApp, type Tx, type Usuario } from '../banco/banco.js';
import { Consulta, Corpo, decimal, dia, Id, opcional, pagina, texto, uf, uuid, uuidOpcional } from '../comum/http.js';
import { cnpjValido, limparCnpj } from '../contas/cnpj.js';
import { escaparLike, SEGMENTOS, TIPOS } from '../contas/contas.js';

const vazio = <T extends z.ZodType>(e: T) => z.union([z.literal(''), e]).nullish().transform((v) => (v || null) as Exclude<z.infer<T>, ''> | null);
const cnpj = z.string().nullish().transform((v) => (v ? limparCnpj(v) : null)).refine((v) => !v || cnpjValido(v), 'CNPJ inválido. Confira os números e letras.');
const email = vazio(z.email('Informe um e-mail válido.').max(200).transform((v) => v.toLowerCase()));
const Base = z.object({ empresa: texto(2, 200), cnpj, contato: texto(2, 120), email, telefone: opcional(30), cidade: opcional(120), uf, segmento: vazio(z.enum(SEGMENTOS)), volume_estimado: vazio(decimal(2, 11)), tecido: opcional(200), mensagem: opcional(2000) });
const comContato = <T extends { email: unknown; telefone: unknown }>(d: T) => !!(d.email || d.telefone), semContato = { path: ['telefone'], message: 'Informe telefone ou e-mail.' };
const Novo = Base.extend({ origem: z.enum(['feira', 'indicacao', 'representante', 'telefone'], { error: 'Escolha a origem.' }), representante_id: uuidOpcional }).refine(comContato, semContato);
const Edita = Base.extend({ versao: z.number().int() }).refine(comContato, semContato);
const DoSite = Base.extend({ chave: z.string().trim().max(80).optional() }).refine(comContato, semContato);
const MOTIVOS = ['sem_volume', 'sem_retorno', 'fora_do_perfil', 'ja_atendido'] as const;
const Etapa = z.object({ para: z.enum(['em_contato', 'qualificado', 'desqualificado']), motivo: vazio(z.enum(MOTIVOS)), nota: opcional(1000) }).refine((d) => d.para !== 'desqualificado' || d.motivo, { path: ['motivo'], message: 'Escolha o motivo.' });
const Converter = z.object({ razao_social: opcional(200), cidade: opcional(120), tipo: z.enum(TIPOS).default('confeccao'), titulo: texto(3, 140), valor: decimal(2, 11), previsao: dia, ligar: z.boolean().default(false) });
const Filtro = z.object({ q: z.string().trim().max(100).default(''), situacao: z.enum(['novo', 'em_contato', 'qualificado', 'convertido', 'desqualificado', 'abertos']).or(z.literal('')).optional(), origem: z.string().max(20).optional(), dono: z.literal('sem').or(z.literal('')).optional(), pagina });
const ABERTOS = `l.situacao in ('novo','em_contato','qualificado')`;

async function travar(tx: Tx, id: string, versao?: number) {
  const l = await tx.um('select * from crm.lead where id = $1 for update', [id]);
  if (!l) throw new NotFoundException();
  if (versao !== undefined && l.versao !== versao) throw new ConflictException({ mensagem: 'Outra pessoa alterou este lead. Atualize a página antes de salvar.' });
  return l;
}
/** A conta do CNPJ, se a pessoa pode vê-la; se não pode, só a informação de que existe. */
async function contaDoCnpj(tx: Tx, c: string | null) {
  if (!c) return { conta: null, de_outro: false };
  const conta = await tx.um('select id, nome_fantasia, cidade, uf, crm.nome_usuario(representante_id) as representante from crm.conta where cnpj = $1', [c]);
  return { conta: conta ?? null, de_outro: !conta && (await tx.um<{ s: boolean }>('select crm.cnpj_ja_cliente($1) as s', [c]))!.s };
}

@Perfis('representante', 'gerente', 'diretora')
@Controller('leads')
export class LeadsController {
  @Get()
  lista(@Eu() u: Usuario, @Consulta(Filtro) f: z.infer<typeof Filtro>) {
    return como(u, async (tx) => {
      const doc = limparCnpj(f.q), p = [f.q ? `%${escaparLike(f.q)}%` : null, doc.length > 5 ? `${doc}%` : null, f.situacao === 'abertos' ? null : f.situacao || null, f.situacao === 'abertos' ? true : null, f.origem || null, f.dono ? true : null];
      const onde = `from crm.lead l where ($1::text is null or crm.normaliza(l.empresa || ' ' || l.contato || ' ' || coalesce(l.cidade, '')) like crm.normaliza($1) or ($2::text is not null and l.cnpj like $2)) and ($3::text is null or l.situacao = $3) and ($4::boolean is null or ${ABERTOS}) and ($5::text is null or l.origem = $5) and ($6::boolean is null or (l.representante_id is null and ${ABERTOS}))`;
      return {
        total: (await tx.um<{ n: number }>(`select count(*)::int as n ${onde}`, p))!.n, por_pagina: 25,
        numeros: await tx.um(`select count(*) filter (where l.situacao = 'novo')::int as novos, count(*) filter (where l.representante_id is null and ${ABERTOS})::int as sem_dono, count(*) filter (where ${ABERTOS})::int as abertos,
          count(*) filter (where l.situacao = 'convertido' and l.criado_em > now() - interval '90 days')::int as convertidos, count(*) filter (where l.criado_em > now() - interval '90 days')::int as recebidos from crm.lead l`),
        itens: await tx.todos(`select l.id, l.empresa, l.contato, l.cidade, l.uf, l.origem, l.situacao, l.motivo, l.criado_em, l.volume_estimado, crm.nome_usuario(l.representante_id) as representante, l.cnpj is not null and exists (select 1 from crm.conta c where c.cnpj = l.cnpj) as ja_cliente ${onde} order by ${ABERTOS} desc, (l.representante_id is null) desc, l.criado_em desc limit 25 offset $7`, [...p, (f.pagina - 1) * 25]),
      };
    });
  }

  @Post()
  criar(@Eu() u: Usuario, @Corpo(Novo) d: z.infer<typeof Novo>) {
    return como(u, async (tx) => {
      const rep = u.perfil === 'representante' ? u.id : d.representante_id;
      if (rep && rep !== u.id && !(await tx.um(`select 1 from crm.usuario where id = $1 and perfil = 'representante' and ativo`, [rep]))) throw new BadRequestException({ mensagem: 'Escolha um representante da sua equipe.' });
      const r = await tx.um<{ id: string }>(`insert into crm.lead (empresa, cnpj, contato, email, telefone, cidade, uf, origem, segmento, volume_estimado, tecido, mensagem, representante_id, criado_por) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id`,
        [d.empresa, d.cnpj, d.contato, d.email, d.telefone, d.cidade, d.uf, d.origem, d.segmento, d.volume_estimado, d.tecido, d.mensagem, rep, u.id]);
      return { ...r, ...(await contaDoCnpj(tx, d.cnpj)) };
    });
  }

  /** Cada lead sem dono vai para o representante do estado com menos leads abertos. */
  @Perfis('gerente', 'diretora') @Post('distribuir')
  distribuir(@Eu() u: Usuario) {
    return como(u, async (tx) => {
      const l = await tx.todos(`select id, uf from crm.lead l where representante_id is null and ${ABERTOS} order by criado_em for update skip locked`);
      let n = 0;
      // Um a um, para o próximo já contar o que o anterior recebeu.
      for (const x of l) n += await tx.roda('update crm.lead set representante_id = crm.sugerir_representante($2) where id = $1 and crm.sugerir_representante($2) is not null', [x.id, x.uf]);
      return { distribuidos: n, sem_representante: l.length - n };
    });
  }

  @Get(':id')
  ver(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      const l = await tx.um('select l.*, crm.nome_usuario(l.representante_id) as representante, crm.nome_regiao(l.regiao_id) as regiao, crm.nome_usuario(l.criado_por) as autor from crm.lead l where l.id = $1', [id]);
      if (!l) throw new NotFoundException();
      delete l.chave;
      l.eventos = await tx.todos('select para, texto, crm.nome_usuario(autor_id) as autor, em from crm.lead_evento where lead_id = $1 order by id desc', [id]);
      l.oportunidade = await tx.um('select id, numero from crm.oportunidade where lead_id = $1', [id]);
      Object.assign(l, await contaDoCnpj(tx, l.cnpj));
      if (u.perfil !== 'representante') l.sugestao = await tx.um('select s.id, crm.nome_usuario(s.id) as nome from (select crm.sugerir_representante($1) as id) s where s.id is not null', [l.uf]);
      return l;
    });
  }

  @Put(':id')
  editar(@Eu() u: Usuario, @Id() id: string, @Corpo(Edita) d: z.infer<typeof Edita>) {
    return como(u, async (tx) => {
      await travar(tx, id, d.versao);
      await tx.roda('update crm.lead set empresa=$2, cnpj=$3, contato=$4, email=$5, telefone=$6, cidade=$7, uf=$8, segmento=$9, volume_estimado=$10, tecido=$11, mensagem=$12 where id=$1', [id, d.empresa, d.cnpj, d.contato, d.email, d.telefone, d.cidade, d.uf, d.segmento, d.volume_estimado, d.tecido, d.mensagem]);
      return contaDoCnpj(tx, d.cnpj);
    });
  }

  @Perfis('gerente', 'diretora') @Post(':id/distribuir')
  passar(@Eu() u: Usuario, @Id() id: string, @Corpo(z.object({ representante_id: uuid })) d: { representante_id: string }) {
    return como(u, async (tx) => {
      await travar(tx, id);
      if (!(await tx.um(`select 1 from crm.usuario where id = $1 and perfil = 'representante' and ativo`, [d.representante_id]))) throw new BadRequestException({ mensagem: 'Escolha um representante da sua equipe.' });
      await tx.roda('update crm.lead set representante_id = $2 where id = $1', [id, d.representante_id]);
      return { ok: true };
    });
  }

  @Post(':id/etapa')
  etapa(@Eu() u: Usuario, @Id() id: string, @Corpo(Etapa) d: z.infer<typeof Etapa>) {
    return como(u, async (tx) => { await travar(tx, id); await tx.motivo(d.nota); await tx.roda('update crm.lead set situacao = $2, motivo = $3 where id = $1', [id, d.para, d.para === 'desqualificado' ? d.motivo : null]); return { ok: true }; });
  }
  @Post(':id/notas')
  nota(@Eu() u: Usuario, @Id() id: string, @Corpo(z.object({ texto: texto(2, 1000) })) d: { texto: string }) {
    return como(u, async (tx) => { await travar(tx, id); await tx.roda('insert into crm.lead_evento (lead_id, texto, autor_id) values ($1,$2,$3)', [id, d.texto, u.id]); return { ok: true }; });
  }

  /** Vira conta, contato e oportunidade de uma vez. Se o CNPJ já é cliente, liga ao cadastro e não altera nada nele. */
  @Post(':id/converter')
  converter(@Eu() u: Usuario, @Id() id: string, @Corpo(Converter) d: z.infer<typeof Converter>) {
    return como(u, async (tx) => {
      const l = await travar(tx, id);
      if (l.situacao === 'convertido') { const o = await tx.um<{ id: string }>('select id from crm.oportunidade where lead_id = $1', [id]); return { conta_id: l.conta_id, oportunidade_id: o?.id, nova: false }; }
      if (l.situacao !== 'qualificado') throw new BadRequestException({ mensagem: 'Qualifique o lead antes de converter.' });
      if (!l.cnpj) throw new BadRequestException({ mensagem: 'Informe o CNPJ do lead antes de converter.' });
      // Duas conversões do mesmo CNPJ ao mesmo tempo passam uma de cada vez.
      await tx.roda('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`cnpj:${l.cnpj}`]);
      const { conta, de_outro } = await contaDoCnpj(tx, l.cnpj);
      if (de_outro) throw new ConflictException({ mensagem: 'Este CNPJ já é cliente de outra carteira. Fale com a gerência antes de seguir.' });
      if (conta && !d.ligar) throw new ConflictException({ mensagem: `Este CNPJ já é o cliente ${conta.nome_fantasia}. Confirme para ligar o lead a ele.`, conta });
      const conta_id: string = conta?.id ?? (await tx.um<{ id: string }>(`insert into crm.conta (cnpj, razao_social, nome_fantasia, tipo, segmentos, uf, cidade, representante_id) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
        [l.cnpj, d.razao_social ?? l.empresa, l.empresa, d.tipo, [l.segmento], l.uf, faltando(d.cidade ?? l.cidade), l.representante_id]))!.id;
      let k = await tx.um<{ id: string }>(`select id from crm.contato where conta_id = $1 and anonimizado_em is null and (lower(email) = $2 or regexp_replace(telefone, '\\D', '', 'g') = nullif(regexp_replace($3, '\\D', '', 'g'), '')) limit 1`, [conta_id, l.email, l.telefone ?? '']);
      k ??= await tx.um<{ id: string }>(`insert into crm.contato (conta_id, nome, papel, email, telefone, principal) values ($1,$2,'compras',$3,$4,$5) returning id`, [conta_id, l.contato, l.email, l.telefone, !conta]);
      const o = await tx.um<{ id: string }>('insert into crm.oportunidade (titulo, conta_id, contato_id, lead_id, representante_id, regiao_id, valor, previsao) select $1, c.id, $2, $3, c.representante_id, c.regiao_id, $4, $5 from crm.conta c where c.id = $6 returning id', [d.titulo, k!.id, id, d.valor, d.previsao, conta_id]);
      await tx.motivo(conta ? `Ligado ao cliente ${conta.nome_fantasia}` : null);
      await tx.roda(`update crm.lead set situacao = 'convertido', conta_id = $2, convertido_em = now() where id = $1`, [id, conta_id]);
      return { conta_id, oportunidade_id: o!.id, nova: !conta };
    });
  }
}
function faltando(cidade: string | null) {
  if (!cidade) throw new BadRequestException({ mensagem: 'Confira os campos destacados.', campos: { cidade: 'Informe a cidade.' } });
  return cidade;
}

const resumo = (s: string) => createHash('sha256').update(s).digest('hex');
/** Endereço que o servidor do site da empresa chama. A chave nunca vai no navegador do visitante. */
@Controller('entrada')
export class EntradaController {
  @Publica() @Post('leads')
  async lead(@Headers('authorization') aut: string | undefined, @Corpo(DoSite) d: z.infer<typeof DoSite>) {
    const m = /^Bearer (site_[A-Za-z0-9_-]{43})$/.exec(aut ?? '');
    if (!m) throw new UnauthorizedException({ mensagem: 'Chave do site inválida.' });
    const r = (await poolApp.query('select crm.lead_do_site($1, $2) as r', [resumo(m[1]!), d])).rows[0].r;
    if (r === 'recusada') throw new UnauthorizedException({ mensagem: 'Chave do site inválida.' });
    if (r === 'excesso') throw new HttpException({ mensagem: 'Muitos envios. Tente mais tarde.' }, 429);
    // Não conta se a empresa já existe: quem está de fora não deve descobrir a carteira.
    return { recebido: true };
  }
}
@Perfis('administrador')
@Controller('chaves-site')
export class ChavesSiteController {
  @Get() lista(@Eu() u: Usuario) { return como(u, (tx) => tx.todos('select id, nome, ativa, usada_em, criado_em from crm.chave_site order by criado_em desc')); }
  @Post()
  criar(@Eu() u: Usuario, @Corpo(z.object({ nome: texto(2, 80) })) d: { nome: string }) {
    const chave = `site_${randomBytes(32).toString('base64url')}`;
    return como(u, async (tx) => { await tx.roda('insert into crm.chave_site (nome, chave_hash) values ($1, $2)', [d.nome, resumo(chave)]); return { chave }; });
  }
  @Post(':id/desativar')
  desativar(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => { if (!(await tx.roda('update crm.chave_site set ativa = false where id = $1', [id]))) throw new NotFoundException(); return { ok: true }; });
  }
}
