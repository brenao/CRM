'use client';
import { useState } from 'react';
import { useEnvio } from '@/lib/enviar';
import { paraDecimal, paraTela } from '@/lib/formato';
import { Cartao } from '@/ui/base';
import { Campo, Falha } from '@/ui/form';

export function FormConfig({ c }: { c: any }) {
  const { ocupado, erro, campos: e, mandar, router } = useEnvio(), [ok, setOk] = useState(false);
  const salvar = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault(); setOk(false);
    const f = new FormData(ev.currentTarget), n = (k: string) => paraDecimal(String(f.get(k)));
    const r = await mandar('PATCH', '/configuracao', { limite_representante: n('limite_representante'), limite_gerente: n('limite_gerente'), tolerancia_entrega_pct: n('tolerancia_entrega_pct'), dias_validade_proposta: f.get('dias_validade_proposta'), uf_em_uma_regiao: f.has('uf_em_uma_regiao'), representante_uma_regiao: f.has('representante_uma_regiao') });
    if (r.ok) { setOk(true); router.refresh(); }
  };
  return <Cartao titulo="Regras comerciais" sub="Valem para os próximos pedidos."><form className="pilha" onSubmit={salvar} onChange={() => setOk(false)}>
    <div className="grade">
      <Campo r="Desconto do representante (%)" erro={e.limite_representante} ajuda="Até aqui, o pedido é confirmado na hora."><input name="limite_representante" inputMode="decimal" defaultValue={paraTela(c.limite_representante)} required /></Campo>
      <Campo r="Desconto do gerente (%)" erro={e.limite_gerente} ajuda="Acima disso, só a diretora aprova."><input name="limite_gerente" inputMode="decimal" defaultValue={paraTela(c.limite_gerente)} required /></Campo>
      <Campo r="Tolerância na entrega (%)" erro={e.tolerancia_entrega_pct} ajuda="Quanto a entrega pode passar do pedido."><input name="tolerancia_entrega_pct" inputMode="decimal" defaultValue={paraTela(c.tolerancia_entrega_pct)} required /></Campo>
      <Campo r="Validade da proposta (dias)" erro={e.dias_validade_proposta}><input name="dias_validade_proposta" type="number" min={1} max={180} defaultValue={c.dias_validade_proposta} required /></Campo>
    </div>
    <label className="caixa"><input type="checkbox" name="uf_em_uma_regiao" defaultChecked={c.uf_em_uma_regiao} />Cada estado pertence a uma só região</label>
    <label className="caixa"><input type="checkbox" name="representante_uma_regiao" defaultChecked={c.representante_uma_regiao} />Cada representante responde a um só gerente</label>
    <Falha erro={erro} />{ok && <p className="aviso verde" role="status">Regras salvas.</p>}
    <div className="acoes"><button className="b p" disabled={ocupado}>Salvar regras</button></div></form></Cartao>;
}
export function NovaCondicao() {
  const { ocupado, erro, campos: e, mandar, router } = useEnvio();
  return <form className="pilha" onSubmit={async (ev) => { ev.preventDefault(); const f = ev.currentTarget; if ((await mandar('POST', '/condicoes', { nome: new FormData(f).get('nome') })).ok) { f.reset(); router.refresh(); } }}><Campo r="Nova condição" erro={e.nome}><input name="nome" placeholder="Por exemplo: 45 dias" required maxLength={80} /></Campo><Falha erro={erro} /><div className="acoes"><button className="b" disabled={ocupado}>Adicionar</button></div></form>;
}
