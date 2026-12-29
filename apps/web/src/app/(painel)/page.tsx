import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { api, filtros, quemSouEu } from '@/lib/api';
import { brl, data, plural } from '@/lib/formato';
import { Cartao, Situacao, Topo } from '@/ui/base';
import { Carteira, Painel } from './painel';
export const metadata: Metadata = { title: 'Início' };

export default async function Inicio({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const eu = await quemSouEu();
  if (eu.perfil === 'marketing') redirect('/clientes');
  if (eu.perfil === 'atendimento' || eu.perfil === 'qualidade') redirect('/casos');
  if (eu.perfil === 'representante') return <Carteira nome={eu.nome} />;
  if (eu.perfil === 'gerente' || eu.perfil === 'diretora') return <Painel perfil={eu.perfil} f={(await filtros(searchParams, ['por', 'regiao', 'uf', 'representante'])).f} />;
  const { numeros: n, contas, atrasados, rascunhos } = await api('/inicio');
  return (
    <>
      <Topo titulo={`Olá, ${eu.nome.split(' ')[0]}`} sub={`Brasil: ${plural(contas, 'cliente ativo', 'clientes ativos')}`} />
      <section className="numeros" aria-label="Indicadores">
        <Link href="/pedidos"><span>Vendas no mês</span><strong>{brl(n.vendas_mes)}</strong><span>{plural(n.pedidos_mes, 'pedido', 'pedidos')}</span></Link>
        <Link href="/pedidos?atrasados=1"><span>Entregas atrasadas</span><strong>{n.atrasados}</strong><span>de {n.em_andamento} em andamento</span></Link>
        <Link href="/pedidos?situacao=em_aprovacao"><span>Aguardam aprovação</span><strong>{n.em_aprovacao}</strong><span>descontos acima do limite</span></Link>
        <Link href="/pedidos?situacao=rascunho"><span>Rascunhos</span><strong>{n.rascunhos}</strong><span>pedidos não confirmados</span></Link>
      </section>
      <div className="metade">
        <Cartao titulo="Entregas atrasadas" sub="Da mais antiga para a mais recente">{atrasados.length ? <ul className="lista">{atrasados.map((p: any) => <li key={p.id}><div><Link href={`/pedidos/${p.id}`}>Pedido {p.numero}</Link><br />{p.nome_fantasia}</div><div className="n">{plural(p.dias, 'dia', 'dias')} de atraso<br /><small className="nota">Prometido para {data(p.data_prometida)}</small></div></li>)}</ul> : <p className="vazio">Nenhuma entrega atrasada.</p>}</Cartao>
        <Cartao titulo="Pedidos por concluir" sub="Rascunhos e descontos em aprovação">{rascunhos.length ? <ul className="lista">{rascunhos.map((p: any) => <li key={p.id}><div><Link href={`/pedidos/${p.id}`}>Pedido {p.numero}</Link><br />{p.nome_fantasia}</div><div className="n"><Situacao s={p.situacao} /><br />{brl(p.total)}</div></li>)}</ul> : <p className="vazio">Nada pendente.</p>}</Cartao>
      </div>
    </>
  );
}
