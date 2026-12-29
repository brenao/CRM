'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { useEnvio } from '@/lib/enviar';

export function Campo({ r, erro, ajuda, larga, children }: { r: string; erro?: string; ajuda?: string; larga?: boolean; children: React.ReactNode }) {
  return <label className={`campo ${larga ? 'larga' : ''}`}><span>{r}</span>{children}{erro ? <span className="erro" role="alert">{erro}</span> : ajuda && <small>{ajuda}</small>}</label>;
}
export const Falha = ({ erro }: { erro: string }) => (erro ? <p className="aviso verm" role="alert">{erro}</p> : null);

export function Dialogo({ titulo, aberto, fechar, grande, children }: { titulo: string; aberto: boolean; fechar: () => void; grande?: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current; if (aberto && !d?.open) d?.showModal(); if (!aberto && d?.open) d.close(); }, [aberto]);
  return <dialog ref={ref} aria-labelledby={id} onClose={fechar} className={grande ? 'grande' : ''}>{aberto && <div className="corpo"><h2 id={id}>{titulo}</h2>{children}</div>}</dialog>;
}

/** Botão que confirma e executa uma mudança de etapa. Quando a regra pede motivo, ele é obrigatório. */
export function Acao({ rotulo, metodo = 'POST', rota, corpo, titulo, explica, motivo, campo = 'motivo', estilo = '', confirmar = rotulo, ir, aoConcluir }: {
  rotulo: string; metodo?: string; rota: string; corpo?: Record<string, unknown>; titulo?: string; explica?: string; motivo?: string; campo?: string; estilo?: string; confirmar?: string; ir?: string; aoConcluir?: (d: any) => string | void;
}) {
  const { ocupado, erro, campos, mandar, router } = useEnvio();
  const [aberto, setAberto] = useState(false), [texto, setTexto] = useState('');
  const executar = async () => {
    const r = await mandar(metodo, rota, motivo ? { ...corpo, [campo]: texto } : corpo ?? {});
    if (!r.ok) { if (!titulo) setAberto(true); return; }
    setAberto(false); setTexto('');
    const destino = aoConcluir?.(r.dados) ?? ir?.replace(':id', r.dados?.id);
    if (destino) router.push(destino);
    router.refresh();
  };
  return (
    <>
      <button type="button" className={`b ${estilo}`} disabled={ocupado} onClick={() => (titulo ? setAberto(true) : executar())}>{rotulo}</button>
      <Dialogo titulo={titulo ?? 'Não foi possível concluir'} aberto={aberto} fechar={() => setAberto(false)}>
        <form onSubmit={(e) => { e.preventDefault(); void executar(); }}>
          {explica && <p>{explica}</p>}
          {motivo && <Campo r={motivo} erro={campos[campo]}><textarea value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={500} required autoFocus aria-invalid={!!campos[campo]} /></Campo>}
          <Falha erro={erro} />
          <div className="acoes">{titulo && <button className={`b ${estilo.includes('r') ? 'r' : 'p'}`} disabled={ocupado}>{confirmar}</button>}<button type="button" className="b" onClick={() => setAberto(false)}>Voltar</button></div>
        </form>
      </Dialogo>
    </>
  );
}

export function Marcas({ titulo, opcoes, valor, mudar, erro }: { titulo: string; opcoes: [string, string][]; valor: string[]; mudar: (v: string[]) => void; erro?: string }) {
  return <fieldset className="larga"><legend>{titulo}</legend><div className="marcas">{opcoes.map(([v, r]) => <label key={v} className="marca-op"><input type="checkbox" checked={valor.includes(v)} onChange={(e) => mudar(e.target.checked ? [...valor, v] : valor.filter((x) => x !== v))} />{r}</label>)}</div>{erro && <span className="erro campo" role="alert"><span className="erro">{erro}</span></span>}</fieldset>;
}
