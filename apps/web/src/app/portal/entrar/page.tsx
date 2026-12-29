import type { Metadata } from 'next';
import { Entrar } from './entrar';
export const metadata: Metadata = { title: { absolute: 'Portal do cliente Rosset' } };
export default function Pagina() { return <main className="fora"><Entrar /></main>; }
