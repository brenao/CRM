'use client';
import { useState } from 'react';
import { useEnvio } from '@/lib/enviar';
import { paraDecimal, paraTela } from '@/lib/formato';
import { Campo, Dialogo, Falha } from './form';

export type CampoForm = { n: string; r: string; tipo?: 'texto' | 'area' | 'escolha' | 'data' | 'numero' | 'inteiro' | 'marca' | 'email' | 'telefone' | 'hora'; opcoes?: [string, string][]; valor?: string | number | boolean | null; ajuda?: string; livre?: boolean; min?: string | number; max?: number; larga?: boolean };
/** Lê os campos do formulário no formato que a API espera. */
export function lerCampos(f: FormData, campos: CampoForm[]) {
  return Object.fromEntries(campos.map((c) => { const v = f.get(c.n); return [c.n, c.tipo === 'marca' ? f.has(c.n) : c.tipo === 'numero' ? paraDecimal(String(v ?? '')) : v ?? '']; }));
}
export function CamposForm({ campos, erros, foco }: { campos: CampoForm[]; erros: Record<string, string>; foco?: boolean }) {
  return <div className="grade">{campos.map((c, i) => {
    const comum = { name: c.n, required: !c.livre, 'aria-invalid': !!erros[c.n], autoFocus: !!foco && i === 0 && c.tipo !== 'escolha' };
    if (c.tipo === 'marca') return <label key={c.n} className="caixa larga"><input type="checkbox" name={c.n} defaultChecked={!!c.valor} />{c.r}</label>;
    return <Campo key={c.n} r={c.livre ? `${c.r} (opcional)` : c.r} erro={erros[c.n]} ajuda={c.ajuda} larga={c.larga || c.tipo === 'area'}>
      {c.tipo === 'area' ? <textarea {...comum} defaultValue={String(c.valor ?? '')} maxLength={c.max ?? 5000} rows={5} />
        : c.tipo === 'escolha' ? <select {...comum} defaultValue={String(c.valor ?? '')}><option value="" disabled={!c.livre}>{c.livre ? 'Não informar' : 'Escolha'}</option>{c.opcoes?.map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select>
        : <input {...comum} type={{ data: 'date', inteiro: 'number', email: 'email', telefone: 'tel', hora: 'time' }[c.tipo as string] ?? 'text'} inputMode={c.tipo === 'numero' ? 'decimal' : undefined} min={c.min} maxLength={c.max ?? 200} defaultValue={c.tipo === 'numero' ? paraTela(String(c.valor ?? '')) : String(c.valor ?? '')} />}
    </Campo>; })}</div>;
}
/** Botão que abre um formulário curto. O servidor confere tudo de novo e devolve o erro em cada campo. */
export function BotaoForm({ rotulo, titulo = rotulo, explica, rota, metodo = 'POST', campos, corpo, estilo = '', confirmar = 'Salvar', ir, mostra }: { rotulo: string; titulo?: string; explica?: string; rota: string; metodo?: string; campos: CampoForm[]; corpo?: Record<string, unknown>; estilo?: string; confirmar?: string; ir?: string; mostra?: string }) {
  const [aberto, setAberto] = useState(false), [segredo, setSegredo] = useState(''), { ocupado, erro, campos: e, mandar, router, setErro, setCampos } = useEnvio();
  const salvar = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const r = await mandar(metodo, rota, { ...corpo, ...lerCampos(new FormData(ev.currentTarget), campos) });
    if (!r.ok) return;
    if (mostra) setSegredo(r.dados[mostra]); else setAberto(false);
    if (ir) router.push(ir.replace(':id', r.dados?.id));
    router.refresh();
  };
  const abrir = () => { setErro(''); setCampos({}); setSegredo(''); setAberto(true); };
  return <><button type="button" className={`b ${estilo}`} onClick={abrir}>{rotulo}</button><Dialogo titulo={titulo} aberto={aberto} fechar={() => setAberto(false)} grande={campos.length > 5}>
    {segredo ? <><p>Copie agora. Por segurança, não será mostrado de novo.</p><p className="segredo">{segredo}</p><div className="acoes"><button className="b" onClick={() => setAberto(false)}>Já copiei</button></div></>
      : <form onSubmit={salvar}>{explica && <p>{explica}</p>}<CamposForm campos={campos} erros={e} foco /><Falha erro={erro} /><div className="acoes"><button className={`b ${estilo.includes('r') ? 'r' : 'p'}`} disabled={ocupado}>{confirmar}</button><button type="button" className="b" onClick={() => setAberto(false)}>Voltar</button></div></form>}</Dialogo></>;
}
/** Formulário aberto na página, para ajustes. */
export function FormAjuste({ rota, metodo = 'PATCH', campos, confirmar = 'Salvar', salvo = 'Salvo.', ir, corpo }: { rota: string; metodo?: string; campos: CampoForm[]; confirmar?: string; salvo?: string; ir?: string; corpo?: Record<string, unknown> }) {
  const [ok, setOk] = useState(false), { ocupado, erro, campos: e, mandar, router } = useEnvio();
  return <form className="pilha" onChange={() => setOk(false)} onSubmit={async (ev) => { ev.preventDefault(); setOk(false); const r = await mandar(metodo, rota, { ...corpo, ...lerCampos(new FormData(ev.currentTarget), campos) }); if (r.ok) { setOk(true); if (ir) router.push(ir.replace(':id', r.dados?.id)); router.refresh(); } }}>
    <CamposForm campos={campos} erros={e} /><Falha erro={erro} />{ok && <p className="aviso verde" role="status">{salvo}</p>}<div className="acoes"><button className="b p" disabled={ocupado}>{confirmar}</button></div></form>;
}
