import type { Metadata } from 'next';
import { Topo } from '@/ui/base';
import { TrocarSenha } from './form';
export const metadata: Metadata = { title: 'Senha' };
export default function Pagina() { return <><Topo titulo="Trocar senha" /><TrocarSenha /></>; }
