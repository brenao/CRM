// API, processo de tarefas e telas em modo de desenvolvimento. Ctrl+C encerra tudo.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import './ambiente.mjs';

const raiz = fileURLToPath(new URL('../', import.meta.url)), bin = (n) => `${raiz}node_modules/.bin/${n}${process.platform === 'win32' ? '.cmd' : ''}`;
const filhos = [
  [bin('tsc'), ['-p', 'apps/api', '--watch', '--preserveWatchOutput'], raiz, {}],
  [process.execPath, ['--watch', 'dist/main.js'], `${raiz}apps/api`, { PORT: '4000' }],
  [process.execPath, ['--watch', 'dist/tarefas/main.js'], `${raiz}apps/api`, {}],
  [bin('next'), ['dev', '-H', '127.0.0.1', '-p', new URL(process.env.APP_URL).port || '3000'], `${raiz}apps/web`, { PORT: '', API_URL: 'http://127.0.0.1:4000' }],
].map(([c, a, cwd, env]) => spawn(c, a, { cwd, stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...env } }));
const fim = () => { for (const f of filhos) f.kill(); };
for (const f of filhos) f.on('exit', fim);
process.on('SIGINT', fim); process.on('SIGTERM', fim);
