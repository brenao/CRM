'use client';
import { useMemo, useState } from 'react';
import { useEnvio } from '@/lib/enviar';
import { enviarArquivos } from '@/lib/foto';
import { CATEGORIA, paraDecimal } from '@/lib/formato';
import { ACEITA } from '@/ui/anexos';
import { Cartao } from '@/ui/base';
import { Campo, Falha } from '@/ui/form';
import { EscolheReclamado, type Reclamado } from '@/ui/reclamado';
export function Nova({ contas, pedidos, pedido }: { contas: { id: string; nome: string; cidade: string }[]; pedidos: any[]; pedido: string }) {
  const { ocupado, erro, campos: e, mandar, router } = useEnvio(), [conta, setConta] = useState(pedidos.find((p) => p.id === pedido)?.conta_id ?? contas[0]?.id ?? ''), [rec, setRec] = useState<Reclamado>({ pedido_id: pedido, pedido_item_id: '', lote_id: '' });
  const [chave] = useState(() => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : undefined)), lista = useMemo(() => pedidos.filter((p) => p.conta_id === conta && p.situacao !== 'cancelado'), [pedidos, conta]);
  return <Cartao><form className="pilha" onSubmit={async (ev) => {
    ev.preventDefault(); const f = new FormData(ev.currentTarget);
    const r = await mandar('POST', '/portal/casos', { conta_id: conta, ...rec, categoria_id: f.get('categoria_id'), quantidade_afetada: paraDecimal(String(f.get('quantidade_afetada') ?? '')), titulo: f.get('titulo'), descricao: f.get('descricao'), chave });
    if (!r.ok) return;
    const falhas = await enviarArquivos(`/portal/casos/${r.dados.id}/anexos`, f.getAll('fotos').filter((x): x is File => x instanceof File && x.size > 0));
    router.push(`/portal/reclamacoes/${r.dados.id}?nova=1${falhas.length ? `&falha=${encodeURIComponent(falhas.join(' ').slice(0, 200))}` : ''}`); router.refresh();
  }}><div className="grade">
    {contas.length > 1 && <Campo r="Empresa"><select value={conta} onChange={(x) => { setConta(x.target.value); setRec({ pedido_id: '', pedido_item_id: '', lote_id: '' }); }}>{contas.map((c) => <option key={c.id} value={c.id}>{c.nome}, {c.cidade}</option>)}</select></Campo>}
    <Campo r="Assunto" erro={e.categoria_id}><select name="categoria_id" defaultValue="" required><option value="" disabled>Escolha</option>{Object.entries(CATEGORIA).map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select></Campo>
    <EscolheReclamado pedidos={lista} valor={rec} mudar={setRec} erros={e} /><Campo r="Quantidade com problema (opcional)" erro={e.quantidade_afetada}><input name="quantidade_afetada" inputMode="decimal" /></Campo>
    <Campo r="Resumo" erro={e.titulo} larga><input name="titulo" required minLength={3} maxLength={140} /></Campo><Campo r="Conte o que aconteceu" erro={e.descricao} larga><textarea name="descricao" required minLength={10} maxLength={5000} rows={6} /></Campo>
    <Campo r="Fotos, PDF ou áudio (opcional)" ajuda="Fotos do defeito e da etiqueta do rolo ajudam a resolver mais rápido." larga><input name="fotos" type="file" multiple accept={ACEITA} /></Campo></div>
    <Falha erro={erro} /><div className="acoes"><button className="b p" disabled={ocupado}>{ocupado ? 'Enviando...' : 'Enviar reclamação'}</button></div></form></Cartao>;
}
