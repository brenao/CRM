import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const env = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const e = process.env, porta = e.BANCO_PORTA || '5432';
for (const k of ['SEGREDO_SESSAO', 'BANCO_DONO_SENHA', 'BANCO_APP_SENHA', 'BANCO_AUTH_SENHA']) if (!e[k]) { console.error(`Falta ${k}. Rode "npm run preparar".`); process.exit(1); }
const url = (u, s) => `postgres://${u}:${encodeURIComponent(s)}@127.0.0.1:${porta}/crm`;
e.APP_URL ||= 'http://localhost:3000';
e.BANCO_MIGRACAO_URL ||= url('crm_dono', e.BANCO_DONO_SENHA);
e.BANCO_APP_URL ||= url('crm_app', e.BANCO_APP_SENHA);
e.BANCO_AUTH_URL ||= url('crm_auth', e.BANCO_AUTH_SENHA);
