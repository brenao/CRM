import type { Metadata } from 'next';
import { api, filtros } from '@/lib/api';
import { data, preco, UNIDADE } from '@/lib/formato';
import { Cartao, Topo } from '@/ui/base';
import { Acao } from '@/ui/form';
import Link from 'next/link';
import { FormTabela } from '../form';
export const metadata: Metadata = { title: 'Tabela de preço' };
export default async function Tabela({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { id } = await params, { f } = await filtros(searchParams, ['editar']), t = await api(`/tabelas/${id}`);
  if (f.editar && !t.publicada) return <><Topo titulo={`Editar ${t.nome}`} voltar={[`/precos/${id}`, t.nome]} /><FormTabela tabela={t} artigos={(await api<any[]>('/artigos')).filter((a) => a.ativo)} /></>;
  return <><Topo titulo={t.nome} sub={`De ${data(t.inicio)} ${t.fim ? `até ${data(t.fim)}` : 'em diante'}${t.publicada ? '' : ' · rascunho'}`} voltar={['/artigos', 'Artigos e preços']}>{!t.publicada && <><Link className="b" href="?editar=1">Editar</Link><Acao rotulo="Publicar" estilo="p" rota={`/tabelas/${id}/publicar`} titulo="Publicar esta tabela?" explica={`Ela passa a valer em ${data(t.inicio)} e não pode mais ser alterada. A tabela atual termina na véspera.`} /></>}</Topo>
    <Cartao><div className="rolagem"><table className="cel"><thead><tr><th>Artigo</th><th>Unidade</th><th className="n">Preço</th></tr></thead><tbody>{t.itens.map((i: any) => <tr key={i.artigo_id}><td><strong>{i.nome}</strong><small>{i.codigo}</small></td><td data-r="Unidade">{UNIDADE[i.unidade]}</td><td className="n" data-r="Preço">{preco(i.preco)}</td></tr>)}</tbody></table></div></Cartao></>;
}
