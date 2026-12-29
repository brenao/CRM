// Roda um comando da API com as variáveis do .env: node scripts/rodar.mjs migrar
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import './ambiente.mjs';

const [nome, ...args] = process.argv.slice(2);
const arquivo = { migrar: 'banco/migrar.js', exemplo: 'exemplo.js', admin: 'criar-admin.js' }[nome];
if (!arquivo) { console.error('Use: migrar, exemplo ou admin.'); process.exit(1); }
process.exit(spawnSync(process.execPath, [fileURLToPath(new URL(`../apps/api/dist/${arquivo}`, import.meta.url)), ...args], { stdio: 'inherit' }).status ?? 1);
