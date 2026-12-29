import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

/** Executor de migrações. Usa a conta dona do banco, que a API nunca recebe. */
export async function migrar(url: string, appUrl: string, authUrl: string) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query('select pg_advisory_lock(72019)');
    for (const u of [appUrl, authUrl]) {
      const { username, password } = new URL(u);
      const nome = decodeURIComponent(username);
      if (!['crm_app', 'crm_auth'].includes(nome)) throw new Error(`Papel inesperado na URL do banco: ${nome}`);
      const existe = (await c.query('select 1 from pg_roles where rolname = $1', [nome])).rowCount;
      const verbo = existe ? 'alter' : 'create';
      const { rows } = await c.query(`select format('${verbo} role %I with login nosuperuser nobypassrls nocreatedb nocreaterole password %L', $1::text, $2::text) as sql`, [nome, decodeURIComponent(password)]);
      await c.query(rows[0].sql);
    }
    // Papéis sem login que a aplicação assume para o portal e para as tarefas. Ficam fora da cópia do banco, então são conferidos sempre.
    for (const papel of ['crm_portal', 'crm_tarefas']) {
      if (!(await c.query('select 1 from pg_roles where rolname = $1', [papel])).rowCount) await c.query(`create role ${papel} nologin`);
      await c.query(`grant ${papel} to crm_app with inherit false, set true`);
    }
    await c.query('create table if not exists public.migracao (nome text primary key, resumo text not null, em timestamptz not null default now())');
    const pasta = new URL('../../migracoes/', import.meta.url);
    for (const nome of (await readdir(pasta)).filter((f) => f.endsWith('.sql')).sort()) {
      const sql = await readFile(new URL(nome, pasta), 'utf8');
      const resumo = createHash('sha256').update(sql).digest('hex');
      const feita = (await c.query('select resumo from public.migracao where nome = $1', [nome])).rows[0];
      if (feita) {
        if (feita.resumo !== resumo) throw new Error(`A migração ${nome} mudou depois de aplicada. Crie uma nova.`);
        continue;
      }
      await c.query('begin');
      try {
        await c.query(sql);
        await c.query('insert into public.migracao (nome, resumo) values ($1, $2)', [nome, resumo]);
        await c.query('commit');
      } catch (e) { await c.query('rollback'); throw new Error(`${nome}: ${(e as Error).message}`, { cause: e }); }
      console.log(`aplicada: ${nome}`);
    }
  } finally { await c.end(); }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).slice(-2).join('/'))) {
  const { BANCO_MIGRACAO_URL, BANCO_APP_URL, BANCO_AUTH_URL } = process.env;
  if (!BANCO_MIGRACAO_URL || !BANCO_APP_URL || !BANCO_AUTH_URL) { console.error('Defina BANCO_MIGRACAO_URL, BANCO_APP_URL e BANCO_AUTH_URL.'); process.exit(1); }
  migrar(BANCO_MIGRACAO_URL, BANCO_APP_URL, BANCO_AUTH_URL).then(() => console.log('banco em dia'), (e) => { console.error(e.message); process.exit(1); });
}
