'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { enviar } from '@/lib/enviar';
export function Topo({ nome }: { nome: string }) {
  const r = usePathname(), l = (h: string, n: string, a: boolean) => <Link href={h} aria-current={a ? 'page' : undefined}>{n}</Link>;
  return <header className="portal-topo"><div><strong>Rosset <span>Portal do cliente</span></strong><nav aria-label="Menu principal" className="acoes">{l('/portal', 'Reclamações', r === '/portal' || r.startsWith('/portal/reclamacoes'))}{l('/portal/pedidos', 'Pedidos', r === '/portal/pedidos')}{l('/portal/senha', nome, r === '/portal/senha')}<button onClick={async () => { await enviar('POST', '/portal/auth/sign-out', {}); location.assign('/portal/entrar'); }}>Sair</button></nav></div></header>;
}
