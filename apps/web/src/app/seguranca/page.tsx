import type { Metadata } from 'next';
import Link from 'next/link';
import { quemSouEu } from '@/lib/api';
import { Seguranca } from './seguranca';
export const metadata: Metadata = { title: 'Segurança do acesso' };
export default async function Pagina() {
  const eu = await quemSouEu();
  return <main className="fora"><div className="pilha"><Seguranca eu={eu} />{!eu.precisaSegundoFator && <Link className="volta" href="/">Voltar ao CRM</Link>}</div></main>;
}
