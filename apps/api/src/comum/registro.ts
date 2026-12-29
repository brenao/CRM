import pino from 'pino';
import { ambiente } from './ambiente.js';

export const registro = pino({
  level: ambiente.NODE_ENV === 'test' ? 'silent' : 'info',
  redact: ['*.senha', '*.password', '*.token', '*.cookie', 'headers.cookie', 'headers.authorization'],
});

let ultimoAlerta = 0;
/** Avisa uma pessoa quando algo quebra. Manda só o identificador, sem dados de cliente, no máximo um por minuto. */
export function alertar(requisicao: string, rota: string) {
  if (!ambiente.ALERTA_WEBHOOK_URL || Date.now() - ultimoAlerta < 60_000) return;
  ultimoAlerta = Date.now();
  fetch(ambiente.ALERTA_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: `CRM: erro interno em ${rota}. Procure ${requisicao} nos registros.` }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => registro.warn('alerta não enviado'));
}
