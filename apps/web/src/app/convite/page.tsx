import type { Metadata } from 'next';
import { Convite } from './convite';
export const metadata: Metadata = { title: 'Criar senha' };
export default function Pagina() { return <main className="fora"><Convite /></main>; }
