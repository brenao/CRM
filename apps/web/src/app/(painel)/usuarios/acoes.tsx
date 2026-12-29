'use client';
import { useState } from 'react';
import { useEnvio } from '@/lib/enviar';
import { paraDecimal, paraTela, PERFIL, UFS } from '@/lib/formato';
import { Campo, Dialogo, Falha, Marcas } from '@/ui/form';

export function LinkSenha({ id, nome, nova, abrir }: { id: string; nome: string; nova: boolean; abrir?: boolean }) {
  const [link, setLink] = useState(''), [copiado, setCopiado] = useState(false), { ocupado, erro, mandar, router } = useEnvio();
  const gerar = async () => { const r = await mandar('POST', `/usuarios/${id}/convite`, {}); if (r.ok) { setLink(r.dados.link); setCopiado(false); } };
  return <><button className={`b ${abrir ? 'p' : ''}`} disabled={ocupado} onClick={gerar}>{nova ? 'Gerar link de acesso' : 'Nova senha'}</button><Dialogo titulo={`Link para ${nome}`} aberto={!!link || !!erro} fechar={() => { setLink(''); router.refresh(); }}>
    {link ? <><p>Envie só para {nome}. O link vale por 48 horas e funciona uma vez.{!nova && ' A senha atual continua valendo até ele ser usado.'}</p><p className="segredo">{link}</p><div className="acoes"><button className="b p" onClick={async () => { await navigator.clipboard.writeText(link); setCopiado(true); }}>{copiado ? 'Copiado' : 'Copiar link'}</button><button className="b" onClick={() => { setLink(''); router.refresh(); }}>Fechar</button></div></> : <Falha erro={erro} />}
  </Dialogo></>;
}

export function FormUsuario({ usuario: u, regioes, usuarios, eu }: { usuario?: any; regioes: any[]; usuarios: any[]; eu?: boolean }) {
  const [aberto, setAberto] = useState(false), [perfil, setPerfil] = useState(u?.perfil ?? 'representante'), [regs, setRegs] = useState<string[]>(u?.regioes ?? []), [ufs, setUfs] = useState<string[]>(u?.ufs ?? []), [criado, setCriado] = useState<{ id: string; nome: string } | null>(null);
  const { ocupado, erro, campos: e, mandar, router } = useEnvio();
  const rep = perfil === 'representante';
  const salvar = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget), d = { nome: f.get('nome'), email: f.get('email'), perfil, meta_mensal: paraDecimal(String(f.get('meta') ?? '')), regioes: rep ? regs : [], ufs: rep ? ufs : [], ativo: u ? eu || f.has('ativo') : true, substituto_id: f.get('substituto_id') };
    const r = await mandar(u ? 'PUT' : 'POST', u ? `/usuarios/${u.id}` : '/usuarios', d);
    if (!r.ok) return;
    if (!u) setCriado({ id: r.dados.id, nome: String(d.nome) }); else setAberto(false);
    router.refresh();
  };
  const fechar = () => { setAberto(false); setCriado(null); };
  return <><button className={`b ${u ? '' : 'p'}`} onClick={() => setAberto(true)}>{u ? 'Editar' : 'Novo usuário'}</button><Dialogo titulo={criado ? 'Usuário criado' : u ? `Editar ${u.nome}` : 'Novo usuário'} aberto={aberto} fechar={fechar}>
    {criado ? <><p>Falta {criado.nome} criar a própria senha. Gere o link e envie para a pessoa.</p><div className="acoes"><LinkSenha {...criado} nova abrir /><button className="b" onClick={fechar}>Depois</button></div></> :
    <form onSubmit={salvar}>
      <Campo r="Nome" erro={e.nome}><input name="nome" defaultValue={u?.nome} required maxLength={120} /></Campo>
      {!u && <Campo r="E-mail" erro={e.email}><input name="email" type="email" required maxLength={200} /></Campo>}
      <Campo r="Perfil" erro={e.perfil}><select value={perfil} onChange={(x) => setPerfil(x.target.value)} disabled={eu}>{Object.entries(PERFIL).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Campo>
      {rep && <><Marcas titulo="Região" opcoes={regioes.filter((r) => r.ativa).map((r) => [r.id, r.nome])} valor={regs} mudar={setRegs} erro={e.regioes} /><Marcas titulo="Estados atendidos" opcoes={UFS.map((x) => [x, x])} valor={ufs} mudar={setUfs} erro={e.ufs} /><Campo r="Meta mensal (R$)" erro={e.meta_mensal}><input name="meta" inputMode="decimal" defaultValue={paraTela(u?.meta_mensal)} /></Campo></>}
      {u && rep && <Campo r="Substituto"><select name="substituto_id" defaultValue={u.substituto_id ?? ''}><option value="">Ninguém</option>{usuarios.filter((x) => x.perfil === 'representante' && x.ativo && x.id !== u.id).map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></Campo>}
      {u && !eu && <label className="caixa"><input type="checkbox" name="ativo" defaultChecked={u.ativo} /><span>Acesso ativo<br /><span className="nota">Para desativar um representante, transfira antes os clientes dele.</span></span></label>}
      <Falha erro={erro} /><div className="acoes"><button className="b p" disabled={ocupado}>Salvar</button><button type="button" className="b" onClick={fechar}>Voltar</button></div>
    </form>}
  </Dialogo></>;
}
