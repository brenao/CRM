import type { Metadata } from 'next';
import Link from 'next/link';
import { api, filtros, quemSouEu } from '@/lib/api';
import { brl, data, PEDIDO, plural } from '@/lib/formato';
import { Cartao, Filtros, Paginas, Situacao, Topo } from '@/ui/base';
export const metadata: Metadata = { title: 'Pedidos' };
export default async function Pedidos({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const eu = await quemSouEu(), { f, q } = await filtros(searchParams, ['q', 'situacao', 'atrasados', 'pagina']), r = await api(`/pedidos${q}`);
  return <><Topo titulo="Pedidos" sub={plural(r.total, 'pedido', 'pedidos')}>{['representante', 'gerente', 'diretora'].includes(eu.perfil) && <Link className="b p" href="/pedidos/novo">Novo pedido</Link>}</Topo><Cartao>
    <Filtros q={f.q} dica="Cliente, número ou nota"><select name="situacao" defaultValue={f.situacao} aria-label="Situação"><option value="">Todas as situações</option>{Object.entries(PEDIDO).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select><select name="atrasados" defaultValue={f.atrasados} aria-label="Prazo"><option value="">Qualquer prazo</option><option value="1">Só atrasados</option></select></Filtros>
    {r.itens.length ? <div className="rolagem"><table className="cel"><thead><tr><th>Pedido</th><th>Cliente</th><th>Representante</th><th>Data</th><th>Entrega prometida</th><th>Situação</th><th className="n">Total</th></tr></thead><tbody>{r.itens.map((p: any) => <tr key={p.id}><td><Link href={`/pedidos/${p.id}`}>{p.numero}</Link>{p.codigo_externo && <small>Planilha: {p.codigo_externo}</small>}</td><td data-r="Cliente">{p.nome_fantasia}</td><td data-r="Representante">{p.representante}</td><td data-r="Data">{data(p.data)}</td><td data-r="Entrega prometida">{data(p.data_prometida)}</td><td data-r="Situação"><span><Situacao s={p.situacao} atrasado={p.atrasado} /></span></td><td className="n" data-r="Total">{brl(p.total)}</td></tr>)}</tbody></table></div> : <p className="vazio">Nenhum pedido encontrado.</p>}
    <Paginas total={r.total} porPagina={r.por_pagina} pagina={Number(f.pagina) || 1} filtros={f} /></Cartao></>;
}
