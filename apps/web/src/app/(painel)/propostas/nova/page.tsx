import type { Metadata } from 'next';
import { filtros } from '@/lib/api';
import { Topo } from '@/ui/base';
import { FormVenda } from '../../venda';
import { dadosVenda } from '../../venda-dados';
export const metadata: Metadata = { title: 'Nova proposta' };
export default async function Novo({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { f } = await filtros(searchParams, ['cliente']), { validade, ...d } = await dadosVenda(f.cliente);
  return <><Topo titulo="Nova proposta" voltar={['/propostas', 'Propostas']} /><FormVenda tipo="propostas" {...d} dias={validade} /></>;
}
