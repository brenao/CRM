import { comoTarefa, poolApp, poolAuth, type Tx } from '../banco/banco.js';
import { alertar, registro } from '../comum/registro.js';
import { credenciais as k } from './ambiente.js';
import { EmailSaida, lerCaixa } from './email.js';
import { rodarFila } from './fila.js';
import { Espera, processarRecebidas, ReclameAqui } from './reclame-aqui.js';

/** Processo separado da API: prazos, fila, e-mail, Reclame Aqui e rotinas da noite. Pode haver mais de um ligado sem repetir trabalho. */
const email = k.SMTP_URL && k.EMAIL_REMETENTE ? new EmailSaida(k.SMTP_URL, k.EMAIL_REMETENTE, k.EMAIL_RESPOSTA) : undefined;
const ra = k.RA_URL && k.RA_USUARIO && k.RA_SENHA ? new ReclameAqui(k.RA_URL, k.RA_USUARIO, k.RA_SENHA) : undefined;
const estado = (id: string, ligada: boolean, erro: string | null = null) => comoTarefa((tx) => tx.roda('select crm.integracao_estado($1,$2,$3)', [id, ligada, erro]));
const limpo = (e: unknown) => (e instanceof Error ? e.message : 'falha').replace(/[^\s<>]+@[^\s<>]+/g, '(e-mail)');

let vivo = true;
const esperas = new Set<() => void>();
const pausa = (s: number) => new Promise<void>((r) => { const fim = () => { clearTimeout(t); esperas.delete(fim); r(); }; const t = setTimeout(fim, s * 1000); esperas.add(fim); });
/** Repete enquanto o processo vive. Um erro não derruba as outras rotinas. */
async function repetir(nome: string, segundos: number, fn: () => Promise<unknown>) {
  let seguidas = 0;
  while (vivo) {
    try { await fn(); seguidas = 0; } catch (e) {
      if (!(e instanceof Espera)) {
        registro.error({ rotina: nome, erro: limpo(e) }, 'rotina falhou');
        if (++seguidas === 5) alertar('sem requisição', `rotina ${nome}`);
      }
    }
    await pausa(Math.min(900, segundos * 2 ** Math.min(seguidas, 6)));
  }
}
const chama = (sql: string) => comoTarefa((tx: Tx) => tx.roda(sql));

await estado('email_saida', !!email); await estado('email_entrada', !!k.IMAP_URL); await estado('reclame_aqui', !!ra);
registro.info({ email_saida: !!email, email_entrada: !!k.IMAP_URL, reclame_aqui: !!ra }, 'tarefas no ar');

const rotinas = [
  repetir('prazos', 60, async () => { await chama('select crm.rotina_prazos()'); await estado('tarefas', true); }),
  repetir('noite', 300, () => chama('select crm.rotina_diaria()')),
  repetir('fila', 10, () => rodarFila({ email, ra })),
  ...(email ? [repetir('email_saida', 600, async () => { try { await email.verificar(); await estado('email_saida', true); } catch (e) { await estado('email_saida', true, limpo(e)); throw e; } })] : []),
  ...(k.IMAP_URL ? [repetir('email_entrada', 60, async () => { try { await lerCaixa(k.IMAP_URL!, k.EMAIL_RESPOSTA); await estado('email_entrada', true); } catch (e) { await estado('email_entrada', true, limpo(e)); throw e; } })] : []),
  ...(ra ? [repetir('reclame_aqui', 120, async () => {
    try { await processarRecebidas(); await ra.buscar(); await processarRecebidas(); await estado('reclame_aqui', true); } catch (e) { if (!(e instanceof Espera)) await estado('reclame_aqui', true, limpo(e)); throw e; }
  })] : []),
];
const fim = () => { vivo = false; for (const f of [...esperas]) f(); };
process.on('SIGINT', fim); process.on('SIGTERM', fim);
await Promise.all(rotinas);
await poolApp.end(); await poolAuth.end();
