import { createHash } from 'node:crypto';
import { ImapFlow } from 'imapflow';
import { createTransport, type Transporter } from 'nodemailer';
import { comoTarefa } from '../banco/banco.js';
import { ambiente, producao } from '../comum/ambiente.js';
import { LIMITE_ANEXO, nomeSeguro, tipoDoArquivo } from '../comum/arquivo.js';
import { registro } from '../comum/registro.js';

type Montado = { para: string | null; protocolo: string; codigo: string; titulo: string; texto: string | null; link: string; do_cliente: boolean };
const linha = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();

export class EmailSaida {
  private t: Transporter;
  constructor(url: string, private de: string, private resposta?: string) {
    // Sem "requireTLS", um servidor malicioso poderia pedir a senha em texto aberto.
    const local = /^smtp:\/\/([^@]*@)?(127\.0\.0\.1|localhost)[:/]/.test(url + '/');
    this.t = createTransport({ url, connectionTimeout: 15_000, socketTimeout: 30_000, disableFileAccess: true, disableUrlAccess: true, ...(local && !producao ? {} : { requireTLS: true }) } as never);
  }
  verificar() { return this.t.verify(); }
  /** Só texto puro: nada do que o cliente escreveu vira HTML. Devolve falso quando não há para quem enviar. */
  async enviar(id: number, dados: { modelo: string }) {
    const m = await comoTarefa((tx) => tx.um<Montado>('select * from crm.email_montar($1)', [dados]));
    if (!m?.para) return false;
    const url = ambiente.APP_URL + m.link, volta = m.codigo && this.resposta ? this.resposta.replace('@', `+${m.codigo}@`) : undefined;
    const responda = volta ? '\n\nPara falar conosco sobre isto, responda este e-mail.' : '', acompanhe = m.do_cliente ? `\n\nAcompanhe em ${url}` : '';
    const [assunto, corpo] = {
      aviso: [m.titulo, `${m.titulo}\n\nAbra no CRM: ${url}`],
      protocolo: [`Recebemos sua reclamação: ${m.protocolo}`, `Olá,\n\nRecebemos sua reclamação "${linha(m.titulo)}". O protocolo é ${m.protocolo}.${acompanhe}${responda}\n\nRosset`],
      resposta: [`Resposta à sua reclamação ${m.protocolo}`, `Olá,\n\n${m.texto}${acompanhe}${responda}\n\nRosset, protocolo ${m.protocolo}`],
      encerrado: [`Sua reclamação ${m.protocolo} foi concluída`, `Olá,\n\nConcluímos a reclamação "${linha(m.titulo)}". Se a solução não resolveu, conte para nós.${acompanhe}${responda}\n\nRosset, protocolo ${m.protocolo}`],
    }[dados.modelo as 'aviso'] ?? [];
    if (!assunto || (dados.modelo === 'resposta' && !m.texto)) return false;
    await this.t.sendMail({
      from: this.de, to: { name: '', address: m.para }, subject: linha(assunto).slice(0, 180), text: corpo, replyTo: volta,
      // Mesmo número em todas as tentativas: o servidor de destino reconhece a repetição.
      messageId: `<tarefa-${id}.${createHash('sha256').update(`${ambiente.APP_URL}:${id}`).digest('hex').slice(0, 16)}@${this.de.replace(/^.*@|>.*$/g, '') || 'crm'}>`,
      headers: { 'Auto-Submitted': 'auto-generated', 'X-Auto-Response-Suppress': 'All' },
    });
    return true;
  }
}

/** Tira a citação da mensagem anterior, para o caso guardar só o que a pessoa escreveu agora. */
export function semCitacao(t: string) {
  const l = t.replace(/\r\n/g, '\n').split('\n');
  const corte = l.findIndex((x, i) => /^(Em|On) .{5,200}(escreveu|wrote):\s*$/i.test((x + ' ' + (/(escreveu|wrote):/i.test(x) ? '' : l[i + 1] ?? '')).trim()) || /^-{2,}\s*(Mensagem original|Original Message|Forwarded message|Mensagem encaminhada)/i.test(x) || /^_{10,}$/.test(x.trim()));
  return (corte > 0 ? l.slice(0, corte) : l).filter((x) => !x.startsWith('>')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
const semHtml = (h: string) => h.slice(0, 300_000).replace(/<(style|script|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '').replace(/<(br|\/p|\/div|\/tr|\/li)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

type Parte = { part?: string; type?: string; size?: number; disposition?: string; dispositionParameters?: { filename?: string }; parameters?: { name?: string }; childNodes?: Parte[] };
const folhas = (p?: Parte): Parte[] => (!p ? [] : p.childNodes?.length ? p.childNodes.flatMap(folhas) : [p]);

/** Lê a caixa de entrada. Cada mensagem é marcada como lida só depois de gravada. */
export async function lerCaixa(url: string, resposta?: string) {
  const u = new URL(url), seguro = u.protocol === 'imaps:', local = ['127.0.0.1', 'localhost'].includes(u.hostname) && !producao;
  const c = new ImapFlow({ host: u.hostname, port: Number(u.port) || (seguro ? 993 : 143), secure: seguro, ...(seguro || local ? {} : { doSTARTTLS: true }), auth: { user: decodeURIComponent(u.username), pass: decodeURIComponent(u.password) }, logger: false, socketTimeout: 60_000 });
  c.on('error', (e: Error) => registro.warn({ erro: e.message }, 'caixa de e-mail'));
  await c.connect();
  let n = 0;
  try {
    const trava = await c.getMailboxLock(decodeURIComponent(u.pathname.slice(1)) || 'INBOX');
    try {
      const novas = ((await c.search({ seen: false }, { uid: true })) || []).slice(0, 25);
      for (const uid of novas) {
        const m = await c.fetchOne(String(uid), { envelope: true, bodyStructure: true, headers: ['auto-submitted', 'precedence', 'delivered-to', 'x-original-to', 'list-id'] }, { uid: true });
        if (!m) continue;
        const cab = m.headers?.toString() ?? '', de = m.envelope?.from?.[0], ps = folhas(m.bodyStructure as Parte);
        const automatica = /^auto-submitted:\s*(?!no\b)/im.test(cab) || /^precedence:\s*(bulk|junk|list)/im.test(cab) || /^list-id:/im.test(cab) || /^(mailer-daemon|postmaster|no-?reply)/i.test(de?.address ?? '');
        if (de?.address && !automatica && de.address.toLowerCase() !== resposta?.toLowerCase()) {
          const baixa = async (p: Parte, max: number) => {
            const d = await c.download(String(uid), p.part ?? '1', { uid: true, maxBytes: max }); const b: Buffer[] = [];
            for await (const x of d.content ?? []) b.push(x as Buffer);
            return Buffer.concat(b);
          };
          const corpo = (t: string) => ps.find((p) => p.type === t && p.disposition !== 'attachment');
          const texto = corpo('text/plain'), html = corpo('text/html');
          const lido = texto ? (await baixa(texto, 200_000)).toString('utf8') : html ? semHtml((await baixa(html, 400_000)).toString('utf8')) : '';
          const destinos = [...(m.envelope?.to ?? []), ...(m.envelope?.cc ?? [])].map((x) => x.address ?? '').concat(cab.match(/^(delivered-to|x-original-to):.*$/gim) ?? []);
          const codigo = destinos.map((d) => /\+([0-9a-f]{32})@/i.exec(d)?.[1]).find(Boolean) ?? null;
          const r = await comoTarefa((tx) => tx.um<{ caso_id: string | null; situacao: string }>('select * from crm.email_receber($1,$2,$3,$4,$5,$6)',
            [m.envelope?.messageId || `sem-id:${createHash('sha256').update(`${de.address}${m.envelope?.date}${m.envelope?.subject}${lido}`).digest('hex')}`, codigo, de.address, de.name ?? null, m.envelope?.subject ?? null, semCitacao(lido).replace(/\0/g, '')]));
          if (r?.caso_id) for (const p of ps.filter((x) => x !== texto && x !== html && (x.size ?? 0) < LIMITE_ANEXO * 1.4).slice(0, 10)) {
            const b = await baixa(p, LIMITE_ANEXO + 1), tipo = b.length && b.length <= LIMITE_ANEXO ? tipoDoArquivo(b) : null;
            // Imagem pequena costuma ser logotipo da assinatura.
            if (!tipo || (tipo.startsWith('image/') && b.length < 8_000)) continue;
            await comoTarefa((tx) => tx.roda('select crm.anexo_do_sistema($1,$2,$3,$4,$5)', [r.caso_id, nomeSeguro(p.dispositionParameters?.filename ?? p.parameters?.name ?? 'anexo'), tipo, createHash('sha256').update(b).digest('hex'), b]))
              .catch((e: Error) => registro.warn({ erro: e.message }, 'anexo do e-mail recusado'));
          }
          n++;
        }
        await c.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true });
      }
    } finally { trava.release(); }
  } finally { await c.logout().catch(() => c.close()); }
  return n;
}
