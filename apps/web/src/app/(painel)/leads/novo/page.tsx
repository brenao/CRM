import type { Metadata } from 'next';
import { api, quemSouEu } from '@/lib/api';
import { Cartao, Topo } from '@/ui/base';
import { FormAjuste } from '@/ui/formulario';
import { camposLead, origem } from '../campos';
export const metadata: Metadata = { title: 'Novo lead' };
export default async function Pagina() {
  const eu = await quemSouEu(), reps = eu.perfil === 'representante' ? [] : (await api('/equipe')).representantes.filter((r: any) => r.ativo);
  return <><Topo titulo="Novo lead" voltar={['/leads', 'Leads']} /><Cartao><FormAjuste rota="/leads" metodo="POST" ir="/leads/:id" confirmar="Salvar lead" campos={[...camposLead().slice(0, -1), origem, ...(reps.length ? [{ n: 'representante_id', r: 'Representante', tipo: 'escolha' as const, livre: true, opcoes: reps.map((r: any) => [r.id, r.nome] as [string, string]), ajuda: 'Se deixar vazio, o lead fica para distribuir.' }] : []), camposLead().at(-1)!]} /></Cartao></>;
}
