import { z } from 'zod';

const esquema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  APP_URL: z.url(),
  BANCO_APP_URL: z.string().startsWith('postgres'),
  BANCO_AUTH_URL: z.string().startsWith('postgres'),
  SEGREDO_SESSAO: z.string().min(32, 'use ao menos 32 caracteres aleatórios'),
  /** Quantos proxies confiáveis existem na frente da API. Define de onde vem o IP real. */
  PROXIES_CONFIAVEIS: z.coerce.number().int().min(0).max(5).default(1),
  ALERTA_WEBHOOK_URL: z.union([z.url(), z.literal('')]).optional(),
});

const lido = esquema.safeParse(process.env);
if (!lido.success) {
  // Não imprime valores, só o nome do que falta.
  console.error('Configuração inválida:\n' + lido.error.issues.map((i) => ` - ${i.path.join('.')}: ${i.message}`).join('\n'));
  process.exit(1);
}
export const ambiente = lido.data;
export const producao = ambiente.NODE_ENV === 'production';
if (producao && !ambiente.APP_URL.startsWith('https://') && !/^http:\/\/localhost(:|\/|$)/.test(ambiente.APP_URL)) {
  console.error('Em produção, APP_URL precisa usar https.');
  process.exit(1);
}
