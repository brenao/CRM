'use client';
import { useState } from 'react';
import { useEnvio } from '@/lib/enviar';
import { SEGMENTO, TIPO, UFS } from '@/lib/formato';
import { type Cliente, EscolheCliente } from '@/ui/cliente';
import { Campo, Falha, Marcas } from '@/ui/form';

type Conta = { id: string; versao: number; cnpj: string; razao_social: string; nome_fantasia: string; tipo: string; segmentos: string[]; uf: string; cidade: string; codigo_externo: string | null; observacao: string | null; ativa: boolean; matriz_id: string | null; matriz: string | null };
export function FormConta({ conta, reps, gestao }: { conta?: Conta; reps?: { id: string; nome: string }[]; gestao: boolean }) {
  const { ocupado, erro, campos: e, mandar, router } = useEnvio();
  const [segs, setSegs] = useState(conta?.segmentos ?? []), [ativa, setAtiva] = useState(conta?.ativa ?? true);
  const [matriz, setMatriz] = useState<Cliente | null>(conta?.matriz_id ? { id: conta.matriz_id, nome_fantasia: conta.matriz ?? 'Conta de outra carteira', cidade: '', uf: '' } : null);
  const salvar = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const d = { ...Object.fromEntries(new FormData(ev.currentTarget)), segmentos: segs, matriz_id: matriz?.id ?? null };
    const r = conta ? await mandar('PUT', `/contas/${conta.id}`, { cnpj: conta.cnpj, ...d, ativa, versao: conta.versao }) : await mandar('POST', '/contas', d);
    if (r.ok) { router.push(`/clientes/${conta?.id ?? r.dados.id}`); router.refresh(); }
  };
  const inv = (c: string) => ({ 'aria-invalid': !!e[c] || undefined });
  return (
    <form className="cartao" onSubmit={salvar}>
      <div className="grade">
        <Campo r="CNPJ" erro={e.cnpj} ajuda={conta && !gestao ? 'Só a gerência muda o CNPJ.' : 'Aceita o novo formato, com letras.'}><input name="cnpj" defaultValue={conta?.cnpj} required maxLength={20} autoCapitalize="characters" disabled={!!conta && !gestao} {...inv('cnpj')} /></Campo>
        <Campo r="Razão social" erro={e.razao_social}><input name="razao_social" defaultValue={conta?.razao_social} required maxLength={200} {...inv('razao_social')} /></Campo>
        <Campo r="Nome fantasia" erro={e.nome_fantasia}><input name="nome_fantasia" defaultValue={conta?.nome_fantasia} required maxLength={200} {...inv('nome_fantasia')} /></Campo>
        <Campo r="Tipo" erro={e.tipo}><select name="tipo" defaultValue={conta?.tipo ?? ''} required {...inv('tipo')}><option value="" disabled>Escolha</option>{Object.entries(TIPO).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Campo>
        <Campo r="Cidade" erro={e.cidade}><input name="cidade" defaultValue={conta?.cidade} required maxLength={120} {...inv('cidade')} /></Campo>
        <Campo r="Estado" erro={e.uf}><select name="uf" defaultValue={conta?.uf ?? ''} required {...inv('uf')}><option value="" disabled>Escolha</option>{UFS.map((u) => <option key={u}>{u}</option>)}</select></Campo>
        {reps && !conta && <Campo r="Representante" erro={e.representante_id} ajuda="A região vem do representante."><select name="representante_id" defaultValue="" required {...inv('representante_id')}><option value="" disabled>Escolha</option>{reps.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></Campo>}
        <Campo r="Código externo" erro={e.codigo_externo} ajuda="Para ligar a um ERP no futuro."><input name="codigo_externo" defaultValue={conta?.codigo_externo ?? ''} maxLength={60} /></Campo>
        <div className="campo"><span>Matriz do grupo</span><EscolheCliente rotulo="Matriz do grupo" valor={matriz} mudar={setMatriz} soMatriz={conta?.id ?? ''} /><small>Só se esta conta for filial.</small></div>
        <Marcas titulo="Segmentos" opcoes={Object.entries(SEGMENTO)} valor={segs} mudar={setSegs} erro={e.segmentos} />
        <Campo r="Observação" larga erro={e.observacao}><textarea name="observacao" defaultValue={conta?.observacao ?? ''} maxLength={2000} /></Campo>
        {conta && gestao && <label className="caixa larga"><input type="checkbox" checked={ativa} onChange={(x) => setAtiva(x.target.checked)} />Cliente ativo</label>}
      </div>
      <Falha erro={erro} />
      <div className="acoes"><button className="b p" disabled={ocupado}>{conta ? 'Salvar' : 'Cadastrar cliente'}</button><button type="button" className="b" onClick={() => router.back()}>Voltar</button></div>
    </form>
  );
}
