import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { api } from '@/lib/api';
import { Topo } from '@/ui/base';
import { FormVenda } from '../../../venda';
import { dadosVenda } from '../../../venda-dados';
export const metadata: Metadata = { title: 'Editar pedido' };
export default async function Editar({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, { validade: _, ...d } = await dadosVenda(), atual = await api(`/pedidos/${id}`);
  if (atual.situacao !== 'rascunho') redirect(`/pedidos/${id}`);
  return <><Topo titulo={`Editar pedido ${atual.numero}`} voltar={[`/pedidos/${id}`, `Pedido ${atual.numero}`]} /><FormVenda tipo="pedidos" {...d} atual={atual} dias={30} /></>;
}
