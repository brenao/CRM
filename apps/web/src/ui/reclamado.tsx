'use client';
import { useEffect, useState } from 'react';
import { enviar } from '@/lib/enviar';
import { data } from '@/lib/formato';
import { Campo } from './form';

export type Reclamado = { pedido_id: string; pedido_item_id: string; lote_id: string };
type Pedido = { id: string; numero: string; codigo_externo?: string; data: string; itens: { id: string; artigo: string; cor: string; quantidade: string; unidade: string; lotes: { id: string; codigo: string }[] }[] | null };
/** Pedido, item e lote. Só mostra o lote quando o item foi entregue em mais de um. */
export function EscolheReclamado({ conta, pedidos, valor, mudar, erros, obrigatorio }: { conta?: string; pedidos?: Pedido[]; valor: Reclamado; mudar: (v: Reclamado) => void; erros: Record<string, string>; obrigatorio?: boolean }) {
  const [lista, setLista] = useState<Pedido[]>(pedidos ?? []);
  useEffect(() => { if (!conta) return setLista(pedidos ?? []); let vale = true; void enviar<Pedido[]>('GET', `/casos/pedidos/${conta}`).then((r) => { if (vale && r.ok) setLista(r.dados); }); return () => { vale = false; }; }, [conta, pedidos]);
  const p = lista.find((x) => x.id === valor.pedido_id), i = p?.itens?.find((x) => x.id === valor.pedido_item_id);
  return <>
    <Campo r={obrigatorio ? 'Pedido' : 'Pedido (se houver)'} erro={erros.pedido_id}><select value={valor.pedido_id} onChange={(e) => mudar({ pedido_id: e.target.value, pedido_item_id: '', lote_id: '' })}><option value="">{lista.length ? 'Sem pedido' : 'Nenhum pedido para escolher'}</option>{lista.map((x) => <option key={x.id} value={x.id}>{x.numero}{x.codigo_externo && x.codigo_externo !== String(x.numero) ? ` (${x.codigo_externo})` : ''}, {data(x.data)}</option>)}</select></Campo>
    {p && <Campo r="Item" erro={erros.pedido_item_id}><select value={valor.pedido_item_id} onChange={(e) => mudar({ ...valor, pedido_item_id: e.target.value, lote_id: '' })}><option value="">Escolha o item</option>{p.itens?.map((x) => <option key={x.id} value={x.id}>{x.artigo}, {x.cor}</option>)}</select></Campo>}
    {i && i.lotes.length > 1 && <Campo r="Lote" erro={erros.lote_id} ajuda="Está na etiqueta do rolo."><select value={valor.lote_id} onChange={(e) => mudar({ ...valor, lote_id: e.target.value })}><option value="">Não sei</option>{i.lotes.map((l) => <option key={l.id} value={l.id}>{l.codigo}</option>)}</select></Campo>}
    {i?.lotes.length === 1 && <p className="nota">Lote {i.lotes[0]!.codigo}, encontrado pela entrega.</p>}
  </>;
}
