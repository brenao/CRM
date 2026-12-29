import type { Metadata } from 'next';
import Link from 'next/link';
import { api } from '@/lib/api';
import { brl, data, num } from '@/lib/formato';
import { Cartao, Situacao, Topo } from '@/ui/base';
export const metadata: Metadata = { title: 'Pedidos' };
export default async function Pedidos() {
  const l = await api<any[]>('/portal/pedidos');
  return <><Topo titulo="Seus pedidos" sub="Os 60 mais recentes" /><Cartao>{l.length ? <ul className="lista">{l.map((p) => <li key={p.id}><div><strong>Pedido {p.numero}</strong> <Situacao s={p.situacao} atrasado={p.atrasado} /><br /><span className="nota">{p.cliente} · feito em {data(p.data)} · entrega prometida para {data(p.data_prometida)}{p.entregas.length > 0 && ` · ${p.entregas.map((e: any) => `nota ${e.nota} em ${data(e.data)}`).join(', ')}`}</span>
    <details><summary>Itens</summary>{p.itens?.map((i: any) => <p key={i.id}>{i.artigo}, {i.cor}: {num(i.entregue)} de {num(i.quantidade)} {i.unidade} entregues{i.lotes.length > 0 && <span className="nota"> · {i.lotes.length > 1 ? 'lotes' : 'lote'} {i.lotes.map((x: any) => x.codigo).join(', ')}</span>}</p>)}</details></div><div className="n">{brl(p.total)}<br />{p.situacao !== 'cancelado' && <Link href={`/portal/reclamacoes/nova?pedido=${p.id}`}>Reclamar deste pedido</Link>}</div></li>)}</ul> : <p className="vazio">Nenhum pedido ainda.</p>}</Cartao></>;
}
