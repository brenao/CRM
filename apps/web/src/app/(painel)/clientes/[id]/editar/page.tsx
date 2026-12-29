import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { api, quemSouEu } from '@/lib/api';
import { Topo } from '@/ui/base';
import { FormConta } from '../../form';
export const metadata: Metadata = { title: 'Editar cliente' };
export default async function Editar({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, eu = await quemSouEu(), { conta } = await api(`/contas/${id}`);
  if (!['representante', 'gerente', 'diretora'].includes(eu.perfil)) notFound();
  return <><Topo titulo="Editar cliente" voltar={[`/clientes/${id}`, conta.nome_fantasia]} /><FormConta conta={conta} gestao={eu.perfil !== 'representante'} /></>;
}
