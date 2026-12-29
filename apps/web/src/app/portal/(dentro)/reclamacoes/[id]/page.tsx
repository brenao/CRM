import type { Metadata } from 'next';
import Link from 'next/link';
import { api, filtros } from '@/lib/api';
import { CASO, quando } from '@/lib/formato';
import { Anexar, Fotos } from '@/ui/anexos';
import { Cartao, Dado, Topo } from '@/ui/base';
import { EtapaCaso } from '@/ui/caso';
import { Acao } from '@/ui/form';
import { FormAjuste } from '@/ui/formulario';
export const metadata: Metadata = { title: 'Reclamação' };
export default async function Caso({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { id } = await params, { f } = await filtros(searchParams, ['nova', 'falha']), c = await api(`/portal/casos/${id}`), aberto = !['encerrado', 'unido', 'cancelado'].includes(c.situacao);
  return <><Topo titulo={c.titulo} voltar={['/portal', 'Reclamações']} sub={<>{c.protocolo} · <EtapaCaso s={c.situacao} /></>} />
    {f.nova && <p className="aviso verde" role="status"><span>Recebemos sua reclamação. O protocolo é <strong>{c.protocolo}</strong>{c.prazo && <> e respondemos até {quando(c.prazo)}</>}.</span></p>}{f.falha && <p className="aviso laranja" role="alert">Um arquivo não foi enviado: {f.falha.slice(0, 200)}</p>}
    {c.situacao === 'encerrado' && c.cliente_aceitou === null && <div className="aviso laranja"><strong>A solução resolveu o problema?</strong><span className="acoes"><Acao rotulo="Sim, resolveu" estilo="p" rota={`/portal/casos/${id}/aceite`} corpo={{ aceitou: true }} /><Acao rotulo="Não resolveu" rota={`/portal/casos/${id}/aceite`} corpo={{ aceitou: false }} titulo="O que faltou resolver?" explica="Vamos reabrir a reclamação." motivo="Conte para nós" campo="comentario" confirmar="Reabrir" /></span></div>}
    {c.unido_a && <p className="aviso"><span>Continuamos esta conversa em <Link href={`/portal/reclamacoes/${c.unido_a}`}>outra reclamação sua</Link>, sobre o mesmo assunto.</span></p>}
    <div className="duas"><Cartao titulo="Conversa"><ol className="conversa"><li className="cliente"><header><strong>{c.cliente}</strong><small>{quando(c.criado_em)}</small></header><p className="texto">{c.descricao}</p></li>
      {c.eventos.filter((e: any) => e.tipo !== 'abertura').map((e: any) => e.tipo === 'etapa' ? <li key={e.id} className="marco">{quando(e.em)} · {CASO[e.para]}{e.texto && `: ${e.texto}`}</li> : <li key={e.id} className={e.de_voces ? 'cliente' : ''}><header><strong>{e.de_voces ? c.cliente : 'Rosset'}</strong><small>{quando(e.em)}</small></header><p className="texto">{e.texto}</p></li>)}</ol>
      {aberto && <FormAjuste key={c.eventos.length} metodo="POST" rota={`/portal/casos/${id}/mensagens`} campos={[{ n: 'texto', r: 'Escrever para a Rosset', tipo: 'area' }]} confirmar="Enviar" salvo="Mensagem enviada." />}</Cartao>
    <div className="pilha"><Cartao titulo="Dados"><dl className="dados um">{c.prazo && aberto && <Dado r="Prazo">{quando(c.prazo)}</Dado>}<Dado r="Assunto">{c.categoria ?? 'Em definição'}</Dado>{c.pedido && <Dado r="Pedido">{c.pedido}</Dado>}{c.lote && <Dado r="Lote">{c.lote}</Dado>}</dl></Cartao><Cartao titulo="Fotos e arquivos"><Fotos itens={c.anexos} base="/portal/anexos" />{aberto && <Anexar rota={`/portal/casos/${id}/anexos`} />}</Cartao></div></div></>;
}
