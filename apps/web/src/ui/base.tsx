import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { PEDIDO, PROPOSTA } from '@/lib/formato';

export function Topo({ titulo, sub, voltar, children }: { titulo: string; sub?: React.ReactNode; voltar?: [string, string]; children?: React.ReactNode }) {
  return (
    <div className="topo">
      <div>{voltar && <Link className="volta" href={voltar[0]}><ChevronLeft size={14} aria-hidden /> {voltar[1]}</Link>}<h1>{titulo}</h1>{sub && <p>{sub}</p>}</div>
      {children && <div className="acoes">{children}</div>}
    </div>
  );
}
export function Cartao({ titulo, sub, acao, children }: { titulo?: string; sub?: React.ReactNode; acao?: React.ReactNode; children: React.ReactNode }) {
  return <section className="cartao">{titulo && <header><div><h2>{titulo}</h2>{sub && <p>{sub}</p>}</div>{acao}</header>}{children}</section>;
}
const COR: Record<string, string> = { em_aprovacao: 'laranja', confirmado: 'azul', em_preparacao: 'azul', entregue_parcial: 'azul', entregue: 'verde', cancelado: 'verm', enviada: 'azul', aceita: 'verde', recusada: 'verm', vencida: 'laranja' };
export const Situacao = ({ s, atrasado }: { s: string; atrasado?: boolean }) => <><span className={`e ${COR[s] ?? ''}`}>{PEDIDO[s] ?? PROPOSTA[s] ?? s}</span>{atrasado && <> <span className="e laranja">Atrasado</span></>}</>;

export function Paginas({ total, porPagina, pagina, filtros }: { total: number; porPagina: number; pagina: number; filtros: Record<string, string> }) {
  const n = Math.max(1, Math.ceil(total / porPagina));
  if (n === 1) return null;
  const ir = (p: number) => `?${new URLSearchParams({ ...Object.fromEntries(Object.entries(filtros).filter(([, v]) => v)), pagina: String(p) })}`;
  return <nav className="paginas" aria-label="Páginas"><span>Página {pagina} de {n}</span><span className="acoes">{pagina > 1 && <Link className="b" href={ir(pagina - 1)}>Anterior</Link>}{pagina < n && <Link className="b" href={ir(pagina + 1)}>Próxima</Link>}</span></nav>;
}
/** Filtros por endereço: funcionam sem script e podem ser salvos ou compartilhados. */
export function Filtros({ q, dica, children }: { q: string; dica: string; children?: React.ReactNode }) {
  return <form className="filtros" role="search"><input type="search" name="q" defaultValue={q} aria-label={dica} placeholder={dica} maxLength={100} />{children}<button className="b">Filtrar</button></form>;
}
export const Dado = ({ r, children }: { r: string; children: React.ReactNode }) => <div><dt>{r}</dt><dd>{children || 'Não informado'}</dd></div>;
