import type { Metadata } from 'next';
import { api, filtros } from '@/lib/api';
import { quando } from '@/lib/formato';
import { Cartao, Topo } from '@/ui/base';
export const metadata: Metadata = { title: 'Auditoria' };
const TAB = { conta: 'Clientes', contato: 'Contatos', pedido: 'Pedidos', pedido_item: 'Itens de pedido', aprovacao: 'Aprovações', proposta: 'Propostas', entrega: 'Entregas', pedido_ajuste: 'Ajustes', usuario: 'Usuários', convite: 'Links de acesso', regiao: 'Regiões', representante_regiao: 'Equipe', configuracao: 'Configurações', tabela_preco: 'Tabelas de preço', artigo: 'Artigos', importacao: 'Importações' } as Record<string, string>;
const mostra = (v: unknown, nomes: Map<string, string>) => (typeof v === 'string' && nomes.get(v) ? nomes.get(v)! : typeof v === 'boolean' ? (v ? 'sim' : 'não') : v === null || v === undefined || v === '' ? 'vazio' : typeof v === 'object' ? JSON.stringify(v) : String(v)).slice(0, 120);
export default async function Auditoria({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { f, q } = await filtros(searchParams, ['tabela', 'pagina']), { itens } = await api(`/auditoria${q}`), p = Number(f.pagina) || 1;
  const [us, eq] = await Promise.all([api<any[]>('/usuarios'), api('/equipe')]), nomes = new Map<string, string>([...us, ...eq.regioes].map((x) => [x.id, x.nome]));
  const ir = (n: number) => `?${new URLSearchParams({ ...(f.tabela ? { tabela: f.tabela } : {}), pagina: String(n) })}`;
  return <><Topo titulo="Auditoria" sub="Quem mudou o quê. Este registro não pode ser alterado." /><Cartao>
    <form className="filtros"><select name="tabela" defaultValue={f.tabela} aria-label="Parte do sistema"><option value="">Tudo</option>{Object.entries(TAB).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select><button className="b">Filtrar</button></form>
    <div className="rolagem"><table className="cel"><thead><tr><th>Quando</th><th>Quem</th><th>O que fez</th><th>Detalhe</th></tr></thead><tbody>{itens.map((a: any) => <tr key={a.id}><td data-r="Quando">{quando(a.em)}</td><td data-r="Quem"><span>{a.autor ?? 'Sem sessão'}<small>{a.ip}</small></span></td><td data-r="O que fez">{a.acao}{a.tabela && ` em ${(TAB[a.tabela] ?? a.tabela).toLowerCase()}`}</td>
      <td>{a.depois && a.tabela && a.antes ? Object.keys(a.depois).filter((k) => !['versao', 'auth_id'].includes(k)).map((k) => <small key={k}>{k.replaceAll('_', ' ')}: {mostra(a.antes[k], nomes)} para {mostra(a.depois[k], nomes)}</small>) : a.registro && <small>{a.depois?.nome ?? a.depois?.nome_fantasia ?? (a.depois?.numero ? `Número ${a.depois.numero}` : `Registro ${a.registro}`)}</small>}</td></tr>)}</tbody></table></div>
    {!itens.length && <p className="vazio">Nenhum registro.</p>}
    <nav className="paginas" aria-label="Páginas"><span>Página {p}</span><span className="acoes">{p > 1 && <a className="b" href={ir(p - 1)}>Mais recentes</a>}{itens.length === 50 && <a className="b" href={ir(p + 1)}>Mais antigos</a>}</span></nav>
  </Cartao></>;
}
