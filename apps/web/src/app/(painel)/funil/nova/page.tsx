import type { Metadata } from 'next';
import { api, filtros } from '@/lib/api';
import { Topo } from '@/ui/base';
import { Nova } from './form';
export const metadata: Metadata = { title: 'Nova oportunidade' };
export default async function Pagina({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { f } = await filtros(searchParams, ['cliente']), c = f.cliente ? (await api(`/contas/${f.cliente}`)).conta : null;
  return <><Topo titulo="Nova oportunidade" voltar={['/funil', 'Funil de vendas']} /><Nova cliente={c} /></>;
}
