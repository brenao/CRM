import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { api, filtros, quemSouEu } from '@/lib/api';
import { Topo } from '@/ui/base';
import { NovoCaso } from './form';
export const metadata: Metadata = { title: 'Registrar reclamação' };
export default async function Pagina({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const eu = await quemSouEu(), { f } = await filtros(searchParams, ['cliente', 'pedido']);
  if (!['representante', 'gerente', 'diretora', 'atendimento'].includes(eu.perfil)) notFound();
  const [op, conta] = await Promise.all([api('/casos/opcoes'), f.cliente ? api(`/contas/${f.cliente}`) : null]);
  return <><Topo titulo="Registrar reclamação" voltar={['/casos', 'Reclamações']} sub="O protocolo e o prazo são gerados na hora." /><NovoCaso atende={eu.perfil === 'atendimento'} subs={op.subcategorias.filter((s: any) => s.ativa)} cliente={conta?.conta ?? null} pedido={f.pedido} /></>;
}
