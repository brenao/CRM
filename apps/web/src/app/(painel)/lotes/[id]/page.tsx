import type { Metadata } from 'next';
import Link from 'next/link';
import { api, quemSouEu } from '@/lib/api';
import { data, FORMA, num, plural } from '@/lib/formato';
import { Cartao, Topo } from '@/ui/base';
import { EtapaCaso } from '@/ui/caso';
import { BotaoForm } from '@/ui/formulario';
export const metadata: Metadata = { title: 'Lote' };
export default async function Lote({ params }: { params: Promise<{ id: string }> }) {
  const eu = await quemSouEu(), l = await api(`/lotes/${(await params).id}`), avisa = eu.perfil !== 'qualidade', falta = l.clientes.filter((c: any) => !c.avisado_em).length;
  const link = (h: string, n: React.ReactNode) => (eu.perfil === 'qualidade' ? n : <Link href={h}>{n}</Link>);
  return <><Topo titulo={`Lote ${l.codigo}`} sub={`${l.artigo}, ${l.cor}`} voltar={['/lotes', 'Lotes']} />
    {l.casos.length > 0 && <Cartao titulo="Reclamações deste lote"><ul className="lista">{l.casos.map((c: any) => <li key={c.id}><div><Link href={`/casos/${c.id}`}>{c.protocolo}</Link> {c.eh_principal && <span className="e azul">Caso principal</span>}<br />{c.cliente}: {c.titulo}{c.causa_raiz && <><br /><span className="nota">Causa: {c.causa_raiz}</span></>}</div><EtapaCaso s={c.situacao} /></li>)}</ul></Cartao>}
    <Cartao titulo="Quem recebeu" sub={`${plural(l.clientes.length, 'cliente', 'clientes')}${l.casos.length ? `, ${falta} ainda sem aviso` : ''}`}><div className="rolagem"><table className="cel"><thead><tr><th>Cliente</th><th>Representante</th><th className="n">Quantidade</th><th>Última entrega</th><th>Reclamações</th><th>Aviso</th></tr></thead><tbody>{l.clientes.map((c: any) => <tr key={c.id}><td>{link(`/clientes/${c.id}`, c.nome_fantasia)}<small>{c.cidade}, {c.uf}</small></td><td data-r="Representante">{c.representante}</td><td className="n" data-r="Quantidade">{num(c.quantidade)} {l.unidade}</td><td data-r="Última entrega">{data(c.ultima)}</td><td data-r="Reclamações">{c.casos || 'Nenhuma'}</td>
      <td data-r="Aviso">{c.avisado_em ? <span>Avisado em {data(c.avisado_em)}<small>{FORMA[c.forma]}, por {c.avisado_por}{c.observacao && `: ${c.observacao}`}</small></span> : avisa ? <BotaoForm rotulo="Registrar aviso" titulo={`Aviso a ${c.nome_fantasia}`} explica="O CRM guarda que o cliente foi avisado. A mensagem é enviada por você." rota={`/lotes/${l.id}/avisos`} corpo={{ conta_id: c.id }} campos={[{ n: 'forma', r: 'Como avisou', tipo: 'escolha', opcoes: Object.entries(FORMA) }, { n: 'observacao', r: 'Observação', livre: true, max: 500, larga: true }]} /> : 'Não avisado'}</td></tr>)}</tbody></table></div></Cartao>
    <Cartao titulo="Entregas"><div className="rolagem"><table className="cel"><thead><tr><th>Pedido</th><th>Cliente</th><th>Entrega</th><th>Nota</th><th className="n">Quantidade</th></tr></thead><tbody>{l.entregas.map((e: any, k: number) => <tr key={k}><td>{link(`/pedidos/${e.pedido_id}`, e.numero)}</td><td data-r="Cliente">{e.nome_fantasia}</td><td data-r="Entrega">{data(e.data)}</td><td data-r="Nota">{e.nota_fiscal}</td><td className="n" data-r="Quantidade">{num(e.quantidade)} {l.unidade}</td></tr>)}</tbody></table></div></Cartao></>;
}
