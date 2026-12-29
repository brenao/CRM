import { createHash, randomBytes } from 'node:crypto';
import { BadRequestException, Controller, Delete, Get, NotFoundException, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { como, poolApp, poolAuth, type Usuario } from '../banco/banco.js';
import { ambiente } from '../comum/ambiente.js';
import { Consulta, Corpo, Id, pagina, texto } from '../comum/http.js';
import { Eu, EXIGEM_SEGUNDO_FATOR, Perfis, Publica, QualquerPerfil, SemSegundoFator } from './guarda.js';
import { auditarEvento, identidade } from './identidade.js';

export const resumo = (t: string) => createHash('sha256').update(t).digest('hex');
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Link inválido.');
const Senha = z.object({ token, senha: z.string().min(12, 'Use ao menos 12 caracteres.').max(128) });
const Token = z.object({ token });
const FiltroAuditoria = z.object({ tabela: texto(1, 60).optional(), registro: texto(1, 60).optional(), pagina });

/** Link de uso único para definir a senha. O administrador nunca conhece a senha de ninguém. */
export async function criarConvite(u: Usuario, usuarioId: string) {
  const segredo = randomBytes(32).toString('base64url');
  await como(u, async (tx) => {
    await tx.roda('update crm.convite set expira_em = now() where usuario_id = $1 and usado_em is null and expira_em > now()', [usuarioId]);
    await tx.roda(`insert into crm.convite (usuario_id, token_hash, expira_em, criado_por) values ($1, $2, now() + interval '48 hours', $3)`, [usuarioId, resumo(segredo), u.id]);
  });
  // O segredo vai depois do #, que o navegador não envia ao servidor nem grava em registros de acesso.
  return `${ambiente.APP_URL}/convite#${segredo}`;
}

export const encerrarSessoes = (authId: string) => poolAuth.query('delete from session where "userId" = $1', [authId]);

@Controller('saude')
export class SaudeController {
  @Publica() @Get()
  async saude() { await poolApp.query('select 1'); return { ok: true }; }
}

@Controller()
export class AcessoController {
  @QualquerPerfil() @SemSegundoFator() @Get('eu')
  async eu(@Eu() u: Usuario) {
    const { rows } = await poolAuth.query('select count(*)::int as n from "twoFactor" where "userId" = (select "userId" from session where id = $1) and verified', [u.sessao]);
    return { id: u.id, nome: u.nome, email: u.email, perfil: u.perfil, segundoFator: rows[0].n > 0 && u.segundoFator, precisaSegundoFator: EXIGEM_SEGUNDO_FATOR.includes(u.perfil) && !u.segundoFator };
  }

  @Publica() @Post('convites/consultar')
  async consultar(@Corpo(Token) d: z.infer<typeof Token>) {
    const { rows } = await poolApp.query('select nome, email from crm.convite_valido($1)', [resumo(d.token)]);
    if (!rows[0]) throw new NotFoundException({ mensagem: 'Este link já foi usado ou venceu. Peça outro ao administrador.' });
    return rows[0];
  }

  @Publica() @Post('convites/aceitar')
  async aceitar(@Corpo(Senha) d: z.infer<typeof Senha>, @Req() req: Request) {
    const h = resumo(d.token);
    const previo = (await poolApp.query('select nome, email from crm.convite_valido($1)', [h])).rows[0];
    if (!previo) throw new NotFoundException({ mensagem: 'Este link já foi usado ou venceu. Peça outro ao administrador.' });
    const { rows: [tipo] } = await poolApp.query('select crm.convite_do_portal($1) as portal', [h]);
    if (senhaFraca(d.senha, previo)) throw new BadRequestException({ mensagem: 'Escolha uma senha mais difícil.', campos: { senha: 'Evite seu nome, seu e-mail, a palavra Rosset e sequências.' } });
    const ctx = await identidade.$context;
    const hash = await ctx.password.hash(d.senha);
    const c = (await poolApp.query('select * from crm.convite_consumir($1)', [h])).rows[0];
    if (!c) throw new NotFoundException({ mensagem: 'Este link já foi usado ou venceu. Peça outro ao administrador.' });
    if (c.auth_id) {
      await ctx.internalAdapter.updatePassword(c.auth_id, hash);
      await encerrarSessoes(c.auth_id);
    } else {
      const novo = await ctx.internalAdapter.createUser({ name: c.nome, email: c.email, emailVerified: true }, { method: 'admin' });
      await ctx.internalAdapter.linkAccount({ userId: novo.id, providerId: 'credential', accountId: novo.id, password: hash });
      await poolApp.query('select crm.convite_vincular($1, $2)', [h, novo.id]);
    }
    await auditarEvento(c.usuario_id, req.ip ?? '', 'definiu a senha');
    return { email: c.email, portal: tipo.portal as boolean };
  }

  @Perfis('administrador') @Post('usuarios/:id/convite')
  async convite(@Eu() u: Usuario, @Id() id: string) {
    const existe = await como(u, (tx) => tx.um('select 1 from crm.usuario where id = $1 and ativo', [id]));
    if (!existe) throw new NotFoundException();
    return { link: await criarConvite(u, id) };
  }

  /** Para quem perdeu o celular. Derruba as sessões; no próximo acesso o CRM pede novo cadastro. */
  @Perfis('administrador') @Delete('usuarios/:id/segundo-fator')
  async zerarSegundoFator(@Eu() u: Usuario, @Id() id: string) {
    if (id === u.id) throw new BadRequestException({ mensagem: 'Peça a outro administrador para fazer isto.' });
    const alvo = await como(u, (tx) => tx.um<{ auth_id: string }>('select auth_id from crm.usuario where id = $1', [id]));
    if (!alvo?.auth_id) throw new NotFoundException();
    await poolAuth.query('delete from "twoFactor" where "userId" = $1', [alvo.auth_id]);
    await poolAuth.query('update "user" set "twoFactorEnabled" = false where id = $1', [alvo.auth_id]);
    await encerrarSessoes(alvo.auth_id);
    await auditarEvento(u.id, u.ip, 'zerou segundo fator', { usuario: id });
    return { ok: true };
  }

  @Perfis('administrador') @Get('auditoria')
  auditoria(@Eu() u: Usuario, @Consulta(FiltroAuditoria) f: z.infer<typeof FiltroAuditoria>) {
    return como(u, async (tx) => ({
      itens: await tx.todos(`select a.id, a.em, crm.nome_usuario(a.usuario_id) as autor, a.ip, a.acao, a.tabela, a.registro, a.antes, a.depois from crm.auditoria a
        where ($1::text is null or a.tabela = $1) and ($2::text is null or a.registro = $2) order by a.id desc limit 50 offset $3`, [f.tabela ?? null, f.registro ?? null, (f.pagina - 1) * 50]),
    }));
  }
}


function senhaFraca(s: string, u: { nome: string; email: string }) {
  const b = s.toLowerCase();
  const partes = [...u.nome.toLowerCase().split(/\s+/), u.email.split('@')[0] ?? '', 'rosset'].filter((p) => p.length > 3);
  return new Set(b).size < 6 || partes.some((p) => b.includes(p)) || /(0123|1234|2345|3456|4567|5678|6789|abcd|qwert|senha|password)/.test(b);
}
