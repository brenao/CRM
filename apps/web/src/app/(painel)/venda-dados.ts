import 'server-only';
import { notFound } from 'next/navigation';
import { api, quemSouEu } from '@/lib/api';
/** Dados comuns às telas de novo e editar, para proposta e pedido. */
export async function dadosVenda(clienteId?: string) {
  const eu = await quemSouEu();
  if (!['representante', 'gerente', 'diretora'].includes(eu.perfil)) notFound();
  const [artigos, condicoes, cfg, conta] = await Promise.all([api<any[]>('/artigos'), api<any[]>('/condicoes'), api('/configuracao'), clienteId ? api(`/contas/${clienteId}`) : null]);
  return { artigos: artigos.filter((a) => a.ativo), condicoes, perfil: eu.perfil, limites: { representante: cfg.limite_representante, gerente: cfg.limite_gerente }, cliente: conta?.conta.ativa ? conta.conta : null, validade: cfg.dias_validade_proposta as number };
}
