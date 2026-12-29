import type { Metadata } from 'next';
import Link from 'next/link';
import { api } from '@/lib/api';
import { brl, data, num, pct, preco } from '@/lib/formato';
import { Cartao, Dado, Situacao, Topo } from '@/ui/base';
import { Acao } from '@/ui/form';
export const metadata: Metadata = { title: 'Proposta' };
export default async function Proposta({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, p = await api(`/propostas/${id}`), s = p.situacao;
  return <><Topo titulo={`Proposta ${p.numero}`} voltar={['/propostas', 'Propostas']} sub={<><Link href={`/clientes/${p.conta_id}`}>{p.nome_fantasia}</Link> · <Situacao s={s} /></>}>
      <a className="b" href={`/api/propostas/${id}/pdf`} download>Baixar PDF</a>
      {s === 'rascunho' && <><Link className="b" href={`/propostas/${id}/editar`}>Editar</Link><Acao rotulo="Marcar como enviada" estilo="p" rota={`/propostas/${id}/enviar`} titulo="Proposta enviada ao cliente?" explica="Baixe o PDF e envie pelo seu e-mail ou WhatsApp. Depois de marcada como enviada, a proposta não muda mais." confirmar="Sim, enviei" /></>}
      {s === 'enviada' && <><Acao rotulo="Cliente recusou" rota={`/propostas/${id}/recusar`} titulo="Registrar recusa" motivo="Por que o cliente recusou?" confirmar="Registrar recusa" /><Acao rotulo="Cliente aceitou: criar pedido" estilo="p" rota={`/propostas/${id}/pedido`} ir="/pedidos/:id" /></>}
      {p.pedido && <Link className="b p" href={`/pedidos/${p.pedido.id}`}>Ver pedido {p.pedido.numero}</Link>}
    </Topo>
    {p.desconto_acima && s !== 'aceita' && <p className="aviso laranja">O desconto de {pct(p.desconto_pct)} vai precisar de aprovação quando virar pedido. O PDF avisa o cliente disso.</p>}
    <div className="duas"><Cartao titulo="Itens"><Itens itens={p.itens} /><div className="soma"><div><span>Subtotal</span><span>{brl(p.subtotal)}</span></div><div><span>Desconto</span><span>{pct(p.desconto_pct)}</span></div><div className="total"><span>Total</span><span>{brl(p.total)}</span></div></div></Cartao>
      <Cartao titulo="Condições"><dl className="dados um"><Dado r="Válida até">{data(p.validade)}</Dado><Dado r="Pagamento">{p.condicao}</Dado><Dado r="Contato">{p.contato}</Dado><Dado r="Representante">{p.representante}</Dado>{p.observacao && <Dado r="Observação">{p.observacao}</Dado>}{p.motivo_recusa && <Dado r="Motivo da recusa">{p.motivo_recusa}</Dado>}</dl></Cartao></div></>;
}
const Itens = ({ itens }: { itens: any[] }) => <div className="rolagem"><table className="cel"><thead><tr><th>Artigo</th><th className="n">Quantidade</th><th className="n">Preço</th><th className="n">Total</th></tr></thead><tbody>{itens.map((i) => <tr key={i.id}><td><strong>{i.artigo}</strong><small>{i.cor}</small></td><td className="n" data-r="Quantidade">{num(i.quantidade)} {i.unidade}</td><td className="n" data-r="Preço">{preco(i.preco)}</td><td className="n" data-r="Total">{brl(i.total)}</td></tr>)}</tbody></table></div>;
