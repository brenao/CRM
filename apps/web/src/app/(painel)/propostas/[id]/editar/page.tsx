import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { api } from '@/lib/api';
import { Topo } from '@/ui/base';
import { FormVenda } from '../../../venda';
import { dadosVenda } from '../../../venda-dados';
export const metadata: Metadata = { title: 'Editar proposta' };
export default async function Editar({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, { validade, ...d } = await dadosVenda(), atual = await api(`/propostas/${id}`);
  if (atual.situacao !== 'rascunho') redirect(`/propostas/${id}`);
  return <><Topo titulo={`Editar proposta ${atual.numero}`} voltar={[`/propostas/${id}`, `Proposta ${atual.numero}`]} /><FormVenda tipo="propostas" {...d} atual={atual} dias={validade} /></>;
}
