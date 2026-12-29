import 'server-only';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';

export type Perfil = 'representante' | 'gerente' | 'diretora' | 'atendimento' | 'qualidade' | 'marketing' | 'administrador';
export type Eu = { id: string; nome: string; email: string; perfil: Perfil; segundoFator: boolean; precisaSegundoFator: boolean };

/** Leitura no servidor, com a sessão de quem abriu a página. Permissão é decidida pela API, nunca aqui. */
export async function api<T = any>(rota: string): Promise<T> {
  const r = await fetch(`${process.env.API_URL ?? 'http://127.0.0.1:4000'}/api${rota}`, { headers: { cookie: (await cookies()).toString() }, cache: 'no-store' });
  if (r.ok) return r.json();
  if (r.status === 401) redirect(rota.startsWith('/portal/') ? '/portal/entrar' : '/entrar');
  const d = await r.json().catch(() => ({}));
  if (d.codigo === 'SEGUNDO_FATOR') redirect('/seguranca');
  if (r.status === 404 || r.status === 400 || r.status === 403) notFound();
  throw new Error(`API respondeu ${r.status} (${d.requisicao ?? 'sem identificação'})`);
}
export const quemSouEu = cache(() => api<Eu>('/eu'));

type Busca = Promise<Record<string, string | string[] | undefined>>;
/** Só repassa os filtros esperados. */
export async function filtros<K extends string>(p: Busca, nomes: readonly K[]) {
  const s = await p, f = {} as Record<K, string>;
  for (const n of nomes) { const v = s[n]; f[n] = typeof v === 'string' ? v : ''; }
  const q = new URLSearchParams(Object.entries<string>(f).filter(([, v]) => v)).toString();
  return { f, q: q ? `?${q}` : '' };
}
