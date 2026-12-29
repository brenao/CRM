import type { Metadata } from 'next';
import { api, filtros } from '@/lib/api';
import { Topo } from '@/ui/base';
import { Nova } from './form';
export const metadata: Metadata = { title: 'Abrir reclamação' };
export default async function Pagina({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { f } = await filtros(searchParams, ['pedido']), [eu, pedidos] = await Promise.all([api('/portal/eu'), api('/portal/pedidos')]);
  return <><Topo titulo="Abrir reclamação" voltar={['/portal', 'Reclamações']} sub="Você recebe um protocolo na hora e acompanha tudo por aqui." /><Nova contas={eu.contas} pedidos={pedidos} pedido={f.pedido} /></>;
}
