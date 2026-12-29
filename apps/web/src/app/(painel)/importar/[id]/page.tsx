import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { api, filtros } from '@/lib/api';
import { plural } from '@/lib/formato';
import { Cartao, Paginas, Topo } from '@/ui/base';
import { Acao } from '@/ui/form';
import { Corrigir } from '../acoes';
export const metadata: Metadata = { title: 'Conferir planilha' };
export default async function Conferir({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { id } = await params, { f } = await filtros(searchParams, ['ver', 'pagina', 'sobram']), ver = ['todas', 'ignoradas'].includes(f.ver) ? f.ver : 'erros';
  const i = await api(`/importacoes/${id}?ver=${ver}&pagina=${Number(f.pagina) || 1}`), t = i.totais, ped = i.tipo === 'pedidos';
  if (i.situacao !== 'conferencia') redirect('/importar');
  const n = ped ? t.pedidos : t.linhas - t.ignoradas, oque = ped ? plural(n, 'pedido', 'pedidos') : plural(n, 'cliente', 'clientes'), total = { erros: t.erros, todas: t.linhas, ignoradas: t.ignoradas }[ver as 'erros'];
  const abas = [['erros', `Com erro (${t.erros})`], ['todas', `Todas (${t.linhas})`], ['ignoradas', `Ignoradas (${t.ignoradas})`]] as const;
  return <><Topo titulo={t.erros ? `Falta corrigir ${plural(t.erros, 'linha', 'linhas')}` : 'Tudo certo para importar'} sub={`${i.arquivo}: ${plural(t.linhas, 'linha', 'linhas')}, ${oque}`} voltar={['/importar', 'Importar planilhas']}>
      <Acao rotulo="Descartar" estilo="r" rota={`/importacoes/${id}/descartar`} titulo="Descartar esta conferência?" explica="As correções feitas aqui são perdidas. Seu arquivo original não muda." ir="/importar" />
      {!t.erros && n > 0 && <Acao rotulo={`Importar ${oque}`} estilo="p" rota={`/importacoes/${id}/gravar`} titulo={`Importar ${oque}?`} explica={t.ignoradas ? `${plural(t.ignoradas, 'linha ignorada não entra', 'linhas ignoradas não entram')}.` : 'Os registros passam a aparecer para a equipe.'} confirmar="Importar" ir="/importar" />}</Topo>
    {f.sobram && <p className="aviso">Colunas que não usamos: {f.sobram.slice(0, 300)}</p>}
    <Cartao><nav className="abas" aria-label="Linhas">{abas.map(([v, r]) => <Link key={v} href={`?ver=${v}`} aria-current={v === ver ? 'page' : undefined}>{r}</Link>)}</nav>
      {i.linhas.length ? <div className="rolagem"><table className="cel"><thead><tr><th>Linha</th><th>{ped ? 'Pedido e cliente' : 'Cliente'}</th><th>Problema</th><th>Ação</th></tr></thead><tbody>{i.linhas.map((l: any) => <tr key={l.linha}><td data-r="Linha">{l.linha}</td><td><strong>{ped ? l.dados.numero : l.dados.nome_fantasia || l.dados.razao_social}</strong><small>{ped ? l.dados.cliente || l.dados.cnpj : l.dados.cnpj}</small></td><td>{l.ignorada ? 'Ignorada' : l.erros.length ? l.erros.map((e: string) => <div key={e}>{e}</div>) : 'Sem erro'}</td><td><Corrigir id={id} linha={l} campos={i.campos} pedidos={ped} /></td></tr>)}</tbody></table></div> : <p className="vazio">Nenhuma linha aqui.</p>}
      <Paginas total={total} porPagina={50} pagina={Number(f.pagina) || 1} filtros={{ ver }} /></Cartao></>;
}
