'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';

export type Resposta<T = any> = { ok: boolean; status: number; dados: T; erro: string; campos: Record<string, string> };
export async function enviar<T = any>(metodo: string, rota: string, corpo?: unknown): Promise<Resposta<T>> {
  try {
    const form = corpo instanceof FormData;
    const r = await fetch(`/api${rota}`, { method: metodo, headers: corpo === undefined || form ? {} : { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : form ? corpo : JSON.stringify(corpo) });
    const d = await r.json().catch(() => null);
    if (r.status === 401 && !rota.includes('/auth/')) location.assign(rota.startsWith('/portal/') ? '/portal/entrar' : '/entrar');
    return { ok: r.ok, status: r.status, dados: d as T, erro: r.ok ? '' : (d?.mensagem ?? d?.message ?? 'Não foi possível concluir. Tente de novo.'), campos: d?.campos ?? {} };
  } catch {
    return { ok: false, status: 0, dados: null as T, erro: 'Sem conexão. Confira a internet e tente de novo.', campos: {} };
  }
}

/** Estado comum dos formulários: envio em andamento, erro geral e erro por campo. */
export function useEnvio() {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const [campos, setCampos] = useState<Record<string, string>>({});
  const mandar = useCallback(async <T = any>(metodo: string, rota: string, corpo?: unknown) => {
    setOcupado(true); setErro(''); setCampos({});
    const r = await enviar<T>(metodo, rota, corpo);
    setOcupado(false);
    if (!r.ok) { setErro(r.erro); setCampos(r.campos); }
    return r;
  }, []);
  return { ocupado, erro, campos, mandar, router, setErro, setCampos };
}
