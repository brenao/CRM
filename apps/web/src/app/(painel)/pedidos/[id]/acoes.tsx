'use client';
import { useState } from 'react';
import { useEnvio } from '@/lib/enviar';
import { AJUSTE, hoje, num, paraDecimal, paraTela } from '@/lib/formato';
import { Campo, Dialogo, Falha } from '@/ui/form';

type L = { codigo: string; q: string };
export function Entregar({ id, itens, minimo }: { id: string; itens: any[]; minimo: string }) {
  const pend = itens.map((i) => ({ ...i, falta: Math.max(0, Math.round((Number(i.quantidade) - Number(i.entregue)) * 1000) / 1000) })).filter((i) => i.falta > 0);
  const inicio = () => Object.fromEntries(pend.map((i) => [i.id, [{ codigo: '', q: paraTela(String(i.falta)) }]])) as Record<string, L[]>;
  const [aberto, setAberto] = useState(false), [v, setV] = useState(inicio), [chave, setChave] = useState('');
  const { ocupado, erro, campos: e, mandar, router, setErro } = useEnvio();
  const muda = (item: string, k: number, x: Partial<L>) => setV({ ...v, [item]: v[item]!.map((l, n) => (n === k ? { ...l, ...x } : l)) });
  const salvar = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget), corpo = [];
    for (const i of pend) {
      const ls = v[i.id]!.filter((l) => Number(paraDecimal(l.q)) > 0);
      if (!ls.length) continue;
      if (i.exige_lote && ls.some((l) => !l.codigo.trim())) return setErro(`Informe o lote de ${i.artigo}, ${i.cor}.`);
      if (new Set(ls.map((l) => l.codigo.trim().toUpperCase())).size !== ls.length) return setErro(`Há um lote repetido em ${i.artigo}, ${i.cor}.`);
      const soma = ls.reduce((s, l) => s + Math.round(Number(paraDecimal(l.q)) * 1000), 0);
      corpo.push({ pedido_item_id: i.id, quantidade: String(soma / 1000), lotes: ls.filter((l) => l.codigo.trim()).map((l) => ({ codigo: l.codigo, quantidade: paraDecimal(l.q) })) });
    }
    if (!corpo.length) return setErro('Informe a quantidade de ao menos um item.');
    if ((await mandar('POST', `/pedidos/${id}/entregas`, { data: f.get('data'), nota_fiscal: f.get('nota'), itens: corpo, chave })).ok) { setAberto(false); router.refresh(); }
  };
  return <><button className="b p" onClick={() => { setV(inicio()); setChave(crypto.randomUUID()); setErro(''); setAberto(true); }}>Registrar entrega</button><Dialogo grande titulo="Registrar entrega" aberto={aberto} fechar={() => setAberto(false)}><form onSubmit={salvar}>
    <div className="grade"><Campo r="Data da entrega" erro={e.data}><input name="data" type="date" defaultValue={hoje()} min={minimo} max={hoje()} required /></Campo><Campo r="Nota fiscal" erro={e.nota_fiscal}><input name="nota" required maxLength={60} /></Campo></div>
    <p className="nota">Deixe em 0 o que ficou para outra entrega.</p>
    {pend.map((i) => <fieldset key={i.id}><legend>{i.artigo}, {i.cor}: faltam {num(i.falta)} {i.unidade}</legend><div className="pilha">
      {v[i.id]?.map((l, k) => <div className="grade" key={k}>{i.exige_lote && <Campo r="Lote"><input value={l.codigo} onChange={(x) => muda(i.id, k, { codigo: x.target.value })} maxLength={40} autoCapitalize="characters" /></Campo>}<Campo r={`Quantidade (${i.unidade})`}><input inputMode="decimal" value={l.q} onChange={(x) => muda(i.id, k, { q: x.target.value })} /></Campo></div>)}
      {i.exige_lote && <button type="button" className="link" onClick={() => setV({ ...v, [i.id]: [...v[i.id]!, { codigo: '', q: '' }] })}>Dividir em outro lote</button>}</div></fieldset>)}
    <Falha erro={erro} /><div className="acoes"><button className="b p" disabled={ocupado}>Registrar entrega</button><button type="button" className="b" onClick={() => setAberto(false)}>Voltar</button></div></form></Dialogo></>;
}
export function Ajustar({ id }: { id: string }) {
  const [aberto, setAberto] = useState(false), { ocupado, erro, campos: e, mandar, router } = useEnvio();
  return <><button className="b" onClick={() => setAberto(true)}>Registrar ajuste</button><Dialogo titulo="Registrar ajuste" aberto={aberto} fechar={() => setAberto(false)}><form onSubmit={async (ev) => { ev.preventDefault(); const f = Object.fromEntries(new FormData(ev.currentTarget)) as Record<string, string>; if ((await mandar('POST', `/pedidos/${id}/ajustes`, { ...f, valor: f.valor ? paraDecimal(f.valor) : '' })).ok) { setAberto(false); router.refresh(); } }}>
    <p>O pedido entregue não muda. O ajuste fica registrado ao lado dele, com seu nome.</p>
    <Campo r="Tipo"><select name="tipo">{Object.entries(AJUSTE).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Campo>
    <Campo r="O que muda" erro={e.descricao}><input name="descricao" required maxLength={500} /></Campo>
    <Campo r="Valor (R$)" erro={e.valor} ajuda="Opcional. Use sinal de menos para crédito ao cliente."><input name="valor" /></Campo>
    <Campo r="Motivo" erro={e.motivo}><input name="motivo" required maxLength={500} /></Campo>
    <Falha erro={erro} /><div className="acoes"><button className="b p" disabled={ocupado}>Registrar ajuste</button><button type="button" className="b" onClick={() => setAberto(false)}>Voltar</button></div></form></Dialogo></>;
}
