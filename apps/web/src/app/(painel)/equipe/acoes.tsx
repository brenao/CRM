'use client';
import { useEffect, useState } from 'react';
import { enviar, useEnvio } from '@/lib/enviar';
import { paraDecimal, paraTela, plural, UFS } from '@/lib/formato';
import { Cartao } from '@/ui/base';
import { Campo, Dialogo, Falha, Marcas } from '@/ui/form';

export function FormRegiao({ regiao: r, gerentes }: { regiao?: any; gerentes: { id: string; nome: string }[] }) {
  const [aberto, setAberto] = useState(false), [ufs, setUfs] = useState<string[]>(r?.ufs ?? []);
  const { ocupado, erro, campos: e, mandar, router } = useEnvio();
  const salvar = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget), d = { nome: f.get('nome'), gerente_id: f.get('gerente_id'), meta_mensal: paraDecimal(String(f.get('meta'))), ufs, ativa: r ? f.has('ativa') : true };
    if ((await mandar(r ? 'PUT' : 'POST', r ? `/regioes/${r.id}` : '/regioes', d)).ok) { setAberto(false); if (!r) setUfs([]); router.refresh(); }
  };
  return <><button className={`b ${r ? '' : 'p'}`} onClick={() => setAberto(true)}>{r ? 'Editar' : 'Nova região'}</button><Dialogo titulo={r ? `Editar ${r.nome}` : 'Nova região'} aberto={aberto} fechar={() => setAberto(false)}><form onSubmit={salvar}>
    <Campo r="Nome" erro={e.nome}><input name="nome" defaultValue={r?.nome} required maxLength={60} /></Campo>
    <Campo r="Gerente regional" erro={e.gerente_id}><select name="gerente_id" defaultValue={r?.gerente_id ?? ''}><option value="">Sem gerente</option>{gerentes.map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}</select></Campo>
    <Campo r="Meta mensal (R$)" erro={e.meta_mensal}><input name="meta" inputMode="decimal" defaultValue={paraTela(r?.meta_mensal)} /></Campo>
    <Marcas titulo="Estados" opcoes={UFS.map((u) => [u, u])} valor={ufs} mudar={setUfs} erro={e.ufs} />
    {r && <label className="caixa"><input type="checkbox" name="ativa" defaultChecked={r.ativa} />Região ativa</label>}
    <Falha erro={erro} /><div className="acoes"><button className="b p" disabled={ocupado}>Salvar</button><button type="button" className="b" onClick={() => setAberto(false)}>Voltar</button></div></form></Dialogo></>;
}

export function Transferir({ reps }: { reps: any[] }) {
  const [de, setDe] = useState(''), [para, setPara] = useState(''), [lista, setLista] = useState<any[] | null>(null), [marcadas, setMarcadas] = useState<Set<string>>(new Set()), [todas, setTodas] = useState(true), [feito, setFeito] = useState('');
  const { ocupado, erro, campos: e, mandar, router } = useEnvio();
  const origem = reps.find((r) => r.id === de);
  useEffect(() => {
    let vale = true; setLista(null); setMarcadas(new Set());
    if (de && !todas) void (async () => {
      const l: any[] = [];
      for (let p = 1; ; p++) { const r = await enviar('GET', `/contas?representante=${de}&pagina=${p}`); if (!r.ok || !vale) return; l.push(...r.dados.itens); if (l.length >= r.dados.total || !r.dados.itens.length) break; }
      setLista(l);
    })();
    return () => { vale = false; };
  }, [de, todas]);
  const n = todas ? origem?.contas ?? 0 : marcadas.size;
  const ir = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault(); setFeito('');
    const r = await mandar('POST', '/transferencias', { de, para, contas: todas ? null : [...marcadas], motivo: new FormData(ev.currentTarget).get('motivo') });
    if (r.ok) { setFeito(`${plural(r.dados.transferidas, 'cliente transferido', 'clientes transferidos')} para ${reps.find((x) => x.id === para)?.nome}.`); setDe(''); setPara(''); setTodas(true); router.refresh(); }
  };
  if (reps.length < 2) return null;
  return (
    <Cartao titulo="Transferir carteira" sub="O histórico do cliente vai junto. As vendas já feitas continuam com quem vendeu.">
      <form className="pilha" onSubmit={ir}>
        <div className="grade">
          <Campo r="De"><select value={de} onChange={(x) => setDe(x.target.value)} required><option value="" disabled>Escolha</option>{reps.filter((r) => r.contas).map((r) => <option key={r.id} value={r.id}>{r.nome} ({r.contas})</option>)}</select></Campo>
          <Campo r="Para"><select value={para} onChange={(x) => setPara(x.target.value)} required><option value="" disabled>Escolha</option>{reps.filter((r) => r.ativo && r.id !== de).map((r) => <option key={r.id} value={r.id}>{r.nome}{r.regiao ? `, ${r.regiao}` : ''}</option>)}</select></Campo>
          <Campo r="Quais clientes"><select value={todas ? 't' : 'a'} onChange={(x) => setTodas(x.target.value === 't')}><option value="t">A carteira inteira</option><option value="a">Escolher na lista</option></select></Campo>
          <Campo r="Motivo" erro={e.motivo}><input name="motivo" required maxLength={300} key={feito} /></Campo>
        </div>
        {!todas && de && (lista ? <fieldset><legend>Clientes de {origem?.nome}</legend><div className="marcas">{lista.map((c) => <label key={c.id} className="marca-op"><input type="checkbox" checked={marcadas.has(c.id)} onChange={() => { const m = new Set(marcadas); if (!m.delete(c.id)) m.add(c.id); setMarcadas(m); }} />{c.nome_fantasia}, {c.uf}</label>)}</div></fieldset> : <p className="nota">Carregando clientes...</p>)}
        <Falha erro={erro} />{feito && <p className="aviso verde" role="status">{feito}</p>}
        <div className="acoes"><button className="b p" disabled={ocupado || !n || !para}>{n ? `Transferir ${plural(n, 'cliente', 'clientes')}` : 'Transferir'}</button></div>
      </form>
    </Cartao>
  );
}
