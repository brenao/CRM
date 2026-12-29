'use client';
import { useState } from 'react';
import { useEnvio } from '@/lib/enviar';
import { Cartao } from '@/ui/base';
import { Campo, Dialogo, Falha } from '@/ui/form';

export function Enviar() {
  const { ocupado, erro, mandar, router } = useEnvio();
  return <Cartao titulo="Enviar planilha"><form className="pilha" onSubmit={async (ev) => { ev.preventDefault(); const f = new FormData(); const d = new FormData(ev.currentTarget); f.append('tipo', d.get('tipo')!); f.append('arquivo', d.get('arquivo')!); const r = await mandar('POST', '/importacoes', f); if (r.ok) router.push(`/importar/${r.dados.id}${r.dados.sobram.length ? `?sobram=${encodeURIComponent(r.dados.sobram.slice(0, 8).join(', '))}` : ''}`); }}>
    <Campo r="O que a planilha traz"><select name="tipo"><option value="contas">Clientes</option><option value="pedidos">Pedidos</option></select></Campo>
    <Campo r="Arquivo" ajuda="Excel (.xlsx) ou .csv, até 5 MB e 10 mil linhas."><input type="file" name="arquivo" accept=".xlsx,.csv" required /></Campo>
    <Falha erro={erro} /><div className="acoes"><button className="b p" disabled={ocupado}>{ocupado ? 'Conferindo...' : 'Conferir planilha'}</button></div></form></Cartao>;
}

type Campo_ = { nome: string; rotulo: string; obrigatorio: boolean };
export function Corrigir({ id, linha: l, campos, pedidos }: { id: string; linha: { linha: number; dados: Record<string, string>; erros: string[]; ignorada: boolean }; campos: Campo_[]; pedidos: boolean }) {
  const [aberto, setAberto] = useState(false), { ocupado, erro, mandar, router } = useEnvio();
  const mandarLinha = async (corpo: unknown) => { if ((await mandar('PATCH', `/importacoes/${id}/linhas/${l.linha}`, corpo)).ok) { setAberto(false); router.refresh(); } };
  return <div className="acoes">{!l.ignorada && <button className="b" onClick={() => setAberto(true)}>Corrigir</button>}<button className="b" disabled={ocupado} onClick={() => mandarLinha({ ignorada: !l.ignorada })}>{l.ignorada ? 'Incluir de volta' : pedidos ? 'Ignorar pedido' : 'Ignorar'}</button>
    <Dialogo grande titulo={`Linha ${l.linha}`} aberto={aberto} fechar={() => setAberto(false)}><form onSubmit={(ev) => { ev.preventDefault(); const f = new FormData(ev.currentTarget); void mandarLinha({ dados: Object.fromEntries(campos.map((c) => [c.nome, String(f.get(c.nome) ?? '')])), repetir: f.has('repetir') }); }}>
      {l.erros.length > 0 && <ul className="aviso laranja">{l.erros.map((x) => <li key={x}>{x}</li>)}</ul>}
      <div className="grade">{campos.map((c) => <Campo key={c.nome} r={c.rotulo + (c.obrigatorio ? ' *' : '')}><input name={c.nome} defaultValue={l.dados[c.nome] ?? ''} maxLength={500} /></Campo>)}</div>
      <label className="caixa"><input type="checkbox" name="repetir" />Fazer a mesma troca em todas as linhas com o valor antigo</label>
      <Falha erro={erro} /><div className="acoes"><button className="b p" disabled={ocupado}>Salvar correção</button><button type="button" className="b" onClick={() => setAberto(false)}>Voltar</button></div></form></Dialogo></div>;
}
