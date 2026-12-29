import type { Metadata } from 'next';
import Link from 'next/link';
import { api, filtros } from '@/lib/api';
import { brl, data, pct, plural, PROPOSTA } from '@/lib/formato';
import { Cartao, Filtros, Paginas, Situacao, Topo } from '@/ui/base';
export const metadata: Metadata = { title: 'Propostas' };
export default async function Propostas({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { f, q } = await filtros(searchParams, ['q', 'situacao', 'pagina']), r = await api(`/propostas${q}`);
  return <><Topo titulo="Propostas" sub={plural(r.total, 'proposta', 'propostas')}><Link className="b p" href="/propostas/nova">Nova proposta</Link></Topo><Cartao>
    <Filtros q={f.q} dica="Cliente ou número"><select name="situacao" defaultValue={f.situacao} aria-label="Situação"><option value="">Todas as situações</option>{Object.entries(PROPOSTA).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Filtros>
    {r.itens.length ? <div className="rolagem"><table className="cel"><thead><tr><th>Proposta</th><th>Cliente</th><th>Representante</th><th>Validade</th><th>Situação</th><th className="n">Desconto</th><th className="n">Total</th></tr></thead><tbody>{r.itens.map((p: any) => <tr key={p.id}><td><Link href={`/propostas/${p.id}`}>{p.numero}</Link></td><td data-r="Cliente">{p.nome_fantasia}</td><td data-r="Representante">{p.representante}</td><td data-r="Validade">{data(p.validade)}</td><td data-r="Situação"><Situacao s={p.situacao} /></td><td className="n" data-r="Desconto">{pct(p.desconto_pct)}</td><td className="n" data-r="Total">{brl(p.total)}</td></tr>)}</tbody></table></div> : <p className="vazio">Nenhuma proposta encontrada.</p>}
    <Paginas total={r.total} porPagina={r.por_pagina} pagina={Number(f.pagina) || 1} filtros={f} /></Cartao></>;
}
