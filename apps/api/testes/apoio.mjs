import { createHmac } from 'node:crypto';
import pg from 'pg';

const RAIZ = process.env.TESTE_BANCO_URL ?? 'postgres://postgres:dev-local@127.0.0.1:55432/postgres';
const nome = `crm_teste_${process.pid}`;
const com = (u, p) => { const x = new URL(RAIZ); x.pathname = '/' + nome; x.username = u ?? x.username; x.password = p ?? x.password; return x.href; };
export const DONO = com();
Object.assign(process.env, { NODE_ENV: 'test', APP_URL: 'http://crm.teste', PORT: '0', BANCO_APP_URL: com('crm_app', 'teste-app'), BANCO_AUTH_URL: com('crm_auth', 'teste-auth'), SEGREDO_SESSAO: 'segredo-so-para-testes-0123456789abcdef' });

export const SENHA = 'Tecelagem#Forte42';
export let base, dono;
let app;
export async function subir() {
  const r = new pg.Client({ connectionString: RAIZ }); await r.connect();
  await r.query(`create database ${nome}`);
  // Papéis são do servidor inteiro: arquivos de teste em paralelo migram um de cada vez.
  await r.query('select pg_advisory_lock(72020)');
  const { migrar } = await import('../dist/banco/migrar.js');
  await migrar(DONO, process.env.BANCO_APP_URL, process.env.BANCO_AUTH_URL);
  await r.end();
  dono = new pg.Client({ connectionString: DONO }); await dono.connect();
  const { criarApp } = await import('../dist/app.js');
  app = await criarApp(); await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
}
export async function descer() {
  await app.close(); await dono.end();
  const { poolApp, poolAuth } = await import('../dist/banco/banco.js');
  await poolApp.end(); await poolAuth.end();
  const r = new pg.Client({ connectionString: RAIZ }); await r.connect();
  await r.query(`drop database ${nome} with (force)`); await r.end();
}

function totp(uri, passo = 0) {
  const s = new URL(uri).searchParams.get('secret'); let bits = '';
  for (const c of s.replace(/=+$/, '')) bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  const k = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const t = Buffer.alloc(8); t.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + passo));
  const h = createHmac('sha1', k).update(t).digest(), o = h.at(-1) & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
export { totp };

/** Cliente HTTP com cookies, como um navegador. */
export class Navegador {
  cookies = new Map();
  async pede(metodo, rota, corpo, extra = {}) {
    const form = corpo instanceof FormData;
    const r = await fetch(base + rota, { method: metodo, redirect: 'manual', body: corpo === undefined ? undefined : form ? corpo : JSON.stringify(corpo),
      headers: { origin: 'http://crm.teste', cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '), ...(corpo !== undefined && !form ? { 'content-type': 'application/json' } : {}), ...extra } });
    for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split(/=(.*)/s); if (/max-age=0/i.test(c)) this.cookies.delete(k); else this.cookies.set(k, v); }
    const t = await r.text(); let d; try { d = t ? JSON.parse(t) : null; } catch { d = t; }
    return { status: r.status, d, h: r.headers };
  }
  get = (r) => this.pede('GET', r); post = (r, c = {}) => this.pede('POST', r, c); put = (r, c) => this.pede('PUT', r, c); patch = (r, c) => this.pede('PATCH', r, c); del = (r) => this.pede('DELETE', r);
}

let n = 0;
export async function pessoa(perfil, regioes = [], ufs = []) {
  const { identidade } = await import('../dist/acesso/identidade.js');
  const ctx = await identidade.$context, email = `p${++n}@teste.com`, nome = `Pessoa ${perfil} ${n}`;
  const a = await ctx.internalAdapter.createUser({ name: nome, email, emailVerified: true }, { method: 'admin' });
  await ctx.internalAdapter.linkAccount({ userId: a.id, providerId: 'credential', accountId: a.id, password: await ctx.password.hash(SENHA) });
  const { rows } = await dono.query('insert into crm.usuario (auth_id, nome, email, perfil) values ($1,$2,$3,$4) returning id', [a.id, nome, email, perfil]);
  for (const [i, r] of regioes.entries()) await dono.query('insert into crm.representante_regiao values ($1,$2,$3)', [rows[0].id, r, i === 0]);
  for (const u of ufs) await dono.query('insert into crm.representante_uf values ($1,$2)', [rows[0].id, u]);
  return { id: rows[0].id, email, nome };
}
export async function entrar(p, segundoFator = false) {
  const nav = new Navegador();
  const r = await nav.post('/auth/sign-in/email', { email: p.email, password: SENHA });
  if (r.status !== 200) throw new Error(`login ${r.status} ${JSON.stringify(r.d)}`);
  if (segundoFator) {
    const e = await nav.post('/auth/two-factor/enable', { password: SENHA });
    p.uri = e.d.totpURI; p.reserva = e.d.backupCodes;
    const v = await nav.post('/auth/two-factor/verify-totp', { code: totp(p.uri) });
    if (v.status !== 200) throw new Error(`2fa ${v.status} ${JSON.stringify(v.d)}`);
  }
  return nav;
}
export async function regiao(nome, gerente, ufs) {
  const { rows } = await dono.query('insert into crm.regiao (nome, gerente_id) values ($1,$2) returning id', [nome, gerente]);
  for (const u of ufs) await dono.query('insert into crm.regiao_uf values ($1,$2)', [rows[0].id, u]);
  return rows[0].id;
}
const { digitosCnpj } = await import('../dist/contas/cnpj.js');
let c = 0;
export const cnpj = () => { const b = 'T' + String(++c).padStart(7, '0') + '0001'; return b + digitosCnpj(b); };
export const conta = (x = {}) => ({ cnpj: cnpj(), razao_social: 'Teste Confecções Ltda', nome_fantasia: `Cliente ${c}`, tipo: 'confeccao', segmentos: ['praia'], uf: 'SP', cidade: 'São Paulo', ...x });
export const dia = (d) => new Date(Date.now() - 3 * 3600e3 + d * 864e5).toISOString().slice(0, 10);

/** Duas regiões, dois gerentes, três representantes, diretora e administrador, todos logados. */
export async function cenario() {
  const g1 = await pessoa('gerente'), g2 = await pessoa('gerente');
  const r1 = await regiao('Um', g1.id, ['SP', 'MS']), r2 = await regiao('Dois', g2.id, ['SC', 'PR']);
  const p = { g1, g2, a: await pessoa('representante', [r1], ['SP']), b: await pessoa('representante', [r1], ['SP']), c: await pessoa('representante', [r2], ['SC']), dir: await pessoa('diretora'), adm: await pessoa('administrador'), at: await pessoa('atendimento'), q: await pessoa('qualidade'), mk: await pessoa('marketing') };
  const nav = {};
  for (const [k, v] of Object.entries(p)) nav[k] = await entrar(v, ['g1', 'g2', 'dir', 'adm'].includes(k));
  const art = (await nav.dir.post('/artigos', { codigo: 'PF190', nome: 'Praia Fit 190', unidade: 'm', cores: ['Coral', 'Areia'] })).d.id;
  const peca = (await nav.dir.post('/artigos', { codigo: 'BIQ', nome: 'Biquíni', unidade: 'pc', exige_lote: false, cores: ['Coral'] })).d.id;
  const arts = (await nav.dir.get('/artigos')).d;
  const cor = (id, nome) => arts.find((x) => x.id === id).cores.find((x) => x.nome === nome).id;
  const cond = (await nav.dir.post('/condicoes', { nome: '30 dias' })).d.id;
  const t = (await nav.dir.post('/tabelas', { nome: 'Base', inicio: dia(0), itens: [{ artigo_id: art, preco: '39.90' }, { artigo_id: peca, preco: '60' }] })).d.id;
  const pub = await nav.dir.post(`/tabelas/${t}/publicar`);
  if (pub.status !== 201) throw new Error(JSON.stringify(pub));
  const novaConta = async (quem, x) => { const r = await nav[quem].post('/contas', conta(x)); if (r.status !== 201) throw new Error(JSON.stringify(r.d)); return r.d.id; };
  const pedido = (conta_id, x = {}) => ({ conta_id, condicao_id: cond, data_prometida: dia(10), desconto_pct: '0', itens: [{ artigo_id: art, cor_id: cor(art, 'Coral'), quantidade: '100' }], ...x });
  const criar = async (quem, conta_id, x) => { const r = await nav[quem].post('/pedidos', pedido(conta_id, x)); if (r.status !== 201) throw new Error(JSON.stringify(r.d)); return r.d.id; };
  const confirmar = async (quem, id) => { const v = await nav[quem].get(`/pedidos/${id}`); return nav[quem].post(`/pedidos/${id}/confirmar`, { versao: v.d.versao }); };
  return { p, nav, r1, r2, art, peca, cor, cond, novaConta, pedido, criar, confirmar };
}
