import { randomBytes } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

const raiz = new URL('../', import.meta.url), env = new URL('.env', raiz), s = () => randomBytes(32).toString('base64url');
const preenche = (t) => t.replace(/^(SEGREDO_SESSAO|COPIA_SEGREDO|BANCO_\w+_SENHA)=$/gm, (_, k) => `${k}=${s()}`);
const modelo = readFileSync(new URL('.env.example', raiz), 'utf8').split('\n').slice(1).join('\n');
try { writeFileSync(env, preenche(modelo), { flag: 'wx', mode: 0o600 }); console.log('.env criado com segredos aleatórios.'); }
catch (e) {
  if (e.code !== 'EEXIST') throw e;
  // Versão nova pode pedir variáveis que o .env antigo não tem. O que já existe nunca muda.
  const tem = new Set([...readFileSync(env, 'utf8').matchAll(/^([A-Z_]+)=/gm)].map((m) => m[1])), falta = modelo.split('\n').filter((l) => { const k = /^([A-Z_]+)=/.exec(l)?.[1]; return k && !tem.has(k); });
  if (falta.length) { appendFileSync(env, `\n${preenche(falta.join('\n'))}\n`); console.log(`.env completado: ${falta.map((l) => l.split('=')[0]).join(', ')}.`); } else console.log('.env já está completo e não foi alterado.');
}
