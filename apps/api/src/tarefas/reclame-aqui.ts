import { createHash } from 'node:crypto';
import { comoTarefa } from '../banco/banco.js';

/**
 * Conversa com a RA API. Os caminhos e nomes de campo ficam só neste arquivo.
 * ATENÇÃO: a documentação completa (developer.hugme.com.br) só abre para quem contrata. O formato abaixo foi testado
 * com o simulador (ferramentas/simulador-ra.mjs) e precisa ser conferido com a conta real antes de ligar.
 */
const CAMINHOS = { token: '/auth/oauth/token?grant_type=client_credentials', lista: '/ticket/v1/tickets', publicar: '/ticket/v1/tickets/message/public' };
const POR_MINUTO = 10;

export class Espera extends Error { constructor(public segundos: number) { super(`limite de chamadas: aguardar ${segundos}s`); } }
export class Recusada extends Error {}
type Ticket = { id?: string | number; source_external_id?: string; [k: string]: any };

export class ReclameAqui {
  private token?: { valor: string; ate: number };
  constructor(private url: string, private usuario: string, private senha: string, private limite = 20_000) { this.url = url.replace(/\/$/, ''); }

  private async chamar(caminho: string, init: RequestInit = {}) {
    // Toda chamada, inclusive a do token, passa pela mesma contagem no banco.
    const espera = (await comoTarefa((tx) => tx.um<{ s: number }>('select crm.integracao_vez($1, $2) as s', ['reclame_aqui', POR_MINUTO])))!.s;
    if (espera) throw new Espera(espera);
    const r = await fetch(this.url + caminho, { ...init, redirect: 'error', signal: AbortSignal.timeout(this.limite) });
    if (r.status === 429) throw new Espera(Number(r.headers.get('retry-after')) || 60);
    if (r.status === 401) this.token = undefined;
    const texto = await r.text();
    if ([400, 403, 404, 409, 422].includes(r.status)) throw new Recusada(`o Reclame Aqui recusou (${r.status})`);
    if (!r.ok) throw new Error(`o Reclame Aqui respondeu ${r.status}`);
    try { return texto ? JSON.parse(texto) : {}; } catch { throw new Error('o Reclame Aqui mandou uma resposta ilegível'); }
  }
  private async autorizacao() {
    if (!this.token || this.token.ate < Date.now()) {
      const d = await this.chamar(CAMINHOS.token, { method: 'POST', headers: { authorization: 'Basic ' + Buffer.from(`${this.usuario}:${this.senha}`).toString('base64') } });
      if (typeof d.access_token !== 'string') throw new Error('o Reclame Aqui não devolveu o acesso');
      this.token = { valor: d.access_token, ate: Date.now() + (Number(d.expires_in) || 600) * 900 };
    }
    return { authorization: `Bearer ${this.token.valor}` };
  }
  private async lista(q: Record<string, string>): Promise<Ticket[]> {
    const h = await this.autorizacao(), d = await this.chamar(`${CAMINHOS.lista}?${new URLSearchParams(q)}`, { headers: h });
    if (!Array.isArray(d.data)) throw new Error('o Reclame Aqui mandou uma lista em formato inesperado');
    return d.data;
  }

  /** Busca o que mudou desde a última vez e guarda como chegou. Só avança o marcador depois de ler tudo. */
  async buscar() {
    const desde = (await comoTarefa((tx) => tx.um<{ d: Date }>('select crm.integracao_desde($1) as d', ['reclame_aqui'])))!.d, inicio = new Date();
    let n = 0;
    for (let pagina = 1; pagina <= 5; pagina++) {
      const itens = await this.lista({ 'last_modification_date[comparator]': 'ge', 'last_modification_date[value]': desde.toISOString(), 'page[number]': String(pagina), 'page[size]': '50', 'sort[last_modification_date]': 'ASC' });
      await comoTarefa(async (tx) => {
        for (const t of itens) {
          const corpo = semDocumento(t), id = String(t.id ?? '');
          if (id) await tx.roda('select crm.integracao_guardar($1,$2,$3,$4)', ['reclame_aqui', id, createHash('sha256').update(JSON.stringify(corpo)).digest('hex'), corpo]);
        }
      });
      n += itens.length;
      if (itens.length < 50) { await comoTarefa((tx) => tx.roda('select crm.integracao_avancar($1,$2)', ['reclame_aqui', inicio])); break; }
      const ult = itens.at(-1)?.last_modification_date;
      if (ult) await comoTarefa((tx) => tx.roda('select crm.integracao_avancar($1,$2)', ['reclame_aqui', new Date(ult)]));
    }
    return n;
  }

  /** Publica uma única vez: a partir da segunda tentativa, primeiro confere se a resposta já está no site. */
  async publicar(p: { externo_id: string; texto: string; tentativas: number }) {
    if (p.tentativas > 1 && (await this.jaPublicada(p.externo_id, p.texto))) return 'ja_estava';
    const h = await this.autorizacao();
    await this.chamar(CAMINHOS.publicar, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ id: p.externo_id, message: p.texto }) });
    return 'publicada';
  }
  private async jaPublicada(id: string, texto: string) {
    const t = (await this.lista({ 'id[comparator]': 'eq', 'id[value]': id })).find((x) => String(x.id) === id);
    if (!t) throw new Error('não foi possível conferir a reclamação no Reclame Aqui');
    const igual = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
    return interacoes(t).some((i) => i.empresa && igual(i.texto) === igual(texto));
  }
}

const interacoes = (t: Ticket) => (Array.isArray(t.interactions) ? t.interactions : []).map((i: any, k: number) => ({ id: String(i.ticket_interaction_id ?? i.id ?? k), texto: String(i.message ?? ''), empresa: i.originator === 'company' }));

/** CPF e documentos não entram no CRM: ninguém precisa deles para resolver a reclamação. */
export function semDocumento(v: any): any {
  if (Array.isArray(v)) return v.map(semDocumento);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => !/cpf|cnpj|document|\brg\b|birth|password/i.test(k)).map(([k, x]) => [k, semDocumento(x)]));
  return v;
}
/** Do formato do Reclame Aqui para o do CRM. */
export function traduzirTicket(t: Ticket) {
  const c = t.customer ?? {}, txt = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().replace(/\0/g, '') : null);
  const titulo = txt(t.complaint_title), descricao = txt(t.complaint_content);
  if (!titulo && !descricao) throw new Error('reclamação sem título e sem texto');
  return {
    titulo: titulo ?? descricao!.slice(0, 80), descricao: descricao ?? titulo,
    consumidor: { nome: txt(c.name), email: txt(Array.isArray(c.email) ? c.email[0] : c.email), telefone: txt(Array.isArray(c.phone_numbers) ? c.phone_numbers[0] : c.phone_numbers), cidade: txt(c.city?.[0]?.name ?? c.city?.name ?? c.city), uf: txt(c.state?.[0]?.name ?? c.state?.name ?? c.state)?.toUpperCase() ?? null },
    mensagens: interacoes(t).filter((i) => !i.empresa).map(({ id, texto }) => ({ id, texto })), situacao: txt(t.ra_status?.name), nota: t.rating != null && t.rating !== '' ? String(t.rating) : null,
  };
}
export async function processarRecebidas() {
  const l = await comoTarefa((tx) => tx.todos<{ id: number; corpo: Ticket }>('select * from crm.integracao_pendentes(100)'));
  for (const m of l) {
    // Uma mensagem com defeito não segura as outras.
    await comoTarefa((tx) => tx.roda('select crm.ra_processar($1, $2)', [m.id, traduzirTicket(m.corpo)])).catch((e: Error) => comoTarefa((tx) => tx.roda('select crm.integracao_erro($1, $2)', [m.id, e.message])));
  }
  return l.length;
}
