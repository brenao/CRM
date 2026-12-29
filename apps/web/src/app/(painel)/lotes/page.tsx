import type { Metadata } from 'next';
import Link from 'next/link';
import { api, filtros } from '@/lib/api';
import { data, num, plural } from '@/lib/formato';
import { Cartao, Filtros, Paginas, Topo } from '@/ui/base';
export const metadata: Metadata = { title: 'Lotes' };
export default async function Lotes({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { f, q } = await filtros(searchParams, ['q', 'pagina']), r = await api(`/lotes${q}`);
  return <><Topo titulo="Lotes" sub={plural(r.total, 'lote entregue', 'lotes entregues')} /><Cartao><Filtros q={f.q} dica="Lote ou artigo" />{r.itens.length ? <div className="rolagem"><table className="cel"><thead><tr><th>Lote</th><th>Artigo</th><th className="n">Entregue</th><th className="n">Clientes</th><th>Primeiro registro</th></tr></thead><tbody>{r.itens.map((l: any) => <tr key={l.id}><td><Link href={`/lotes/${l.id}`}>{l.codigo}</Link></td><td data-r="Artigo">{l.artigo}, {l.cor}</td><td className="n" data-r="Entregue">{num(l.quantidade)} {l.unidade}</td><td className="n" data-r="Clientes">{l.clientes}</td><td data-r="Primeiro registro">{data(l.criado_em)}</td></tr>)}</tbody></table></div> : <p className="vazio">Nenhum lote encontrado.</p>}<Paginas total={r.total} porPagina={r.por_pagina} pagina={Number(f.pagina) || 1} filtros={f} /></Cartao></>;
}
