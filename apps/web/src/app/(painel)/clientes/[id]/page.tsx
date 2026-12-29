import type { Metadata } from 'next';
import Link from 'next/link';
import { api, filtros, quemSouEu } from '@/lib/api';
import { brl, cnpj, data, plural, quando, SEGMENTO, TIPO } from '@/lib/formato';
import { Cartao, Dado, Paginas, Situacao, Topo } from '@/ui/base';
import { ListaCasos, Saude } from '@/ui/caso';
import { Oportunidades, Perdas, Visao } from './visao';
import { Contatos } from './contatos';
export const metadata: Metadata = { title: 'Cliente' };

export default async function Cliente({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { id } = await params, eu = await quemSouEu(), { f } = await filtros(searchParams, ['aba', 'pagina']);
  const { conta: c, carteira, grupo, resumo } = await api(`/contas/${id}`);
  const venda = ['representante', 'gerente', 'diretora'].includes(eu.perfil), veContato = venda || eu.perfil === 'atendimento', vePedido = eu.perfil !== 'marketing', veCaso = venda || ['atendimento', 'qualidade'].includes(eu.perfil);
  const saude = venda ? await api(`/contas/${id}/perdas`) : null, casos = veCaso ? await api(`/casos?conta=${id}`) : null, abertos = casos?.itens.filter((k: any) => !['encerrado', 'unido', 'cancelado'].includes(k.situacao)) ?? [];
  const abas = [...(venda ? [['', 'Visão geral'], ['perdas', 'Compras e quedas']] : []), ...(veCaso ? [['casos', 'Reclamações']] : []), [venda ? 'cadastro' : '', 'Cadastro'], ...(veContato ? [['contatos', 'Contatos']] : []), ...(vePedido ? [['pedidos', 'Pedidos']] : []), ...(venda ? [['propostas', 'Propostas'], ['oportunidades', 'Oportunidades']] : [])] as [string, string][];
  const aba = abas.some(([a]) => a === f.aba) ? f.aba : '';
  return (
    <>
      <Topo titulo={c.nome_fantasia} voltar={['/clientes', 'Clientes']} sub={<>{c.cidade}, {c.uf} · {c.representante}{saude && <> <Saude s={saude.saude} /></>}{!c.ativa && <> <span className="e verm">Inativo</span></>}</>}>
        {(venda || eu.perfil === 'atendimento') && c.ativa && <Link className="b" href={`/casos/novo?cliente=${id}`}>Registrar reclamação</Link>}
        {venda && <><Link className="b" href={`/clientes/${id}/editar`}>Editar</Link>{c.ativa && <><Link className="b" href={`/propostas/nova?cliente=${id}`}>Nova proposta</Link><Link className="b p" href={`/pedidos/novo?cliente=${id}`}>Novo pedido</Link></>}</>}
      </Topo>
      {eu.perfil === 'marketing' && c.critico && <p className="aviso laranja">Este cliente tem reclamação crítica aberta. Não envie campanha até ela ser resolvida.</p>}
      {abertos.length > 0 && aba !== 'casos' && <div className={`aviso ${abertos.some((k: any) => k.gravidade === 'critica' || k.vencido) ? 'verm' : 'laranja'}`}><span>{plural(abertos.length, 'reclamação aberta', 'reclamações abertas')}: {abertos.slice(0, 3).map((k: any, i: number) => <span key={k.id}>{i > 0 && ', '}<Link href={`/casos/${k.id}`}>{k.titulo}</Link>{k.vencido && ' (fora do prazo)'}</span>)}</span></div>}
      {vePedido && <section className="numeros" aria-label="Indicadores"><div><span>Compras em 12 meses</span><strong>{brl(resumo.compras_12m)}</strong><span>{plural(resumo.pedidos_12m, 'pedido', 'pedidos')}</span></div><div><span>Último pedido</span><strong>{data(resumo.ultimo_pedido) || 'Nenhum'}</strong></div><div><span>Entregas atrasadas</span><strong>{resumo.atrasados}</strong></div></section>}
      <nav className="abas" aria-label="Partes do cadastro">{abas.map(([a, n]) => <Link key={a} href={a ? `?aba=${a}` : `/clientes/${id}`} aria-current={a === aba ? 'page' : undefined} scroll={false}>{n}</Link>)}</nav>
      {aba === '' && venda && <Visao id={id} s={saude} />}
      {aba === 'perdas' && <Perdas s={saude} chefia={eu.perfil !== 'representante'} />}
      {aba === 'oportunidades' && <Oportunidades id={id} />}
      {aba === 'casos' && <Cartao><ListaCasos itens={casos.itens} vazio="Nenhuma reclamação deste cliente." semCliente /></Cartao>}
      {aba === (venda ? 'cadastro' : '') && <div className="duas">
        <div className="pilha">
          <Cartao titulo="Cadastro"><dl className="dados"><Dado r="CNPJ">{cnpj(c.cnpj)}</Dado><Dado r="Razão social">{c.razao_social}</Dado><Dado r="Tipo">{TIPO[c.tipo]}</Dado><Dado r="Segmentos">{c.segmentos.map((s: string) => SEGMENTO[s]).join(', ')}</Dado><Dado r="Região">{c.regiao}</Dado><Dado r="Gerente regional">{c.gerente}</Dado><Dado r="Código externo">{c.codigo_externo}</Dado><Dado r="Observação">{c.observacao}</Dado></dl></Cartao>
          {(grupo.length > 1 || c.matriz_id) && <Cartao titulo="Grupo econômico" sub="Compras em 12 meses das contas que você pode ver"><ul className="lista">{grupo.map((g: any) => <li key={g.id}><div>{g.id === id ? <strong>{g.nome_fantasia}</strong> : <Link href={`/clientes/${g.id}`}>{g.nome_fantasia}</Link>} {g.matriz && <span className="e">Matriz</span>}<br /><span className="nota">{g.cidade}, {g.uf}</span></div>{vePedido && brl(g.compras_12m)}</li>)}</ul>{vePedido && <div className="soma"><div className="total"><span>Total do grupo</span><span>{brl(grupo.reduce((s: number, g: any) => s + Math.round(Number(g.compras_12m) * 100), 0) / 100)}</span></div></div>}</Cartao>}
        </div>
        <Cartao titulo="Histórico da carteira"><ol className="linha-tempo">{carteira.map((h: any) => <li key={h.inicio}><strong>{h.representante}</strong><small>{h.regiao} · desde {quando(h.inicio)}</small><small>{h.motivo}{h.autor && `, por ${h.autor}`}</small></li>)}</ol></Cartao>
      </div>}
      {aba === 'contatos' && <Contatos conta={id} contatos={await api(`/contas/${id}/contatos`)} edita={venda} libera={venda || eu.perfil === 'atendimento'} />}
      {aba === 'pedidos' && <Lista tipo="pedidos" conta={id} pagina={f.pagina} />}
      {aba === 'propostas' && <Lista tipo="propostas" conta={id} pagina={f.pagina} />}
    </>
  );
}
async function Lista({ tipo, conta, pagina }: { tipo: 'pedidos' | 'propostas'; conta: string; pagina: string }) {
  const r = await api(`/${tipo}?conta=${conta}&pagina=${Number(pagina) || 1}`), ped = tipo === 'pedidos';
  return <Cartao>{r.itens.length ? <div className="rolagem"><table className="cel"><thead><tr><th>{ped ? 'Pedido' : 'Proposta'}</th><th>Data</th><th>{ped ? 'Entrega prometida' : 'Validade'}</th><th>Situação</th><th className="n">Total</th></tr></thead><tbody>{r.itens.map((p: any) => <tr key={p.id}><td><Link href={`/${tipo}/${p.id}`}>{p.numero}</Link></td><td data-r="Data">{data(p.data ?? p.criado_em)}</td><td data-r={ped ? 'Entrega prometida' : 'Validade'}>{data(p.data_prometida ?? p.validade)}</td><td data-r="Situação"><span><Situacao s={p.situacao} atrasado={p.atrasado} /></span></td><td className="n" data-r="Total">{brl(p.total)}</td></tr>)}</tbody></table></div> : <p className="vazio">{ped ? 'Nenhum pedido ainda.' : 'Nenhuma proposta ainda.'}</p>}<Paginas total={r.total} porPagina={r.por_pagina} pagina={Number(pagina) || 1} filtros={{ aba: tipo }} /></Cartao>;
}
