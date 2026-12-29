// Cópia de segurança cifrada do banco.
//   npm run copia                        cria copias/crm-AAAA-MM-DD-HHMM.copia
//   npm run copia:testar [arquivo]       restaura em um banco descartável e confere tabela por tabela
//   npm run copia:restaurar -- arquivo   restaura no banco deste computador, só se ele estiver vazio
import { spawn, spawnSync } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import './ambiente.mjs';

const raiz = fileURLToPath(new URL('../', import.meta.url)), pasta = process.env.COPIA_PASTA || join(raiz, 'copias'), MARCA = Buffer.from('CRMCOPIA1'), INICIO = MARCA.length + 28;
const [comando = 'criar', alvo] = process.argv.slice(2), segredo = process.env.COPIA_SEGREDO;
const parar = (m) => { console.error(m); process.exit(1); };
if (!segredo || segredo.length < 32) parar('Falta COPIA_SEGREDO. Rode "npm run preparar".');
const docker = (...a) => { const r = spawnSync('docker', a, { cwd: raiz, encoding: 'utf8', maxBuffer: 1e8 }); if (r.status) throw new Error((r.stderr || r.error?.message || 'docker falhou').trim().slice(0, 1500)); return r.stdout.trim(); };
const banco = () => docker('compose', 'ps', '-q', 'banco') || parar('O banco não está no ar. Rode "npm run banco".');
const sql = (c, db, q) => docker('exec', c, 'psql', '-U', 'crm_dono', '-d', db, '-v', 'ON_ERROR_STOP=1', '-Atc', q);
const termina = (p, nome) => new Promise((ok, erro) => { let e = ''; p.stderr.on('data', (d) => { e = (e + d).slice(-1500); }); p.on('error', erro); p.on('close', (c) => (c ? erro(new Error(`${nome}: ${e.trim() || `saiu com ${c}`}`)) : ok())); });
const chave = (sal) => scryptSync(segredo, sal, 32);
const nada = () => new Writable({ write: (_b, _e, f) => f() });
const TABELAS = "select n.nspname || '.' || c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname not in ('pg_catalog','information_schema','pg_toast') order by 1";
const consulta = (tabelas) => tabelas.map((x) => { const q = x.split('.').map((p) => `"${p}"`).join('.'); return `select '${x}', count(*), coalesce(md5(string_agg(md5(t::text), '' order by md5(t::text))), '') from ${q} t`; }).join(' union all ');
const ler = (linhas) => new Map(linhas.map((l) => { const [n, q, r] = l.split('|'); return [n, `${q}|${r}`]; }));
const contar = (c, db) => ler(sql(c, db, consulta(sql(c, db, TABELAS).split('\n').filter(Boolean))).split('\n'));
/** Sessão parada em um instante do banco, para comparar a cópia mesmo com gente usando o CRM. */
function instante(c) {
  const p = spawn('docker', ['exec', '-i', c, 'psql', '-U', 'crm_dono', '-d', 'crm', '-qAt', '-v', 'ON_ERROR_STOP=1'], { stdio: ['pipe', 'pipe', 'inherit'] });
  let texto = '', avisa; p.stdout.on('data', (d) => { texto += d; avisa?.(); });
  const pede = async (q) => { p.stdin.write(`${q};\n\\echo FIM\n`); while (!/(^|\n)FIM\n/.test(texto)) await new Promise((ok, erro) => { avisa = ok; p.once('close', () => erro(new Error('A sessão do banco caiu.'))); }); const [r] = texto.split(/(?:^|\n)FIM\n/); texto = ''; return r.split('\n').filter(Boolean); };
  return { pede, fim: () => p.stdin.end() };
}

async function criar(foto) {
  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const sal = randomBytes(16), iv = randomBytes(12), cifra = createCipheriv('aes-256-gcm', chave(sal), iv), fim = join(pasta, `crm-${new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', '')}.copia`), parcial = `${fim}.parcial`;
  const p = spawn('docker', ['exec', banco(), 'pg_dump', '-U', 'crm_dono', '-Fc', ...(foto ? [`--snapshot=${foto}`] : []), 'crm'], { stdio: ['ignore', 'pipe', 'pipe'] }), ok = termina(p, 'pg_dump');
  const saida = createWriteStream(parcial, { mode: 0o600 });
  saida.write(Buffer.concat([MARCA, sal, iv]));
  try {
    // A assinatura vai no fim: um arquivo cortado ou alterado não passa na conferência.
    await Promise.all([pipeline(p.stdout, cifra, new Transform({ transform: (b, _e, f) => f(null, b), flush(f) { this.push(cifra.getAuthTag()); f(); } }), saida), ok]);
    renameSync(parcial, fim);
  } catch (e) { rmSync(parcial, { force: true }); throw e; }
  // Só apaga cópias antigas depois de a nova estar pronta.
  const manter = Math.max(3, Number(process.env.COPIA_MANTER) || 30);
  for (const f of readdirSync(pasta).filter((x) => /^crm-[\d-]+\.copia$/.test(x)).sort().slice(0, -manter)) rmSync(join(pasta, f));
  console.log(`Cópia pronta: ${fim} (${(statSync(fim).size / 1e6).toFixed(1)} MB)`);
  return fim;
}
async function abrir(arquivo, destino) {
  const t = statSync(arquivo).size; if (t < INICIO + 16) throw new Error('Arquivo incompleto.');
  const h = await open(arquivo), c = Buffer.alloc(INICIO), tag = Buffer.alloc(16);
  try { await h.read(c, 0, INICIO, 0); await h.read(tag, 0, 16, t - 16); } finally { await h.close(); }
  if (!c.subarray(0, MARCA.length).equals(MARCA)) throw new Error('Este arquivo não é uma cópia do CRM.');
  const d = createDecipheriv('aes-256-gcm', chave(c.subarray(MARCA.length, MARCA.length + 16)), c.subarray(MARCA.length + 16)); d.setAuthTag(tag);
  try { await pipeline(createReadStream(arquivo, { start: INICIO, end: t - 17 }), d, destino); } catch (e) { throw /auth/i.test(e.message) ? new Error('A cópia foi alterada, está incompleta ou o COPIA_SEGREDO é outro.') : e; }
}
async function restaurar(arquivo, c, db) {
  await abrir(arquivo, nada()); // confere a assinatura inteira antes de tocar no banco
  for (const r of ['crm_app', 'crm_auth', 'crm_portal', 'crm_tarefas']) sql(c, db, `do $$ begin if not exists (select 1 from pg_roles where rolname = '${r}') then create role ${r} nologin; end if; end $$`);
  const p = spawn('docker', ['exec', '-i', c, 'pg_restore', '-U', 'crm_dono', '-d', db, '--exit-on-error', '--single-transaction'], { stdio: ['pipe', 'ignore', 'pipe'] }), ok = termina(p, 'pg_restore');
  await Promise.all([abrir(arquivo, p.stdin), ok]);
}

try {
  if (comando === 'criar') await criar();
  else if (comando === 'testar') {
    // Sem arquivo, faz uma cópia nova e compara com o banco de agora. Com arquivo, confere só se restaura.
    let agora, arquivo = alvo;
    if (!alvo) {
      const i = instante(banco());
      try { arquivo = await criar((await i.pede('begin isolation level repeatable read read only; select pg_export_snapshot()'))[0]); agora = ler(await i.pede(consulta(await i.pede(TABELAS)))); } finally { i.fim(); }
    }
    const nome = `crm-teste-restauracao-${randomBytes(4).toString('hex')}`, inicio = Date.now();
    docker('run', '-d', '--rm', '--network', 'none', '--name', nome, '-e', 'POSTGRES_USER=crm_dono', '-e', 'POSTGRES_DB=crm', '-e', `POSTGRES_PASSWORD=${randomBytes(18).toString('hex')}`, '--tmpfs', '/var/lib/postgresql/data', 'postgres:17-alpine');
    try {
      for (let i = 0; ; i++) { if (!spawnSync('docker', ['exec', nome, 'pg_isready', '-h', '127.0.0.1', '-U', 'crm_dono', '-d', 'crm']).status) break; if (i > 60) throw new Error('O banco de teste não subiu.'); await new Promise((r) => setTimeout(r, 1000)); }
      await restaurar(arquivo, nome, 'crm');
      const volta = contar(nome, 'crm'), semRegra = sql(nome, 'crm', "select string_agg(relname, ', ') from pg_class where relnamespace = 'crm'::regnamespace and relkind = 'r' and not relrowsecurity");
      if (volta.size < 20) throw new Error('Faltam tabelas na cópia.');
      if (agora) { const dif = [...agora].filter(([t, q]) => volta.get(t) !== q).map(([t]) => t); if (dif.length) throw new Error(`Conteúdo diferente em: ${dif.join(', ')}`); }
      console.log(`Restauração conferida: ${volta.size} tabelas, ${[...volta.values()].reduce((s, q) => s + Number(q.split('|')[0]), 0)} linhas, em ${Math.round((Date.now() - inicio) / 1000)} s. Arquivo: ${basename(arquivo)}`);
      if (semRegra) console.log(`Sem regra de acesso por linha (como no original): ${semRegra}`);
    } finally { spawnSync('docker', ['rm', '-f', nome]); }
  } else if (comando === 'restaurar') {
    if (!alvo) parar('Diga o arquivo: npm run copia:restaurar -- copias/arquivo.copia');
    const c = banco();
    if (sql(c, 'crm', "select count(*) from pg_tables where schemaname in ('crm','public')") !== '0') parar('O banco já tem tabelas. A restauração só entra em um banco vazio, para nunca apagar dados por engano.');
    await restaurar(alvo, c, 'crm');
    console.log('Banco restaurado. Rode "npm run db:migrar" para religar as senhas das contas do banco.');
  } else parar('Use: criar, testar ou restaurar.');
} catch (e) { parar(`Falhou: ${e.message}`); }
