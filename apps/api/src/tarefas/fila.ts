import { comoTarefa } from '../banco/banco.js';
import { registro } from '../comum/registro.js';
import type { EmailSaida } from './email.js';
import { Espera, Recusada, type ReclameAqui } from './reclame-aqui.js';

type Tarefa = { id: number; tipo: 'email' | 'ra_publicar'; dados: any; tentativas: number };
export const MAX = { email: 6, ra_publicar: 8 };
/** Dado pessoal não entra em mensagem de erro. */
const limpo = (e: unknown) => (e instanceof Error ? e.message : 'falha').replace(/[^\s<>]+@[^\s<>]+/g, '(e-mail)').slice(0, 300);

export async function rodarFila(s: { email?: EmailSaida; ra?: ReclameAqui }) {
  const tipos = [...(s.email ? ['email'] : []), ...(s.ra ? ['ra_publicar'] : [])];
  if (!tipos.length) return 0;
  const l = await comoTarefa((tx) => tx.todos<Tarefa>('select * from crm.fila_pegar($1, 20)', [tipos]));
  for (const t of l) {
    try {
      if (t.tipo === 'email') await s.email!.enviar(t.id, t.dados);
      else {
        const p = await comoTarefa((tx) => tx.um('select * from crm.publicacao_ler($1)', [t.dados.publicacao_id]));
        if (p && p.situacao === 'na_fila') await s.ra!.publicar(p);
        // Publicação e tarefa fecham juntas. Se isto falhar, a próxima tentativa confere no site antes de publicar.
        await comoTarefa(async (tx) => { if (p) await tx.roda('select crm.publicacao_feita($1)', [p.id]); await tx.roda('select crm.fila_feita($1)', [t.id]); });
        continue;
      }
      await comoTarefa((tx) => tx.roda('select crm.fila_feita($1)', [t.id]));
    } catch (e) {
      if (e instanceof Espera) { await comoTarefa((tx) => tx.roda('select crm.fila_adiar($1,$2)', [t.id, e.segundos])); continue; }
      const erro = limpo(e), definitiva = e instanceof Recusada || (e as { responseCode?: number }).responseCode === 550;
      await comoTarefa(async (tx) => {
        const { d: desistiu } = (await tx.um<{ d: boolean }>('select crm.fila_falha($1,$2,$3,$4) as d', [t.id, erro, definitiva, MAX[t.tipo]]))!;
        if (t.tipo === 'ra_publicar') await tx.roda('select crm.publicacao_falhou($1,$2,$3)', [t.dados.publicacao_id, erro, desistiu]);
      });
      registro.warn({ tarefa: t.id, tipo: t.tipo, tentativa: t.tentativas, erro }, 'tarefa falhou');
    }
  }
  return l.length;
}
