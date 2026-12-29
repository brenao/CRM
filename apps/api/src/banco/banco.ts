import pg from 'pg';
import { ambiente } from '../comum/ambiente.js';
import { registro } from '../comum/registro.js';

// Valores e quantidades ficam como texto exato; datas sem hora também.
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));

const comum = { options: '-c timezone=America/Sao_Paulo -c statement_timeout=30000 -c idle_in_transaction_session_timeout=30000' };
export const poolApp = new pg.Pool({ connectionString: ambiente.BANCO_APP_URL, max: 10, ...comum });
export const poolAuth = new pg.Pool({ connectionString: ambiente.BANCO_AUTH_URL, max: 5, options: '-c search_path=auth -c statement_timeout=10000' });

// Se o banco reiniciar, a conexão parada avisa por aqui. Sem este tratamento, o processo inteiro cairia.
for (const p of [poolApp, poolAuth]) p.on('error', (e) => registro.warn({ erro: e.message }, 'conexão com o banco encerrada'));

export type Perfil = 'representante' | 'gerente' | 'diretora' | 'atendimento' | 'qualidade' | 'marketing' | 'administrador';
export type Usuario = { id: string; nome: string; email: string; perfil: Perfil; segundoFator: boolean; sessao: string; ip: string; requisicao: string };

export class Tx {
  constructor(private c: pg.PoolClient) {}
  async todos<T = any>(sql: string, p: unknown[] = []): Promise<T[]> { return (await this.c.query(sql, p)).rows; }
  async um<T = any>(sql: string, p: unknown[] = []): Promise<T | undefined> { return (await this.c.query(sql, p)).rows[0]; }
  async roda(sql: string, p: unknown[] = []): Promise<number> { return (await this.c.query(sql, p)).rowCount ?? 0; }
  /** Motivo que os gatilhos gravam no histórico desta transação. */
  motivo(texto: string | null) { return this.roda(`select set_config('app.motivo', $1, true)`, [texto ?? '']); }
}

/** Toda leitura e escrita do CRM passa por aqui: abre a transação e diz ao banco quem está usando. */
export const como = <T>(u: Usuario, fn: (tx: Tx) => Promise<T>) =>
  transacao(`select set_config('app.usuario_id', $1, true), set_config('app.ip', $2, true), set_config('app.requisicao', $3, true)`, [u.id, u.ip, u.requisicao], null, fn);
/** Portal do cliente: papel do banco que não lê nenhuma tabela, só executa as funções portal_*. */
export const comoCliente = <T>(c: { id: string; ip: string; requisicao: string }, fn: (tx: Tx) => Promise<T>) =>
  transacao(`select set_config('app.cliente_id', $1, true), set_config('app.ip', $2, true), set_config('app.requisicao', $3, true)`, [c.id, c.ip, c.requisicao], 'crm_portal', fn);
/** Processo de tarefas: papel do banco que só executa as funções da fila e das integrações. */
export const comoTarefa = <T>(fn: (tx: Tx) => Promise<T>) => transacao(`select set_config('app.requisicao', $1, true)`, ['tarefas'], 'crm_tarefas', fn);

async function transacao<T>(contexto: string, p: unknown[], papel: 'crm_portal' | 'crm_tarefas' | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const c = await poolApp.connect();
  let falha: Error | undefined;
  try {
    await c.query('begin');
    await c.query(contexto, p);
    if (papel) await c.query(`set local role ${papel}`);
    const r = await fn(new Tx(c));
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch((x: Error) => { falha = x; });
    throw e;
  } finally {
    c.release(falha);
  }
}
