'use client';
import { useState } from 'react';
import { useEnvio } from '@/lib/enviar';
import { hoje, paraDecimal, paraTela, TIPO } from '@/lib/formato';
import { Campo, Dialogo, Falha } from '@/ui/form';
export function Distribuir({ n }: { n: number }) {
  const { ocupado, erro, mandar, router, setErro } = useEnvio(), [r, setR] = useState<any>(null);
  return <>{n > 0 && <button className="b" disabled={ocupado} onClick={async () => { const x = await mandar('POST', '/leads/distribuir'); if (x.ok) { setR(x.dados); router.refresh(); } }}>Distribuir agora ({n})</button>}<Dialogo titulo="Leads distribuídos" aberto={!!r || !!erro} fechar={() => { setR(null); setErro(''); }}>{r ? <p>{r.distribuidos} {r.distribuidos === 1 ? 'lead foi' : 'leads foram'} para o representante do estado com menos leads abertos.{r.sem_representante > 0 && ` ${r.sem_representante} ${r.sem_representante === 1 ? 'continua' : 'continuam'} sem dono: nenhum representante atende o estado.`}</p> : <Falha erro={erro} />}<div className="acoes"><button className="b" onClick={() => { setR(null); setErro(''); }}>Fechar</button></div></Dialogo></>;
}
/** Cria cliente, contato e oportunidade de uma vez. Se o CNPJ já for cliente, só liga a ele. */
export function Converter({ l }: { l: any }) {
  const [aberto, setAberto] = useState(false), { ocupado, erro, campos: e, mandar, router } = useEnvio(), c = l.conta;
  return <><button className="b p" onClick={() => setAberto(true)}>{c ? 'Ligar ao cliente' : 'Converter em cliente'}</button><Dialogo titulo={c ? `Ligar a ${c.nome_fantasia}` : `Converter ${l.empresa}`} aberto={aberto} fechar={() => setAberto(false)}><form onSubmit={async (ev) => {
    ev.preventDefault(); const f = Object.fromEntries(new FormData(ev.currentTarget)) as Record<string, string>;
    const r = await mandar('POST', `/leads/${l.id}/converter`, { ...f, valor: paraDecimal(f.valor ?? ''), ligar: !!c }); if (r.ok) { router.push(`/funil/${r.dados.oportunidade_id}`); router.refresh(); }
  }}><p>{c ? `Este CNPJ já é cliente, em ${c.cidade}, ${c.uf}. O cadastro não será alterado. O CRM abre só a oportunidade.` : 'O CRM cria o cliente, o contato e a primeira oportunidade.'}</p>
    {!c && <><Campo r="Razão social" erro={e.razao_social}><input name="razao_social" defaultValue={l.empresa} required maxLength={200} /></Campo><Campo r="Cidade" erro={e.cidade}><input name="cidade" defaultValue={l.cidade ?? ''} required maxLength={120} /></Campo><Campo r="Tipo"><select name="tipo">{Object.entries(TIPO).map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select></Campo></>}
    <Campo r="Oportunidade" erro={e.titulo}><input name="titulo" defaultValue={`Primeira compra de ${l.empresa}`.slice(0, 140)} required minLength={3} maxLength={140} /></Campo><Campo r="Valor esperado (R$)" erro={e.valor}><input name="valor" inputMode="decimal" defaultValue={paraTela(l.volume_estimado)} required /></Campo><Campo r="Previsão de fechamento" erro={e.previsao}><input name="previsao" type="date" min={hoje()} defaultValue={hoje(30)} required /></Campo>
    <Falha erro={erro} /><div className="acoes"><button className="b p" disabled={ocupado}>{c ? 'Ligar e abrir oportunidade' : 'Converter'}</button><button type="button" className="b" onClick={() => setAberto(false)}>Voltar</button></div></form></Dialogo></>;
}
