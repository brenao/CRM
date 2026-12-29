'use client';
import { useState } from 'react';
import { useEnvio } from '@/lib/enviar';
import { PAPEL, quando } from '@/lib/formato';
import { Cartao } from '@/ui/base';
import { Acao, Campo, Dialogo, Falha } from '@/ui/form';

type Cons = { concedido: boolean; em: string; origem: string; autor: string };
type Contato = { id: string; nome: string; papel: string; email: string | null; telefone: string | null; principal: boolean; portal: boolean | null; consentimentos: Record<string, Cons> | null };
const CANAL = { email: 'E-mail', whatsapp: 'WhatsApp' };

export function Contatos({ conta, contatos, edita, libera }: { conta: string; contatos: Contato[]; edita: boolean; libera: boolean }) {
  const [alvo, setAlvo] = useState<Contato | 'novo' | null>(null);
  const { ocupado, erro, campos: e, mandar, router } = useEnvio();
  const c = alvo === 'novo' ? null : alvo;
  const salvar = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget), d = { ...Object.fromEntries(f), principal: f.has('principal') };
    if ((c ? await mandar('PUT', `/contatos/${c.id}`, d) : await mandar('POST', `/contas/${conta}/contatos`, d)).ok) { setAlvo(null); router.refresh(); }
  };
  return (
    <Cartao titulo="Contatos" sub="Só envie campanha a quem autorizou o canal." acao={edita && <button className="b p" onClick={() => setAlvo('novo')}>Novo contato</button>}>
      {contatos.length ? <ul className="lista">{contatos.map((x) => (
        <li key={x.id}>
          <div><strong>{x.nome}</strong> {x.principal && <span className="e azul">Principal</span>} {x.portal !== null && <span className={`e ${x.portal ? 'verde' : 'laranja'}`}>{x.portal ? 'Usa o portal' : 'Convidado para o portal'}</span>}<br />{PAPEL[x.papel]}{x.email && <> · <a href={`mailto:${x.email}`}>{x.email}</a></>}{x.telefone && <> · <a href={`tel:${x.telefone.replace(/[^\d+]/g, '')}`}>{x.telefone}</a></>}
            {(['email', 'whatsapp'] as const).map((k) => { const v = x.consentimentos?.[k]; return <p className="nota" key={k}>{CANAL[k]}: {v ? `${v.concedido ? 'autorizado' : 'não autorizado'} em ${quando(v.em)} (${v.origem})` : 'sem registro'}</p>; })}</div>
          {(edita || libera) && <div className="acoes">{libera && <Portal c={x} />}{edita && <><Consentir id={x.id} atual={x.consentimentos} /><button className="b" onClick={() => setAlvo(x)}>Editar</button><Acao rotulo="Remover" estilo="r" metodo="DELETE" rota={`/contatos/${x.id}`} titulo={`Remover ${x.nome}?`} explica="Nome, e-mail e telefone são apagados e não voltam. Os pedidos ligados a este contato continuam." /></>}</div>}
        </li>))}</ul> : <p className="vazio">Nenhum contato ainda.</p>}
      <Dialogo titulo={c ? 'Editar contato' : 'Novo contato'} aberto={!!alvo} fechar={() => setAlvo(null)}>
        <form onSubmit={salvar}>
          <Campo r="Nome" erro={e.nome}><input name="nome" defaultValue={c?.nome} required maxLength={120} autoFocus /></Campo>
          <Campo r="Papel" erro={e.papel}><select name="papel" defaultValue={c?.papel ?? 'compras'}>{Object.entries(PAPEL).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Campo>
          <Campo r="Telefone" erro={e.telefone}><input name="telefone" type="tel" defaultValue={c?.telefone ?? ''} maxLength={30} /></Campo>
          <Campo r="E-mail" erro={e.email}><input name="email" type="email" defaultValue={c?.email ?? ''} maxLength={200} /></Campo>
          <label className="caixa"><input type="checkbox" name="principal" defaultChecked={c?.principal} />Contato principal</label>
          <Falha erro={erro} />
          <div className="acoes"><button className="b p" disabled={ocupado}>Salvar</button><button type="button" className="b" onClick={() => setAlvo(null)}>Voltar</button></div>
        </form>
      </Dialogo>
    </Cartao>
  );
}
function Consentir({ id, atual }: { id: string; atual: Contato['consentimentos'] }) {
  const [aberto, setAberto] = useState(false), { ocupado, erro, campos: e, mandar, router } = useEnvio();
  const salvar = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.currentTarget));
    if ((await mandar('POST', `/contatos/${id}/consentimentos`, { ...f, concedido: f.concedido === 'sim' })).ok) { setAberto(false); router.refresh(); }
  };
  return <><button className="b" onClick={() => setAberto(true)}>Consentimento</button><Dialogo titulo="Registrar consentimento" aberto={aberto} fechar={() => setAberto(false)}><form onSubmit={salvar}>
    <Campo r="Canal"><select name="canal">{Object.entries(CANAL).map(([v, n]) => <option key={v} value={v}>{n}{atual?.[v] ? (atual[v].concedido ? ' (autorizado)' : ' (não autorizado)') : ''}</option>)}</select></Campo>
    <Campo r="Resposta do contato"><select name="concedido"><option value="sim">Autoriza</option><option value="nao">Não autoriza</option></select></Campo>
    <Campo r="Como foi obtida" erro={e.origem} ajuda="Por exemplo: formulário da feira, e-mail de 5 de janeiro."><input name="origem" required maxLength={200} /></Campo>
    <Falha erro={erro} /><div className="acoes"><button className="b p" disabled={ocupado}>Registrar</button><button type="button" className="b" onClick={() => setAberto(false)}>Voltar</button></div></form></Dialogo></>;
}

function Portal({ c }: { c: Contato }) {
  const [aberto, setAberto] = useState(false), [link, setLink] = useState<string | null>(null), { ocupado, erro, mandar, router } = useEnvio();
  const liberar = async () => { const r = await mandar('POST', `/contatos/${c.id}/portal`); if (r.ok) { setLink(r.dados.link ?? ''); router.refresh(); } };
  if (c.portal && link === null) return <Acao rotulo="Retirar portal" metodo="DELETE" rota={`/contatos/${c.id}/portal`} titulo={`Retirar o acesso de ${c.nome} ao portal?`} explica="A pessoa é desconectada na hora." estilo="r" />;
  return <><button className="b" onClick={() => { setLink(null); setAberto(true); }}>{c.portal === false ? 'Novo link do portal' : 'Convidar para o portal'}</button><Dialogo titulo="Acesso ao portal do cliente" aberto={aberto} fechar={() => setAberto(false)}>
    {link === null ? <><p>{c.email ? <>{c.nome} poderá ver os pedidos desta empresa e abrir reclamações, entrando com <strong>{c.email}</strong>.</> : 'Cadastre o e-mail do contato antes de liberar o portal.'}</p><Falha erro={erro} /><div className="acoes">{c.email && <button className="b p" disabled={ocupado} onClick={liberar}>Gerar link de acesso</button>}<button className="b" onClick={() => setAberto(false)}>Voltar</button></div></>
      : <><p>{link ? `Envie este link só para ${c.nome}. Ele vale uma vez.` : 'Esta pessoa já usa o portal com outra empresa. O acesso a esta foi liberado, com a mesma senha.'}</p>{link && <p className="segredo">{link}</p>}<div className="acoes"><button className="b" onClick={() => { setAberto(false); setLink(null); }}>Fechar</button></div></>}</Dialogo></>;
}
