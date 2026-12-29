import type { Metadata } from 'next';
import { api } from '@/lib/api';
import { Topo } from './topo';
export const metadata: Metadata = { title: { default: 'Portal do cliente', template: '%s · Portal Rosset' } };
export default async function Portal({ children }: { children: React.ReactNode }) {
  const eu = await api('/portal/eu');
  return <div className="portal"><a className="pulo" href="#conteudo">Ir para o conteúdo</a><Topo nome={eu.nome} /><main id="conteudo">{children}</main></div>;
}
