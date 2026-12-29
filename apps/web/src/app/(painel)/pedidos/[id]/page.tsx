import type { Metadata } from 'next';
import Link from 'next/link';
import { api, filtros, quemSouEu } from '@/lib/api';
import { AJUSTE, brl, data, num, pct, PEDIDO, preco, quando } from '@/lib/formato';
import { Cartao, Dado, Situacao, Topo } from '@/ui/base';
import { ListaCasos } from '@/ui/caso';
import { Acao } from '@/ui/form';
import { Ajustar, Entregar } from './acoes';
export const metadata: Metadata = { title: 'Pedido' };
const PASSOS = ['rascunho', 'em_aprovacao', 'confirmado', 'em_preparacao', 'entregue_parcial', 'entregue'];

export default async function Pedido({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { id } = await params, { f } = await filtros(searchParams, ['aviso', 'falha']), eu = await quemSouEu(), p = await api(`/pedidos/${id}`), s = p.situacao as string;
  const venda = ['representante', 'gerente', 'diretora'].includes(eu.perfil), chefia = ['gerente', 'diretora'].includes(eu.perfil), aberto = ['confirmado', 'em_preparacao', 'entregue_parcial'].includes(s);
  const passou = new Set([s, 'rascunho', ...p.eventos.map((x: any) => x.para)]), onde = PASSOS.indexOf(s);
  const passos = PASSOS.filter((x) => passou.has(x) || (s !== 'cancelado' && PASSOS.indexOf(x) > onde && !['em_aprovacao', 'entregue_parcial'].includes(x)));
  const recusada = s === 'rascunho' && p.aprovacoes.at(-1)?.situacao === 'recusada' ? p.aprovacoes.at(-1) : null, espera = p.aprovacoes.find((a: any) => a.situacao === 'pendente');
  const reclama = !['administrador', 'marketing'].includes(eu.perfil), casos = reclama ? (await api(`/casos?pedido=${id}`)).itens : [], entregue = !['rascunho', 'em_aprovacao', 'cancelado'].includes(s);
  const item = new Map<string, any>(p.itens.map((i: any) => [i.id, i]));
  return (
    <>
      <Topo titulo={`Pedido ${p.numero}`} voltar={['/pedidos', 'Pedidos']} sub={<><Link href={`/clientes/${p.conta_id}`}>{p.nome_fantasia}</Link> · <Situacao s={s} atrasado={p.atrasado} /></>}>
        {venda && <Acao rotulo="Repetir pedido" rota={`/pedidos/${id}/repetir`} titulo="Repetir este pedido?" explica="Abre um rascunho com os mesmos itens e os preços de hoje." confirmar="Criar rascunho" ir="/pedidos/:id/editar" />}
        {venda && (['rascunho', 'em_aprovacao', 'confirmado'].includes(s) || (s === 'em_preparacao' && chefia)) && <Acao rotulo="Cancelar pedido" estilo="r" rota={`/pedidos/${id}/cancelar`} titulo="Cancelar este pedido?" motivo="Motivo do cancelamento" confirmar="Cancelar pedido" />}
        {venda && s === 'rascunho' && <><Link className="b" href={`/pedidos/${id}/editar`}>Editar</Link><Acao rotulo="Confirmar" estilo="p" rota={`/pedidos/${id}/confirmar`} corpo={{ versao: p.versao }} /></>}
        {venda && s === 'confirmado' && <Acao rotulo="Iniciar preparação" rota={`/pedidos/${id}/preparar`} />}
        {chefia && s === 'entregue_parcial' && <Acao rotulo="Encerrar saldo" rota={`/pedidos/${id}/encerrar-saldo`} titulo="Encerrar o saldo do pedido?" explica="O pedido fecha como entregue, sem o que falta." motivo="Motivo" />}
        {reclama && eu.perfil !== 'qualidade' && entregue && <Link className="b" href={`/casos/novo?cliente=${p.conta_id}&pedido=${id}`}>Registrar reclamação</Link>}
        {venda && aberto && <Entregar id={id} itens={p.itens} minimo={p.data} />}
        {chefia && s === 'entregue' && <Ajustar id={id} />}
      </Topo>
      {f.aviso === 'precos' && s === 'rascunho' && <p className="aviso laranja" role="status">A tabela de preço mudou desde o rascunho. Atualizamos o total: confira e confirme.</p>}
      {f.falha && s === 'rascunho' && <p className="aviso verm" role="alert">O rascunho foi salvo, mas não confirmado. {f.falha.slice(0, 200)}</p>}
      {recusada && <p className="aviso laranja">Desconto de {pct(recusada.desconto_pct)} recusado por {recusada.decisor}: {recusada.comentario}</p>}
      {espera && <p className="aviso">O desconto de {pct(espera.desconto_pct)} aguarda {espera.nivel === 'gerente' ? 'a gerência regional' : 'a diretora de vendas'} desde {quando(espera.criado_em)}.</p>}
      {s === 'cancelado' && <p className="aviso verm">Cancelado: {p.motivo_cancelamento ?? 'motivo não informado na planilha'}</p>}
      <ol className="passos" aria-label="Etapas do pedido">{passos.map((x) => <li key={x} className={PASSOS.indexOf(x) <= onde || (s === 'cancelado' && passou.has(x)) ? 'feito' : ''} aria-current={x === s ? 'step' : undefined}>{PEDIDO[x]}</li>)}</ol>
      <div className="duas">
        <div className="pilha">
          <Cartao titulo="Itens"><div className="rolagem"><table className="cel"><thead><tr><th>Artigo</th><th className="n">Pedido</th><th className="n">Entregue</th><th className="n">Preço</th><th className="n">Total</th></tr></thead><tbody>{p.itens.map((i: any) => <tr key={i.id}><td><strong>{i.artigo}</strong><small>{i.cor}</small></td><td className="n" data-r="Pedido">{num(i.quantidade)} {i.unidade}</td><td className="n" data-r="Entregue">{num(i.entregue)} {i.unidade}</td><td className="n" data-r="Preço">{preco(i.preco)}</td><td className="n" data-r="Total">{brl(i.total)}</td></tr>)}</tbody></table></div>
            <div className="soma"><div><span>Subtotal</span><span>{brl(p.subtotal)}</span></div><div><span>Desconto</span><span>{pct(p.desconto_pct)}</span></div><div className="total"><span>Total</span><span>{brl(p.total)}</span></div></div></Cartao>
          {(p.entregas.length > 0 || aberto) && <Cartao titulo="Entregas" sub="O lote liga cada entrega ao tecido que o cliente recebeu.">{p.entregas.length ? <ul className="lista">{p.entregas.map((e: any) => <li key={e.id}><div><strong>Entrega {e.sequencia}, {data(e.data)}</strong> {e.atrasada && <span className="e laranja">Fora do prazo</span>}<br /><span className="nota">Nota {e.nota_fiscal} · registrada por {e.autor}</span>{e.itens.map((i: any) => <div key={i.pedido_item_id}>{num(i.quantidade)} {item.get(i.pedido_item_id)?.unidade} de {item.get(i.pedido_item_id)?.artigo}, {item.get(i.pedido_item_id)?.cor}{i.lotes.length > 0 && <span className="nota"> · {i.lotes.length > 1 ? 'lotes' : 'lote'} {i.lotes.map((l: any, k: number) => <span key={l.id}>{k > 0 && ', '}<Link href={`/lotes/${l.id}`}>{l.codigo}</Link>{i.lotes.length > 1 && ` (${num(l.quantidade)})`}</span>)}</span>}</div>)}</div></li>)}</ul> : <p className="vazio">Nada entregue ainda.</p>}</Cartao>}
          {casos.length > 0 && <Cartao titulo="Reclamações deste pedido"><ListaCasos itens={casos} vazio="" semCliente /></Cartao>}
          {p.ajustes.length > 0 && <Cartao titulo="Ajustes depois da entrega"><ul className="lista">{p.ajustes.map((a: any) => <li key={a.criado_em}><div><strong>{AJUSTE[a.tipo]}</strong>: {a.descricao}<br /><span className="nota">{a.motivo} · {a.autor}, {quando(a.criado_em)}</span></div>{a.valor && brl(a.valor)}</li>)}</ul></Cartao>}
        </div>
        <div className="pilha">
          <Cartao titulo="Dados do pedido"><dl className="dados um"><Dado r="Data">{data(p.data)}</Dado><Dado r="Entrega prometida">{data(p.data_prometida)}</Dado><Dado r="Pagamento">{p.condicao}</Dado><Dado r="Contato">{p.contato}</Dado><Dado r="Representante e região na venda">{p.representante}, {p.regiao}</Dado>{p.proposta_numero && <Dado r="Proposta"><Link href={`/propostas/${p.proposta_id}`}>{p.proposta_numero}</Link></Dado>}{p.codigo_externo && <Dado r="Número na planilha">{p.codigo_externo}</Dado>}{p.observacao && <Dado r="Observação">{p.observacao}</Dado>}</dl></Cartao>
          <Cartao titulo="Histórico"><ol className="linha-tempo">{[...p.eventos].reverse().map((x: any) => <li key={x.em}><strong>{PEDIDO[x.para]}</strong><small>{quando(x.em)}, {x.autor}</small>{x.motivo && <small>{x.motivo}</small>}</li>)}<li><strong>Criado</strong><small>{quando(p.criado_em)}, {p.autor}</small></li></ol></Cartao>
        </div>
      </div>
    </>
  );
}
