'use client';
import { useState } from 'react';
import { useEnvio } from '@/lib/enviar';
import { UNIDADE } from '@/lib/formato';
import { Campo, Dialogo, Falha } from '@/ui/form';
export function FormArtigo({ artigo: a }: { artigo?: any }) {
  const [aberto, setAberto] = useState(false), { ocupado, erro, campos: e, mandar, router } = useEnvio();
  const salvar = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget), d = { ...Object.fromEntries(f), exige_lote: f.has('exige_lote'), ativo: a ? f.has('ativo') : true, cores: [...new Set(String(f.get('cores')).split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean))] };
    if ((await mandar(a ? 'PUT' : 'POST', a ? `/artigos/${a.id}` : '/artigos', d)).ok) { setAberto(false); router.refresh(); }
  };
  return <><button className={`b ${a ? '' : 'p'}`} onClick={() => setAberto(true)}>{a ? 'Editar' : 'Novo artigo'}</button><Dialogo titulo={a ? `Editar ${a.nome}` : 'Novo artigo'} aberto={aberto} fechar={() => setAberto(false)}><form onSubmit={salvar}>
    <div className="grade"><Campo r="Código" erro={e.codigo}><input name="codigo" defaultValue={a?.codigo} required maxLength={40} /></Campo><Campo r="Unidade" erro={e.unidade}><select name="unidade" defaultValue={a?.unidade ?? 'm'}>{Object.entries(UNIDADE).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Campo></div>
    <Campo r="Nome" erro={e.nome}><input name="nome" defaultValue={a?.nome} required maxLength={160} /></Campo>
    <Campo r="Cores" erro={e.cores} ajuda="Uma por linha ou separadas por vírgula."><textarea name="cores" defaultValue={a?.cores.map((c: any) => c.nome).join('\n')} required /></Campo>
    <Campo r="Código externo" erro={e.codigo_externo}><input name="codigo_externo" defaultValue={a?.codigo_externo ?? ''} maxLength={60} /></Campo>
    <label className="caixa"><input type="checkbox" name="exige_lote" defaultChecked={a?.exige_lote ?? true} />Exigir lote na entrega</label>
    {a && <label className="caixa"><input type="checkbox" name="ativo" defaultChecked={a.ativo} />Artigo ativo</label>}
    <Falha erro={erro} /><div className="acoes"><button className="b p" disabled={ocupado}>Salvar</button><button type="button" className="b" onClick={() => setAberto(false)}>Voltar</button></div></form></Dialogo></>;
}
