import type { Metadata } from 'next';
import Link from 'next/link';
import { api } from '@/lib/api';
import { brl, pct, plural, quando, SOLUCAO } from '@/lib/formato';
import { Cartao, Topo } from '@/ui/base';
import { Acao } from '@/ui/form';
export const metadata: Metadata = { title: 'Aprovações' };
export default async function Aprovacoes() {
  const { pendentes: l, decididas } = await api('/aprovacoes'), casos = (await api('/casos?aprovacao=pendente')).itens;
  return <><Topo titulo="Aprovações" sub={l.length + casos.length ? `${plural(l.length + casos.length, 'item aguarda', 'itens aguardam')} decisão` : 'Nada aguarda decisão'} />
    {casos.length > 0 && <Cartao titulo="Soluções de reclamações"><ul className="lista">{casos.map((c: any) => <li key={c.id}><div><Link href={`/casos/${c.id}`}>{c.protocolo}: {c.titulo}</Link><br /><span className="nota">{c.cliente} · {SOLUCAO[c.solucao]} de {brl(c.custo_estimado)}</span></div>{c.alcada ? <Link className="b p" href={`/casos/${c.id}`}>Avaliar</Link> : <span className="nota">Aguarda a diretora</span>}</li>)}</ul></Cartao>}
    {l.length > 0 && <Cartao titulo="Descontos"><div className="rolagem"><table className="cel"><thead><tr><th>Cliente</th><th>Representante</th><th className="n">Desconto</th><th className="n">Total</th><th>Justificativa</th><th>Decisão</th></tr></thead><tbody>{l.map((a: any) => <tr key={a.id}><td><strong>{a.nome_fantasia}</strong><small><Link href={`/pedidos/${a.pedido_id}`}>Pedido {a.numero}</Link>, {quando(a.criado_em)}</small></td><td data-r="Representante"><span>{a.representante}<small>{a.regiao}</small></span></td><td className="n" data-r="Desconto"><strong>{pct(a.desconto_pct)}</strong></td><td className="n" data-r="Total">{brl(a.total)}</td><td>{a.motivo}</td>
      <td>{a.pode ? <div className="acoes"><Acao rotulo="Aprovar" estilo="p" rota={`/aprovacoes/${a.id}/decidir`} corpo={{ decisao: 'aprovada' }} titulo={`Aprovar ${pct(a.desconto_pct)} para ${a.nome_fantasia}?`} explica={`O pedido de ${brl(a.total)} é confirmado na hora.`} /><Acao rotulo="Recusar" rota={`/aprovacoes/${a.id}/decidir`} corpo={{ decisao: 'recusada' }} titulo="Recusar desconto" motivo="Explique para o representante" campo="comentario" confirmar="Recusar" /></div> : <span className="nota">Aguarda a diretora</span>}</td></tr>)}</tbody></table></div></Cartao>}
    <Cartao titulo="Últimas decisões">{decididas.length ? <ul className="lista">{decididas.map((a: any) => <li key={a.id}><div><Link href={`/pedidos/${a.pedido_id}`}>Pedido {a.numero}</Link>, {a.nome_fantasia}<br /><span className="nota">{pct(a.desconto_pct)} de {brl(a.total)} · {a.decisor}, {quando(a.decidido_em)}{a.comentario && ` · ${a.comentario}`}</span></div><span className={`e ${a.situacao === 'aprovada' ? 'verde' : 'verm'}`}>{a.situacao === 'aprovada' ? 'Aprovado' : 'Recusado'}</span></li>)}</ul> : <p className="vazio">Nenhuma decisão ainda.</p>}</Cartao></>;
}
