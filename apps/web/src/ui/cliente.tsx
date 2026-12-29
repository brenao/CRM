'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { enviar } from '@/lib/enviar';

export type Cliente = { id: string; nome_fantasia: string; cidade: string; uf: string; matriz_id?: string | null };
/** Campo de busca de cliente, com teclado. Só traz clientes que a pessoa pode ver. */
export function EscolheCliente({ valor, mudar, invalido, soMatriz, rotulo, rota = '/contas/busca' }: { rota?: string; valor: Cliente | null; mudar: (c: Cliente | null) => void; invalido?: boolean; soMatriz?: string; rotulo: string }) {
  const [texto, setTexto] = useState(valor?.nome_fantasia ?? ''), [lista, setLista] = useState<Cliente[] | null>(null), [i, setI] = useState(0);
  const id = useId(), pedido = useRef(0);
  useEffect(() => { setTexto(valor?.nome_fantasia ?? ''); }, [valor]);
  const buscar = (t: string) => {
    const n = ++pedido.current;
    setTimeout(async () => {
      if (n !== pedido.current) return;
      if (rota !== '/contas/busca' && t.trim().length < 2) return setLista(null);
      const r = await enviar<Cliente[]>('GET', `${rota}?q=${encodeURIComponent(t)}`);
      if (n === pedido.current && r.ok) { setLista(soMatriz === undefined ? r.dados : r.dados.filter((c) => !c.matriz_id && c.id !== soMatriz)); setI(0); }
    }, 200);
  };
  const escolher = (c: Cliente) => { mudar(c); setTexto(c.nome_fantasia); setLista(null); };
  return (
    <div className="escolha">
      <input role="combobox" aria-label={rotulo} aria-expanded={!!lista} aria-controls={id} aria-autocomplete="list" aria-activedescendant={lista?.[i] ? `${id}-${i}` : undefined} aria-invalid={invalido} autoComplete="off" placeholder="Digite o nome, a cidade ou o CNPJ" value={texto}
        onFocus={() => buscar(valor ? '' : texto)} onBlur={() => setTimeout(() => { setLista(null); pedido.current++; }, 150)}
        onChange={(e) => { setTexto(e.target.value); if (valor) mudar(null); buscar(e.target.value); }}
        onKeyDown={(e) => {
          if (!lista) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setI(Math.min(i + 1, lista.length - 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setI(Math.max(i - 1, 0)); }
          else if (e.key === 'Enter') { e.preventDefault(); if (lista[i]) escolher(lista[i]); } else if (e.key === 'Escape') { e.preventDefault(); setLista(null); }
        }} />
      {lista && <ul className="opcoes" role="listbox" id={id}>{lista.map((c, k) => <li key={c.id} id={`${id}-${k}`} role="option" aria-selected={k === i} onMouseDown={(e) => { e.preventDefault(); escolher(c); }}>{c.nome_fantasia}<small>{c.cidade}, {c.uf}</small></li>)}{!lista.length && <li aria-disabled>Nenhum cliente encontrado.</li>}</ul>}
    </div>
  );
}
