import { z } from 'zod';

const opc = <T extends z.ZodType>(e: T) => z.union([z.literal('').transform(() => undefined), e]).optional();
/** Credenciais das integrações. Só o processo de tarefas as recebe; a API nunca as vê. */
const lido = z.object({
  SMTP_URL: opc(z.string().regex(/^smtps?:\/\//, 'use smtp:// ou smtps://')),
  EMAIL_REMETENTE: opc(z.string().min(5)),
  /** Caixa que recebe as respostas. O código do caso entra depois do "+": reclamacoes+abc@empresa.com.br */
  EMAIL_RESPOSTA: opc(z.email()),
  IMAP_URL: opc(z.string().regex(/^imaps?:\/\//, 'use imap:// ou imaps://')),
  RA_URL: opc(z.url()), RA_USUARIO: opc(z.string()), RA_SENHA: opc(z.string()),
}).safeParse(process.env);
if (!lido.success) {
  console.error('Configuração inválida:\n' + lido.error.issues.map((i) => ` - ${i.path.join('.')}: ${i.message}`).join('\n'));
  process.exit(1);
}
export const credenciais = lido.data;
