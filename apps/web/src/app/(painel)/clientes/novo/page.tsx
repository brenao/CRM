import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { api, quemSouEu } from '@/lib/api';
import { Topo } from '@/ui/base';
import { FormConta } from '../form';
export const metadata: Metadata = { title: 'Novo cliente' };
export default async function Novo() {
  const eu = await quemSouEu();
  if (!['representante', 'gerente', 'diretora'].includes(eu.perfil)) notFound();
  const reps = eu.perfil === 'representante' ? undefined : (await api('/equipe')).representantes.filter((r: any) => r.ativo);
  return <><Topo titulo="Novo cliente" voltar={['/clientes', 'Clientes']} sub={eu.perfil === 'representante' ? 'O cliente entra na sua carteira.' : undefined} /><FormConta reps={reps} gestao={eu.perfil !== 'representante'} /></>;
}
