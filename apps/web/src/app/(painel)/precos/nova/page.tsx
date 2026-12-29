import type { Metadata } from 'next';
import { api } from '@/lib/api';
import { Topo } from '@/ui/base';
import { FormTabela } from '../form';
export const metadata: Metadata = { title: 'Nova tabela de preço' };
export default async function Nova() { await api('/tabelas'); return <><Topo titulo="Nova tabela de preço" sub="Começa com os preços de hoje." voltar={['/artigos', 'Artigos e preços']} /><FormTabela artigos={(await api<any[]>('/artigos')).filter((a) => a.ativo)} /></>; }
