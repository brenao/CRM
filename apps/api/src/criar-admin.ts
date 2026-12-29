import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';

/** Primeiro acesso: cria o administrador e mostra um link de uso único. Usa a conta dona do banco. */
const [nome, email] = process.argv.slice(2);
const { BANCO_MIGRACAO_URL, APP_URL } = process.env;
if (!nome || !email?.includes('@') || !BANCO_MIGRACAO_URL || !APP_URL) {
  console.error('Uso: npm run admin -- "Nome Sobrenome" email@empresa.com.br');
  process.exit(1);
}
const c = new pg.Client({ connectionString: BANCO_MIGRACAO_URL });
await c.connect();
const existe = await c.query(`select 1 from crm.usuario where perfil = 'administrador' and ativo and auth_id is not null`);
if (existe.rowCount) { console.error('Já existe um administrador com senha. Peça a ele um novo link em Usuários.'); process.exit(1); }
const segredo = randomBytes(32).toString('base64url');
const { rows } = await c.query(`insert into crm.usuario (nome, email, perfil) values ($1, lower($2), 'administrador') on conflict (email) do update set nome = excluded.nome returning id`, [nome, email]);
await c.query(`insert into crm.convite (usuario_id, token_hash, expira_em) values ($1, $2, now() + interval '48 hours')`, [rows[0].id, createHash('sha256').update(segredo).digest('hex')]);
await c.end();
console.log(`Abra em até 48 horas para criar a senha:\n${APP_URL}/convite#${segredo}`);
