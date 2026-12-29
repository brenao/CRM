import Link from 'next/link';
import { CANAL, CASO, CATEGORIA, COMPRAS, data, GRAVIDADE, quando, SAUDE } from '@/lib/formato';

const COR: Record<string, string> = { novo: 'laranja', triagem: 'azul', analise: 'azul', solucao_proposta: 'azul', encerrado: 'verde' };
export const EtapaCaso = ({ s }: { s: string }) => <span className={`e ${COR[s] ?? ''}`}>{CASO[s]}</span>;
export const Gravidade = ({ g }: { g: string | null }) => (g === 'critica' ? <span className="e verm">Crítica</span> : <>{g ? GRAVIDADE[g] : 'A definir'}</>);
export const Prazo = ({ c }: { c: { prazo: string | null; vencido: boolean; sem_resposta?: boolean; situacao: string } }) => c.vencido ? <span className="e verm">Vencido{c.prazo && ` em ${data(c.prazo)}`}</span> : c.prazo && !['encerrado', 'unido', 'cancelado'].includes(c.situacao) ? <>{quando(c.prazo).replace(/\/\d{4},/, ',')}<small>{c.sem_resposta ? 'para responder' : 'para resolver'}</small></> : <>{c.situacao === 'aguardando_cliente' ? 'Pausado' : 'Sem prazo'}</>;
export const Saude = ({ s }: { s: string }) => <span className={`e ${{ boa: 'verde', atencao: 'laranja', risco: 'verm' }[s] ?? ''}`}>{SAUDE[s]}</span>;
export const Compras = ({ s }: { s: string | null }) => (s ? <span className={`e ${{ queda: 'laranja', parada: 'verm', crescendo: 'verde' }[s] ?? ''}`}>{COMPRAS[s]}</span> : <>Sem histórico</>);

export function ListaCasos({ itens, vazio, semCliente }: { itens: any[]; vazio: string; semCliente?: boolean }) {
  if (!itens.length) return <p className="vazio">{vazio}</p>;
  return <div className="rolagem"><table className="cel"><thead><tr><th>Reclamação</th>{!semCliente && <th>Cliente</th>}<th>Prazo</th><th>Gravidade</th><th>Etapa</th><th>Responsável</th></tr></thead><tbody>{itens.map((c) => <tr key={c.id}>
    <td><Link href={`/casos/${c.id}`}>{c.titulo}</Link><small>{c.protocolo} · {CANAL[c.canal]}{c.categoria_id && ` · ${CATEGORIA[c.categoria_id]}`}</small></td>
    {!semCliente && <td data-r="Cliente"><span>{c.conta_id ? <Link href={`/clientes/${c.conta_id}`}>{c.cliente}</Link> : c.cliente}<small>{c.representante}</small></span></td>}
    <td data-r="Prazo"><span><Prazo c={c} /></span></td><td data-r="Gravidade"><span><Gravidade g={c.gravidade} /></span></td><td data-r="Etapa"><span><EtapaCaso s={c.situacao} />{c.aprovacao === 'pendente' && <small>Aguarda aprovação</small>}</span></td><td data-r="Responsável">{c.responsavel ?? 'Sem responsável'}</td></tr>)}</tbody></table></div>;
}
