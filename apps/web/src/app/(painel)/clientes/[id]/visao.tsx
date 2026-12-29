import Link from 'next/link';
import { api } from '@/lib/api';
import { data, ETAPA, hoje, plural, quando, QUEDA, reais } from '@/lib/formato';
import { Cartao, Dado } from '@/ui/base';
import { Compras } from '@/ui/caso';
import { Acao } from '@/ui/form';
import { BotaoForm } from '@/ui/formulario';
import { Meses } from '@/ui/grafico';
import { Tarefas } from '../../tarefas';

const NovaAcao = ({ id, queda }: { id: string; queda?: string }) => <BotaoForm rotulo="Nova ação" rota="/tarefas" corpo={{ conta_id: id, queda_id: queda }} campos={[{ n: 'titulo', r: 'O que fazer', larga: true }, { n: 'vence_em', r: 'Até quando', tipo: 'data', min: hoje(), valor: hoje(3) }, { n: 'responsavel', r: 'Quem faz', tipo: 'escolha', opcoes: [['eu', 'Eu'], ['representante', 'Representante da conta']], valor: 'eu' }]} />;
export async function Visao({ id, s }: { id: string; s: any }) {
  const h = await api(`/contas/${id}/historico`);
  return <div className="duas"><div className="pilha"><Cartao titulo="Compras por mês" sub={<Compras s={s.situacao} />}><Meses meses={h.meses} /></Cartao>
    <Cartao titulo="Linha do tempo">{h.linha.length ? <ol className="linha-tempo">{h.linha.map((x: any, i: number) => <li key={i}><strong>{x.link ? <Link href={x.link}>{x.titulo}</Link> : x.titulo}</strong>{x.valor && ` · ${reais(x.valor)}`}<small>{['pedido', 'atraso'].includes(x.tipo) ? data(x.em) : quando(x.em)}</small></li>)}</ol> : <p className="vazio">Nada registrado ainda.</p>}</Cartao></div>
    <div className="pilha"><Cartao titulo="Próxima ação" acao={<NovaAcao id={id} />}><Tarefas itens={s.tarefas} /></Cartao></div></div>;
}
export function Perdas({ s, chefia }: { s: any; chefia: boolean }) {
  const aberta = s.quedas.find((q: any) => !['recuperada', 'perdida'].includes(q.situacao));
  return <div className="duas"><div className="pilha">
    <Cartao titulo="Comparação de compras" sub={s.dia ? `Últimos ${s.dias} dias contra o mesmo período do ano passado` : 'Ainda sem cálculo para este cliente'}>{s.dia && <dl className="dados"><Dado r="Situação"><Compras s={s.situacao} /></Dado><Dado r="Agora">{reais(s.atual)}</Dado><Dado r="Ano passado">{reais(s.anterior)}</Dado><Dado r="Diferença perdida">{reais(s.perdida)}</Dado><Dado r="Intervalo normal entre pedidos">{s.intervalo_dias ? plural(Math.round(Number(s.intervalo_dias)), 'dia', 'dias') : 'Poucos pedidos para calcular'}</Dado><Dado r="Último pedido">{data(s.ultimo_pedido)}</Dado></dl>}</Cartao>
    {s.quedas.map((q: any) => <Cartao key={q.id} titulo={q.regra === 'parada' ? 'Parou de comprar' : 'Comprando menos'} sub={`Desde ${data(q.inicio)} · ${QUEDA[q.situacao]}`} acao={!['recuperada', 'perdida'].includes(q.situacao) && <div className="acoes">
      <BotaoForm rotulo={q.motivo ? 'Mudar motivo' : 'Registrar motivo'} estilo={q.motivo ? '' : 'p'} rota={`/quedas/${q.id}/motivo`} campos={[{ n: 'motivo_id', r: 'Motivo informado pelo cliente', tipo: 'escolha', opcoes: s.motivos.map((m: any) => [m.id, m.nome]), valor: q.motivo_id }, { n: 'detalhe', r: 'Detalhe', tipo: 'area', livre: true, max: 500, valor: q.motivo_detalhe }]} />
      {q.situacao === 'em_contato' && <Acao rotulo="Em recuperação" rota={`/quedas/${q.id}/etapa`} corpo={{ para: 'em_recuperacao' }} titulo="O cliente aceitou retomar?" motivo="O que foi combinado" campo="nota" />}
      {q.situacao !== 'detectada' && <Acao rotulo="Dar como perdida" estilo="r" rota={`/quedas/${q.id}/etapa`} corpo={{ para: 'perdida' }} titulo="Encerrar como perda?" explica="Se o cliente voltar a comprar no ritmo de antes, o CRM marca o retorno." motivo="O que levou à perda" campo="nota" />}
      {chefia && !q.acao_em && <BotaoForm rotulo="Cobrar contato" rota={`/quedas/${q.id}/cobrar`} campos={[{ n: 'mensagem', r: `Mensagem para ${q.representante}`, tipo: 'area', max: 500 }]} confirmar="Enviar" />}</div>}>
      <dl className="dados"><Dado r="Valor perdido">{reais(q.valor_perdido)}</Dado><Dado r="Motivo">{q.motivo ? `${q.motivo}${q.motivo_detalhe ? `: ${q.motivo_detalhe}` : ''}` : 'Ainda não registrado'}</Dado>{q.valor_recuperado && <Dado r="Recuperado">{reais(q.valor_recuperado)}</Dado>}</dl>
      {q.casos.length > 0 && <div><h3>Reclamações perto da queda</h3><ul>{q.casos.map((k: any) => <li key={k.id}><Link href={`/casos/${k.id}`}>{k.protocolo}</Link>: {k.titulo}, {data(k.criado_em)}</li>)}</ul><p className="nota">A proximidade é uma pista. O motivo certo é o que o cliente disser.</p></div>}
      <ol className="linha-tempo">{q.eventos.map((e: any, i: number) => <li key={i}><strong>{e.tipo === 'etapa' ? QUEDA[e.para] : e.tipo === 'motivo' ? 'Motivo registrado' : e.tipo === 'cobranca' ? 'Gestão pediu contato' : 'Anotação'}</strong>{e.texto && <span>: {e.texto}</span>}<small>{quando(e.em)}, {e.autor ?? 'CRM'}</small></li>)}</ol></Cartao>)}
    {!s.quedas.length && <Cartao><p className="vazio">Nenhuma queda registrada para este cliente.</p></Cartao>}
  </div><Cartao titulo="Próxima ação" acao={<NovaAcao id={s.id} queda={aberta?.id} />}><Tarefas itens={s.tarefas} /></Cartao></div>;
}
export async function Oportunidades({ id }: { id: string }) {
  const r = await api(`/oportunidades?conta=${id}`);
  return <Cartao titulo="Oportunidades" sub="Abertas e encerradas nos últimos 90 dias" acao={<Link className="b p" href={`/funil/nova?cliente=${id}`}>Nova oportunidade</Link>}>{r.itens.length ? <ul className="lista">{r.itens.map((o: any) => <li key={o.id}><div><Link href={`/funil/${o.id}`}>{o.titulo}</Link><br /><span className="nota">{ETAPA[o.etapa]} · previsão {data(o.previsao)}</span></div>{reais(o.valor)}</li>)}</ul> : <p className="vazio">Nenhuma oportunidade.</p>}</Cartao>;
}
