import { api, type Perfil, quemSouEu } from '@/lib/api';
import { PERFIL } from '@/lib/formato';
import { redirect } from 'next/navigation';
import { type Grupo, Menu } from './menu';

export default async function Painel({ children }: { children: React.ReactNode }) {
  const eu = await quemSouEu();
  if (eu.precisaSegundoFator) redirect('/seguranca');
  const p = eu.perfil, um = (...l: Perfil[]) => l.includes(p);
  const [apr, sol, avisos] = await Promise.all([um('gerente', 'diretora') ? api<{ pendentes: { pode: boolean }[] }>('/aprovacoes') : null, um('gerente', 'diretora') ? api<{ itens: { alcada: boolean }[] }>('/casos?aprovacao=pendente') : null, api<{ novos: number }>('/avisos')]);
  const pendentes = (apr?.pendentes.filter((x) => x.pode).length ?? 0) + (sol?.itens.filter((x) => x.alcada).length ?? 0);
  const venda = um('representante', 'gerente', 'diretora');
  const grupos: Grupo[] = [
    { titulo: 'Comercial', itens: [
      ...(!um('marketing', 'atendimento', 'qualidade') ? [{ href: '/', rotulo: um('diretora') ? 'Visão Brasil' : um('gerente') ? 'Minha região' : 'Início', icone: 'inicio' as const }] : []),
      ...(venda ? [{ href: '/leads', rotulo: 'Leads', icone: 'leads' as const }] : []),
      { href: '/clientes', rotulo: p === 'representante' ? 'Minha carteira' : 'Clientes', icone: 'clientes' },
      ...(venda ? [{ href: '/funil', rotulo: 'Funil de vendas', icone: 'funil' as const }] : []),
      ...(venda ? [{ href: '/propostas', rotulo: 'Propostas', icone: 'propostas' as const }] : []),
      ...(!um('marketing') ? [{ href: '/pedidos', rotulo: 'Pedidos', icone: 'pedidos' as const }] : []),
      ...(um('gerente', 'diretora') ? [{ href: '/aprovacoes', rotulo: 'Aprovações', icone: 'aprovacoes' as const, conta: pendentes }] : []),
      { href: '/artigos', rotulo: um('diretora', 'administrador') ? 'Artigos e preços' : 'Artigos', icone: 'artigos' },
    ] },
    { titulo: 'Relacionamento', itens: um('marketing', 'administrador') ? [] : [{ href: '/casos', rotulo: 'Reclamações', icone: 'casos' }, { href: '/lotes', rotulo: 'Lotes', icone: 'lotes' }] },
    { titulo: 'Gestão', itens: [
      ...(um('gerente', 'diretora') ? [{ href: '/perdas', rotulo: 'Análise de perdas', icone: 'perdas' as const }] : um('qualidade') ? [{ href: '/perdas/origens', rotulo: 'Origem das perdas', icone: 'perdas' as const }] : []),
      ...(um('gerente', 'diretora', 'administrador') ? [{ href: '/equipe', rotulo: 'Equipe e regiões', icone: 'equipe' as const }] : []),
    ] },
    { titulo: 'Administração', itens: [
      ...(um('administrador') ? [{ href: '/usuarios', rotulo: 'Usuários', icone: 'usuarios' as const }] : []),
      ...(um('administrador', 'diretora') ? [{ href: '/importar', rotulo: 'Importar planilhas', icone: 'importar' as const }, { href: '/configuracoes', rotulo: 'Configurações', icone: 'configuracoes' as const }, { href: '/integracoes', rotulo: 'Integrações', icone: 'integracoes' as const }] : []),
      ...(um('administrador') ? [{ href: '/auditoria', rotulo: 'Auditoria', icone: 'auditoria' as const }] : []),
    ] },
  ];
  return <div className="app"><a className="pulo" href="#conteudo">Ir para o conteúdo</a><Menu grupos={grupos.filter((g) => g.itens.length)} nome={eu.nome} perfil={PERFIL[p]!} avisos={avisos.novos} /><div className="miolo"><main id="conteudo">{children}</main></div></div>;
}
