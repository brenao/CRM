'use client';
import { useState } from 'react';
import { useEnvio } from '@/lib/enviar';
import { hoje, paraDecimal } from '@/lib/formato';
import { Cartao } from '@/ui/base';
import { type Cliente, EscolheCliente } from '@/ui/cliente';
import { Campo, Falha } from '@/ui/form';
export function Nova({ cliente }: { cliente: Cliente | null }) {
  const [cli, setCli] = useState(cliente), { ocupado, erro, campos: e, mandar, router, setErro, setCampos } = useEnvio();
  return <Cartao><form className="pilha" onSubmit={async (ev) => {
    ev.preventDefault(); if (!cli) { setCampos({ conta_id: 'Escolha o cliente na lista.' }); return setErro('Confira os campos destacados.'); }
    const f = Object.fromEntries(new FormData(ev.currentTarget)) as Record<string, string>, r = await mandar('POST', '/oportunidades', { ...f, valor: paraDecimal(f.valor ?? ''), conta_id: cli.id });
    if (r.ok) { router.push(`/funil/${r.dados.id}`); router.refresh(); }
  }}><div className="grade"><div className="campo larga"><span>Cliente</span><EscolheCliente rotulo="Cliente" valor={cli} mudar={setCli} invalido={!!e.conta_id} />{e.conta_id && <span className="erro" role="alert">{e.conta_id}</span>}</div>
    <Campo r="O que o cliente precisa" erro={e.titulo} larga><input name="titulo" required minLength={3} maxLength={140} placeholder="Por exemplo: malha para a linha fitness" /></Campo><Campo r="Valor esperado (R$)" erro={e.valor}><input name="valor" inputMode="decimal" required /></Campo><Campo r="Previsão de fechamento" erro={e.previsao}><input name="previsao" type="date" min={hoje()} defaultValue={hoje(30)} required /></Campo><Campo r="Coleção (opcional)" erro={e.colecao}><input name="colecao" maxLength={80} /></Campo><Campo r="Concorrente (opcional)" erro={e.concorrente}><input name="concorrente" maxLength={120} /></Campo></div>
    <Falha erro={erro} /><div className="acoes"><button className="b p" disabled={ocupado}>Criar oportunidade</button></div></form></Cartao>;
}
