import type { Metadata } from 'next';
import { filtros } from '@/lib/api';
import { Topo } from '@/ui/base';
import { FormVenda } from '../../venda';
import { dadosVenda } from '../../venda-dados';
export const metadata: Metadata = { title: 'Novo pedido' };
export default async function Novo({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { f } = await filtros(searchParams, ['cliente']), { validade: _, ...d } = await dadosVenda(f.cliente);
  return <><Topo titulo="Novo pedido" voltar={['/pedidos', 'Pedidos']} /><FormVenda tipo="pedidos" {...d} dias={30} /></>;
}
