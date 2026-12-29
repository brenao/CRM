import type { Metadata } from 'next';
import { api } from '@/lib/api';
import { Cartao, Topo } from '@/ui/base';
import { Acao } from '@/ui/form';
import { Avisos } from './lista';
export const metadata: Metadata = { title: 'Avisos' };
export default async function Pagina() {
  const a = await api('/avisos');
  return <><Topo titulo="Avisos" sub={a.novos ? `${a.novos} por ler` : 'Tudo lido'}>{a.novos > 0 && <Acao rotulo="Marcar tudo como lido" rota="/avisos/lidos" />}</Topo><Cartao>{a.itens.length ? <Avisos itens={a.itens} /> : <p className="vazio">Nenhum aviso ainda.</p>}</Cartao></>;
}
