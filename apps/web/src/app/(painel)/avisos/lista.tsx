'use client';
import Link from 'next/link';
import { enviar } from '@/lib/enviar';
import { quando } from '@/lib/formato';
export function Avisos({ itens }: { itens: { id: string; titulo: string; link: string; lida_em: string | null; criado_em: string }[] }) {
  return <ul className="lista">{itens.map((a) => <li key={a.id}><div>{!a.lida_em && <span className="novo-ponto"><span className="so-leitor">Novo</span></span>}<Link href={a.link} onClick={() => { if (!a.lida_em) void enviar('POST', '/avisos/lidos', { id: Number(a.id) }); }}>{a.titulo}</Link></div><small className="nota">{quando(a.criado_em)}</small></li>)}</ul>;
}
