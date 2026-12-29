import type { Metadata } from 'next';
import Link from 'next/link';
import { api } from '@/lib/api';
import { plural, quando } from '@/lib/formato';
import { Cartao, Topo } from '@/ui/base';
import { Enviar } from './acoes';
export const metadata: Metadata = { title: 'Importar planilhas' };
export default async function Importar() {
  const l = await api<any[]>('/importacoes');
  return <><Topo titulo="Importar planilhas" sub="Primeiro você confere os erros. Nada entra no CRM antes de tudo estar certo." /><div className="metade"><Enviar />
    <Cartao titulo="Modelos" sub="Títulos de coluna parecidos também são reconhecidos."><ul className="lista"><li><div><strong>Clientes</strong><br /><span className="nota">Importe primeiro. Uma linha por cliente.</span></div><a className="b" href="/api/importacoes/modelo/contas" download>Baixar modelo</a></li><li><div><strong>Pedidos</strong><br /><span className="nota">Uma linha por item. Linhas com o mesmo número formam um pedido.</span></div><a className="b" href="/api/importacoes/modelo/pedidos" download>Baixar modelo</a></li></ul></Cartao></div>
    <Cartao titulo="Importações recentes">{l.length ? <ul className="lista">{l.map((i) => <li key={i.id}><div>{i.situacao === 'conferencia' ? <Link href={`/importar/${i.id}`}>{i.arquivo}</Link> : <strong>{i.arquivo}</strong>}<br /><span className="nota">{i.tipo === 'contas' ? 'Clientes' : 'Pedidos'} · {i.autor}, {quando(i.criado_em)}</span></div>{i.situacao === 'gravada' ? <span className="e verde">{i.tipo === 'contas' ? plural(i.gravados, 'cliente importado', 'clientes importados') : plural(i.gravados, 'pedido importado', 'pedidos importados')}</span> : i.situacao === 'conferencia' ? <span className="e laranja">Em conferência</span> : <span className="e">Descartada</span>}</li>)}</ul> : <p className="vazio">Nenhuma importação ainda.</p>}</Cartao></>;
}
