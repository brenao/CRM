import type { Metadata } from 'next';
import Link from 'next/link';
import { api, quemSouEu } from '@/lib/api';
import { brl, plural } from '@/lib/formato';
import { Cartao, Topo } from '@/ui/base';
import { FormRegiao, Transferir } from './acoes';
export const metadata: Metadata = { title: 'Equipe e regiões' };

export default async function Equipe() {
  const eu = await quemSouEu(), { regioes, representantes } = await api('/equipe'), gere = eu.perfil !== 'gerente';
  const gerentes = gere ? await api('/gerentes') : [];
  return (
    <>
      <Topo titulo="Equipe e regiões" sub={`${plural(regioes.length, 'região', 'regiões')} e ${plural(representantes.filter((r: any) => r.ativo).length, 'representante ativo', 'representantes ativos')}`}>{gere && <FormRegiao gerentes={gerentes} />}{eu.perfil === 'administrador' && <Link className="b" href="/usuarios">Usuários</Link>}</Topo>
      <Cartao titulo="Regiões"><div className="rolagem"><table className="cel"><thead><tr><th>Região</th><th>Estados</th><th className="n">Representantes</th><th className="n">Clientes</th><th className="n">Meta mensal</th>{gere && <th><span className="so-leitor">Ação</span></th>}</tr></thead><tbody>
        {regioes.map((r: any) => <tr key={r.id}><td><strong>{r.nome}</strong>{!r.ativa && <> <span className="e">Inativa</span></>}<small>{r.gerente ?? 'Sem gerente'}</small></td><td data-r="Estados">{r.ufs.join(', ')}</td><td className="n" data-r="Representantes">{r.representantes}</td><td className="n" data-r="Clientes">{r.contas}</td><td className="n" data-r="Meta mensal">{r.meta_mensal ? brl(r.meta_mensal) : 'Não definida'}</td>{gere && <td className="n"><FormRegiao regiao={r} gerentes={gerentes} /></td>}</tr>)}
      </tbody></table>{!regioes.length && <p className="vazio">Nenhuma região cadastrada.</p>}</div></Cartao>
      <Transferir reps={representantes} />
      <Cartao titulo="Representantes"><div className="rolagem"><table className="cel"><thead><tr><th>Representante</th><th>Região</th><th>Estados</th><th className="n">Clientes</th><th className="n">Vendas no mês</th><th className="n">Meta mensal</th></tr></thead><tbody>
        {representantes.map((r: any) => <tr key={r.id}><td><Link href={`/clientes?representante=${r.id}`}>{r.nome}</Link>{!r.ativo && <> <span className="e">Inativo</span></>}</td><td data-r="Região">{r.regiao ?? 'Sem região'}</td><td data-r="Estados">{r.ufs.join(', ')}</td><td className="n" data-r="Clientes">{r.contas}</td><td className="n" data-r="Vendas no mês">{brl(r.vendas_mes)}</td><td className="n" data-r="Meta mensal">{r.meta_mensal ? brl(r.meta_mensal) : 'Não definida'}</td></tr>)}
      </tbody></table>{!representantes.length && <p className="vazio">Nenhum representante cadastrado.</p>}</div></Cartao>
    </>
  );
}
