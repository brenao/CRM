import type { Metadata } from 'next';
import Link from 'next/link';
import { api, quemSouEu } from '@/lib/api';
import { data, plural, preco, UNIDADE } from '@/lib/formato';
import { Cartao, Topo } from '@/ui/base';
import { FormArtigo } from './form';
export const metadata: Metadata = { title: 'Artigos' };
export default async function Artigos() {
  const eu = await quemSouEu(), arts = await api<any[]>('/artigos'), gere = ['administrador', 'diretora'].includes(eu.perfil), tabelas = gere ? await api<any[]>('/tabelas') : [];
  const vePreco = ['representante', 'gerente', 'diretora', 'administrador'].includes(eu.perfil);
  return <><Topo titulo={gere ? 'Artigos e preços' : 'Artigos'} sub={plural(arts.filter((a) => a.ativo).length, 'artigo ativo', 'artigos ativos')}>{gere && <><Link className="b" href="/precos/nova">Nova tabela de preço</Link><FormArtigo /></>}</Topo>
    {gere && <Cartao titulo="Tabelas de preço" sub="Uma tabela publicada não muda. Para novos preços, crie outra com a data de início.">{tabelas.length ? <ul className="lista">{tabelas.map((t) => <li key={t.id}><div><Link href={`/precos/${t.id}`}>{t.nome}</Link> {t.vigente ? <span className="e verde">Vigente</span> : t.publicada ? <span className="e">Publicada</span> : <span className="e laranja">Rascunho</span>}<br /><span className="nota">De {data(t.inicio)} {t.fim ? `até ${data(t.fim)}` : 'em diante'} · {plural(t.itens, 'artigo', 'artigos')}</span></div></li>)}</ul> : <p className="vazio">Nenhuma tabela. Sem tabela vigente, não é possível vender.</p>}</Cartao>}
    <Cartao titulo="Artigos"><div className="rolagem"><table className="cel"><thead><tr><th>Artigo</th><th>Unidade</th><th>Cores</th>{vePreco && <th className="n">Preço vigente</th>}{gere && <th><span className="so-leitor">Ação</span></th>}</tr></thead><tbody>{arts.map((a) => <tr key={a.id}><td><strong>{a.nome}</strong>{!a.ativo && <> <span className="e">Inativo</span></>}<small>{a.codigo}</small></td><td data-r="Unidade">{UNIDADE[a.unidade]}</td><td data-r="Cores">{a.cores.map((c: any) => c.nome).join(', ')}</td>{vePreco && <td className="n" data-r="Preço vigente">{a.preco ? preco(a.preco) : 'Sem preço'}</td>}{gere && <td className="n"><FormArtigo artigo={a} /></td>}</tr>)}</tbody></table></div>{!arts.length && <p className="vazio">Nenhum artigo cadastrado.</p>}</Cartao></>;
}
