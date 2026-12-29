'use client';
import { useState } from 'react';
import { useEnvio } from '@/lib/enviar';
import { hoje, paraDecimal, paraTela, UNIDADE } from '@/lib/formato';
import { Cartao } from '@/ui/base';
import { Campo, Falha } from '@/ui/form';
/** Ao menos duas casas: 64,90 e 17,1250. */
const dinheiro = (v?: string | null) => paraTela(v).replace(/^(\d+)$/, '$1,00').replace(/^(\d+,\d)$/, '$10');
export function FormTabela({ artigos, tabela: t }: { artigos: any[]; tabela?: any }) {
  const { ocupado, erro, campos: e, mandar, router } = useEnvio();
  const [p, setP] = useState<Record<string, string>>(() => Object.fromEntries(artigos.map((a) => [a.id, dinheiro(t ? t.itens.find((i: any) => i.artigo_id === a.id)?.preco : a.preco)])));
  const [pct, setPct] = useState('');
  const reajustar = () => { const f = 1 + Number(paraDecimal(pct)) / 100; if (!Number.isFinite(f) || f <= 0) return; setP(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v ? dinheiro((Number(paraDecimal(v)) * f).toFixed(2)) : v]))); setPct(''); };
  return <form className="pilha" onSubmit={async (ev) => { ev.preventDefault(); const f = new FormData(ev.currentTarget);
    const r = await mandar(t ? 'PUT' : 'POST', t ? `/tabelas/${t.id}` : '/tabelas', { nome: f.get('nome'), inicio: f.get('inicio'), fim: f.get('fim'), itens: Object.entries(p).filter(([, v]) => v.trim()).map(([artigo_id, v]) => ({ artigo_id, preco: paraDecimal(v) })) });
    if (r.ok) { router.push(`/precos/${t?.id ?? r.dados.id}`); router.refresh(); } }}>
    <Cartao><div className="grade"><Campo r="Nome" erro={e.nome}><input name="nome" defaultValue={t?.nome} required maxLength={80} /></Campo><Campo r="Vale a partir de" erro={e.inicio}><input name="inicio" type="date" defaultValue={t?.inicio ?? hoje()} min={hoje()} required /></Campo><Campo r="Até" erro={e.fim} ajuda="Em branco, vale até a próxima tabela."><input name="fim" type="date" defaultValue={t?.fim ?? ''} /></Campo></div></Cartao>
    <Cartao titulo="Preços" sub="Artigo sem preço não pode ser vendido." acao={<div className="filtros"><input aria-label="Reajuste em porcentagem" placeholder="Reajuste %" inputMode="decimal" value={pct} onChange={(x) => setPct(x.target.value)} size={10} /><button type="button" className="b" onClick={reajustar}>Aplicar a todos</button></div>}>
      <div className="rolagem"><table className="cel"><thead><tr><th>Artigo</th><th>Unidade</th><th>Preço (R$)</th></tr></thead><tbody>{artigos.map((a) => <tr key={a.id}><td><strong>{a.nome}</strong><small>{a.codigo}</small></td><td data-r="Unidade">{UNIDADE[a.unidade]}</td><td data-r="Preço (R$)"><input aria-label={`Preço de ${a.nome}`} inputMode="decimal" value={p[a.id] ?? ''} onChange={(x) => setP({ ...p, [a.id]: x.target.value })} /></td></tr>)}</tbody></table></div>
      {Object.keys(e).some((k) => k.startsWith('itens')) && <Falha erro="Confira os preços. Use até 4 casas depois da vírgula." />}</Cartao>
    <Falha erro={erro} /><div className="acoes"><button className="b p" disabled={ocupado}>Salvar rascunho</button><button type="button" className="b" onClick={() => router.back()}>Voltar</button></div></form>;
}
