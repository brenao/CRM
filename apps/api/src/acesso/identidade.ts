import { createHmac } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { twoFactor } from 'better-auth/plugins';
import { ambiente, producao } from '../comum/ambiente.js';
import { poolApp, poolAuth } from '../banco/banco.js';

const FALHAS_MAX = 8;
const JANELA = '15 minutes';
const resumoEmail = (e: string) => createHmac('sha256', ambiente.SEGREDO_SESSAO).update(e.trim().toLowerCase()).digest('hex');
export const auditarEvento = (usuario: string | null, ip: string, acao: string, detalhe: object = {}) =>
  poolApp.query('select crm.auditar_evento($1,$2,$3,$4)', [usuario, ip, acao, detalhe]);

/** Só estas rotas do serviço de identidade ficam abertas. Cadastro livre, troca de e-mail etc. não existem. */
export const ROTAS_IDENTIDADE = new Set([
  '/sign-in/email', '/sign-out', '/change-password',
  '/two-factor/enable', '/two-factor/verify-totp', '/two-factor/verify-backup-code', '/two-factor/generate-backup-codes',
]);

export const ROTAS_PORTAL = new Set(['/sign-in/email', '/sign-out', '/change-password']);

/** Equipe e portal do cliente têm acessos separados: outro cookie, outro segredo e outra regra de quem entra. */
const criar = (portal: boolean) => betterAuth({
  appName: 'CRM Rosset',
  baseURL: ambiente.APP_URL,
  basePath: portal ? '/api/portal/auth' : '/api/auth',
  secret: portal ? createHmac('sha256', ambiente.SEGREDO_SESSAO).update('portal do cliente').digest('hex') : ambiente.SEGREDO_SESSAO,
  trustedOrigins: [ambiente.APP_URL],
  database: poolAuth,
  telemetry: { enabled: false },
  emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12, maxPasswordLength: 128 },
  session: { expiresIn: 60 * 60 * 12, updateAge: 60 * 30, freshAge: 60 * 10 },
  advanced: {
    useSecureCookies: producao && ambiente.APP_URL.startsWith('https://'),
    cookiePrefix: portal ? 'portal' : 'crm',
    // Cabeçalho escrito pela própria API a partir do proxy confiável; o valor enviado de fora é descartado.
    ipAddress: { ipAddressHeaders: ['x-crm-ip'] },
  },
  // Por endereço de rede. Um escritório inteiro sai pelo mesmo, então quem segura a adivinhação de senha é o bloqueio por conta, logo abaixo.
  rateLimit: { enabled: ambiente.NODE_ENV !== 'test', storage: 'database', window: 60, max: 60, customRules: { '/sign-in/email': { window: 60, max: 30 }, '/two-factor/*': { window: 60, max: 30 } } },
  plugins: portal ? [] : [twoFactor({ issuer: 'CRM Rosset', trustDeviceMaxAge: 0, accountLockout: { enabled: true, maxFailedAttempts: 8, durationSeconds: 900 } })],
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== '/sign-in/email') return;
      const { rows } = await poolAuth.query(`select count(*)::int as n from tentativa_login where email_hash = $1 and em > now() - interval '${JANELA}'`, [resumoEmail(String(ctx.body?.email ?? ''))]);
      if (rows[0].n >= FALHAS_MAX) throw new APIError('TOO_MANY_REQUESTS', { code: 'CONTA_BLOQUEADA', message: 'Muitas tentativas. Aguarde 15 minutos.' });
    }),
    after: createAuthMiddleware(async (ctx) => {
      let falhou = ctx.context.returned instanceof APIError;
      const nova = ctx.context.newSession;
      // Senha certa na porta errada vale como senha errada: cliente não entra no CRM e equipe não entra no portal.
      const quem = !falhou && nova ? (await poolApp.query(portal ? 'select id from crm.cliente_da_sessao($1)' : 'select id from crm.usuario_da_sessao($1)', [nova.user.id])).rows[0] : null;
      const recusado = !!nova && !falhou && !quem;
      if (recusado) { await ctx.context.internalAdapter.deleteSession(nova.session.token); falhou = true; }
      const ip = ctx.headers?.get('x-crm-ip') ?? '';
      if (ctx.path === '/sign-in/email') {
        const hash = resumoEmail(String(ctx.body?.email ?? ''));
        if (falhou) {
          await poolAuth.query('insert into tentativa_login (email_hash) values ($1)', [hash]);
          await poolAuth.query(`delete from tentativa_login where em < now() - interval '1 day'`);
          await auditarEvento(null, ip, 'login recusado', { conta: hash.slice(0, 12) });
        } else await poolAuth.query('delete from tentativa_login where email_hash = $1', [hash]);
      }
      if (recusado) throw new APIError('UNAUTHORIZED', { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' });
      if (quem && ['/sign-in/email', '/two-factor/verify-totp', '/two-factor/verify-backup-code'].includes(ctx.path ?? '')) await auditarEvento(quem.id, ip, portal ? 'entrou no portal' : 'entrou');
    }),
  },
});
export const identidade = criar(false);
export const identidadePortal = criar(true);
