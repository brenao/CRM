'use client';
import { useEffect, useState } from 'react';
import { enviar, useEnvio } from '@/lib/enviar';
import { brl, hoje, paraDecimal, paraTela, preco } from '@/lib/formato';
import { Cartao } from '@/ui/base';
import { type Cliente, EscolheCliente } from '@/ui/cliente';
import { Campo, Falha } from '@/ui/form';

type Artigo = { id: string; nome: string; unidade: string; preco: string | null; cores: { id: string; nome: string }[] };
type Item = { k: number; artigo: string; cor: string; q: string; preco?: string };
let seq = 0;
/** Mesma tela para proposta e pedido. Os totais aqui são uma prévia: quem calcula de verdade é o servidor. */
export function FormVenda({ tipo, artigos, condicoes, limites, perfil, atual, cliente, dias }: { tipo: 'pedidos' | 'propostas'; artigos: Artigo[]; condicoes: { id: string; nome: string }[]; limites: { representante: string; gerente: string }; perfil: string; atual?: any; cliente?: Cliente | null; dias: number }) {
  const ped = tipo === 'pedidos', { ocupado, erro, campos: e, mandar, router, setErro, setCampos } = useEnvio();
  const [cli, setCli] = useState<Cliente | null>(atual ? { id: atual.conta_id, nome_fantasia: atual.nome_fantasia, cidade: atual.cidade, uf: atual.uf } : cliente ?? null);
  const [contatos, setContatos] = useState<{ id: string; nome: string }[]>([]), [contato, setContato] = useState<string>(atual?.contato_id ?? '');
  const [itens, setItens] = useState<Item[]>(() => atual ? atual.itens.map((i: any) => ({ k: ++seq, artigo: i.artigo_id, cor: i.cor_id, q: paraTela(i.quantidade), preco: atual.proposta_id ? i.preco : undefined })) : [{ k: ++seq, artigo: '', cor: '', q: '' }]);
  const [desc, setDesc] = useState(paraTela(atual?.desconto_pct) || '0'), [motivo, setMotivo] = useState(atual?.motivo_desconto ?? ''), [chave] = useState(() => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : undefined));
  useEffect(() => { let vale = true; setContatos([]); if (cli) void enviar('GET', `/contas/${cli.id}/contatos`).then((r) => { if (vale && r.ok) { setContatos(r.dados); if (!atual) setContato(r.dados.find((c: any) => c.principal)?.id ?? ''); } }); return () => { vale = false; }; }, [cli?.id]);
  const muda = (k: number, x: Partial<Item>) => setItens(itens.map((i) => (i.k === k ? { ...i, ...x } : i)));
  const linhas = itens.map((i) => { const a = artigos.find((x) => x.id === i.artigo), p = i.preco ?? a?.preco ?? null, q = Number(paraDecimal(i.q)); return { ...i, a, p, total: p && q > 0 ? Math.round(q * Number(p) * 100) / 100 : 0 }; });
  const d = Number(paraDecimal(desc)) || 0, sub = linhas.reduce((s, l) => s + l.total, 0), total = Math.round(sub * (100 - d)) / 100;
  const lim = perfil === 'diretora' ? 100 : Number(perfil === 'gerente' ? limites.gerente : limites.representante), aprova = d > lim, quem = d > Number(limites.gerente) ? 'da diretora de vendas' : 'da gerência regional';

  const salvar = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget), confirma = (ev.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'confirmar';
    if (!cli) { setCampos({ conta_id: 'Escolha o cliente na lista.' }); return setErro('Confira os campos destacados.'); }
    const corpo = { conta_id: cli.id, contato_id: contato || null, condicao_id: f.get('condicao_id'), desconto_pct: paraDecimal(desc) || '0', observacao: f.get('observacao'), itens: itens.map((i) => ({ artigo_id: i.artigo, cor_id: i.cor, quantidade: paraDecimal(i.q) })), versao: atual?.versao, ...(ped ? { data_prometida: f.get('data'), motivo_desconto: motivo, chave: atual ? undefined : chave } : { validade: f.get('data') }) };
    if (confirma && aprova && !motivo.trim()) { setCampos({ motivo_desconto: 'Explique o motivo para quem vai aprovar.' }); return setErro('Confira os campos destacados.'); }
    const r = await mandar(atual ? 'PUT' : 'POST', atual ? `/${tipo}/${atual.id}` : `/${tipo}`, corpo);
    if (!r.ok) return;
    const id = atual?.id ?? r.dados.id;
    if (confirma) {
      const v = await enviar('GET', `/pedidos/${id}`), c = v.ok ? await enviar('POST', `/pedidos/${id}/confirmar`, { versao: v.dados.versao }) : v;
      router.push(`/pedidos/${id}${c.ok ? (c.dados.precos_atualizados ? '?aviso=precos' : '') : `?falha=${encodeURIComponent(c.erro)}`}`);
    } else router.push(`/${tipo}/${id}`);
    router.refresh();
  };
  return (
    <form className="duas" onSubmit={salvar} noValidate={false}>
      <div className="pilha">
        <Cartao titulo="Cliente e condições"><div className="grade">
          <div className="campo larga"><span>Cliente</span><EscolheCliente rotulo="Cliente" valor={cli} mudar={setCli} invalido={!!e.conta_id} />{e.conta_id && <span className="erro" role="alert">{e.conta_id}</span>}</div>
          <Campo r="Contato" erro={e.contato_id}><select value={contato} onChange={(x) => setContato(x.target.value)}><option value="">Sem contato</option>{contatos.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Campo>
          <Campo r="Pagamento" erro={e.condicao_id}><select name="condicao_id" defaultValue={atual?.condicao_id ?? ''} required><option value="" disabled>Escolha</option>{condicoes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Campo>
          <Campo r={ped ? 'Entrega prometida' : 'Válida até'} erro={e.data_prometida ?? e.validade}><input name="data" type="date" min={hoje()} defaultValue={(ped ? atual?.data_prometida : atual?.validade) ?? hoje(dias)} required /></Campo>
        </div></Cartao>
        <Cartao titulo="Itens" sub={atual?.proposta_id ? 'Preços da proposta. Se mudar os itens, vale a tabela de hoje.' : 'Preços da tabela vigente. O lote é definido na entrega.'}>
          <div className="rolagem"><table className="cel itens"><thead><tr><th>Artigo</th><th>Cor</th><th>Quantidade</th><th className="n">Preço</th><th className="n">Total</th><th><span className="so-leitor">Remover</span></th></tr></thead><tbody>
            {linhas.map((i, n) => <tr key={i.k}>
              <td data-r="Artigo"><select aria-label={`Artigo do item ${n + 1}`} value={i.artigo} onChange={(x) => muda(i.k, { artigo: x.target.value, cor: '', preco: undefined })} required><option value="" disabled>Escolha</option>{artigos.map((a) => <option key={a.id} value={a.id} disabled={!a.preco}>{a.nome}{a.preco ? '' : ' (sem preço)'}</option>)}</select></td>
              <td data-r="Cor"><select aria-label={`Cor do item ${n + 1}`} value={i.cor} onChange={(x) => muda(i.k, { cor: x.target.value })} disabled={!i.a} required><option value="" disabled>Escolha</option>{i.a?.cores.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></td>
              <td data-r={`Quantidade${i.a ? ` (${i.a.unidade})` : ''}`}><input aria-label={`Quantidade do item ${n + 1}`} inputMode="decimal" value={i.q} placeholder={i.a?.unidade} onChange={(x) => muda(i.k, { q: x.target.value })} required aria-invalid={!!e[`itens.${n}.quantidade`] || undefined} /></td>
              <td className="n" data-r="Preço">{i.p ? preco(i.p) : ''}</td><td className="n" data-r="Total">{i.total ? brl(i.total) : ''}</td>
              <td className="n">{itens.length > 1 && <button type="button" className="link" onClick={() => setItens(itens.filter((x) => x.k !== i.k))} aria-label={`Remover item ${n + 1}`} title="Remover">✕</button>}</td></tr>)}
          </tbody></table></div>
          <div className="acoes"><button type="button" className="b" onClick={() => setItens([...itens, { k: ++seq, artigo: '', cor: '', q: '' }])}>Adicionar item</button></div>
          {Object.keys(e).some((k) => k.startsWith('itens')) && <Falha erro="Confira artigo, cor e quantidade de cada item." />}
        </Cartao>
        <Cartao><Campo r="Observação" erro={e.observacao}><textarea name="observacao" defaultValue={atual?.observacao ?? ''} maxLength={1000} /></Campo></Cartao>
      </div>
      <Cartao titulo="Resumo">
        <Campo r="Desconto (%)" erro={e.desconto_pct}><input inputMode="decimal" value={desc} onChange={(x) => setDesc(x.target.value)} aria-invalid={!!e.desconto_pct || undefined} /></Campo>
        <div className="soma"><div><span>Subtotal</span><span>{brl(sub)}</span></div><div><span>Desconto</span><span>{brl(total - sub)}</span></div><div className="total"><span>Total</span><span>{brl(total)}</span></div></div>
        {aprova && <p className="aviso laranja">Acima de {lim}%, o desconto precisa da aprovação {quem}.</p>}
        {ped && aprova && <Campo r="Motivo do desconto" erro={e.motivo_desconto}><textarea value={motivo} onChange={(x) => setMotivo(x.target.value)} maxLength={500} aria-invalid={!!e.motivo_desconto || undefined} /></Campo>}
        <Falha erro={erro} />
        <div className="acoes">{ped && <button className="b p" value="confirmar" disabled={ocupado}>{aprova ? 'Enviar para aprovação' : 'Confirmar pedido'}</button>}<button className={`b ${ped ? '' : 'p'}`} value="salvar" disabled={ocupado}>Salvar rascunho</button></div>
      </Cartao>
    </form>
  );
}
