import type { Metadata } from 'next';
import Link from 'next/link';
import { api, quemSouEu } from '@/lib/api';
import { reais } from '@/lib/formato';
import { Cartao, Topo } from '@/ui/base';
export const metadata: Metadata = { title: 'Origem das perdas' };
export default async function Origens() {
  const eu = await quemSouEu(), l = await api<any[]>('/perdas/origens');
  const tabela = (tipo: string) => { const x = l.filter((o) => o.tipo === tipo); return x.length ? <div className="rolagem"><table className="cel"><thead><tr><th>{tipo === 'lote' ? 'Lote' : 'Assunto'}</th><th className="n">Reclamações</th><th className="n">Clientes</th><th className="n">Comprando menos</th><th className="n">Compras perdidas</th></tr></thead><tbody>{x.map((o) => <tr key={o.id}><td>{tipo === 'lote' ? <Link href={`/lotes/${o.id}`}>{o.nome}</Link> : <strong>{o.nome}</strong>}{o.detalhe && <small>{o.detalhe}</small>}</td><td className="n" data-r="Reclamações">{o.casos}</td><td className="n" data-r="Clientes">{o.contas}</td><td className="n" data-r="Comprando menos">{o.contas_queda}</td><td className="n" data-r="Compras perdidas">{reais(o.perdida)}</td></tr>)}</tbody></table></div> : <p className="vazio">Nenhuma reclamação recente.</p>; };
  return <><Topo titulo="Origem das perdas" sub="Clientes com reclamação recente que passaram a comprar menos" voltar={eu.perfil === 'qualidade' ? undefined : ['/perdas', 'Análise de perdas']} /><p className="aviso">Um cliente com reclamações em dois assuntos aparece nos dois, então as linhas não se somam. A relação não prova a causa.</p><Cartao titulo="Por assunto">{tabela('categoria')}</Cartao><Cartao titulo="Por lote">{tabela('lote')}</Cartao></>;
}
