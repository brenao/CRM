'use client';
import { useState } from 'react';
import { enviar, useEnvio } from '@/lib/enviar';
import { CATEGORIA, GRAVIDADE, paraDecimal, paraTela } from '@/lib/formato';
import { type Cliente, EscolheCliente } from '@/ui/cliente';
import { Acao, Campo, Dialogo, Falha } from '@/ui/form';
import { EscolheReclamado, type Reclamado } from '@/ui/reclamado';

export function Triar({ c, op }: { c: any; op: any }) {
  const [aberto, setAberto] = useState(false), { ocupado, erro, campos: e, mandar, router } = useEnvio(), [cat, setCat] = useState(c.categoria_id ?? '');
  const [cli, setCli] = useState<Cliente | null>(c.conta_id ? { id: c.conta_id, nome_fantasia: c.cliente, cidade: c.cidade, uf: c.uf } : null), [rec, setRec] = useState<Reclamado>({ pedido_id: c.pedido_id ?? '', pedido_item_id: c.pedido_item_id ?? '', lote_id: c.lote_id ?? '' });
  const salvar = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.currentTarget)) as Record<string, string>;
    const r = await mandar('PATCH', `/casos/${c.id}/triagem`, { ...f, quantidade_afetada: paraDecimal(f.quantidade_afetada ?? ''), categoria_id: cat, conta_id: cli?.id ?? null, contato_id: cli?.id === c.conta_id ? c.contato_id : null, ...(cli ? rec : { pedido_id: null, pedido_item_id: null, lote_id: null }), versao: c.versao });
    if (r.ok) { setAberto(false); router.refresh(); }
  };
  return <><button className={`b ${c.subcategoria_id ? '' : 'p'}`} onClick={() => setAberto(true)}>{c.subcategoria_id ? 'Editar triagem' : 'Fazer triagem'}</button><Dialogo titulo="Triagem" aberto={aberto} fechar={() => setAberto(false)} grande><form onSubmit={salvar}><div className="grade">
    <Campo r="Resumo" erro={e.titulo} larga><input name="titulo" defaultValue={c.titulo} required maxLength={140} /></Campo>
    {!c.consumidor_id && <div className="campo larga"><span>Cliente</span><EscolheCliente rotulo="Cliente" rota="/casos/identificar" valor={cli} mudar={(x) => { setCli(x); setRec({ pedido_id: '', pedido_item_id: '', lote_id: '' }); }} /></div>}
    <Campo r="Assunto" erro={e.categoria_id}><select value={cat} onChange={(x) => setCat(x.target.value)} required><option value="" disabled>Escolha</option>{Object.entries(CATEGORIA).map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select></Campo>
    <Campo r="Problema" erro={e.subcategoria_id}><select name="subcategoria_id" key={cat} defaultValue={cat === c.categoria_id ? c.subcategoria_id ?? '' : ''} required><option value="" disabled>Escolha</option>{op.subcategorias.filter((s: any) => s.categoria_id === cat && (s.ativa || s.id === c.subcategoria_id)).map((s: any) => <option key={s.id} value={s.id}>{s.nome}</option>)}</select></Campo>
    <Campo r="Gravidade" erro={e.gravidade}><select name="gravidade" defaultValue={c.gravidade ?? 'media'}>{Object.entries(GRAVIDADE).map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select></Campo>
    {cli && <EscolheReclamado conta={cli.id} valor={rec} mudar={setRec} erros={e} obrigatorio={['qualidade', 'entrega'].includes(cat)} />}
    <Campo r="Quantidade afetada" erro={e.quantidade_afetada}><input name="quantidade_afetada" inputMode="decimal" defaultValue={paraTela(c.quantidade_afetada)} /></Campo>
    <Campo r="Responsável" erro={e.responsavel_id}><select name="responsavel_id" defaultValue={c.responsavel_id ?? ''}><option value="">Sem responsável</option>{op.equipe.map((x: any) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></Campo>
  </div><Falha erro={erro} /><div className="acoes"><button className="b p" disabled={ocupado}>Salvar triagem</button><button type="button" className="b" onClick={() => setAberto(false)}>Voltar</button></div></form></Dialogo></>;
}

export function Escrever({ id, responde, ra, sugestao }: { id: string; responde: boolean; ra: boolean; sugestao: string }) {
  const [tipo, setTipo] = useState(responde ? (ra ? 'publicar' : 'resposta') : 'comentario'), [texto, setTexto] = useState(''), [certeza, setCerteza] = useState(false), { ocupado, erro, campos: e, mandar, router } = useEnvio();
  const mandarTexto = async () => {
    const r = tipo === 'publicar' ? await mandar('POST', `/casos/${id}/publicar`, { texto }) : await mandar('POST', `/casos/${id}/mensagens`, { texto, tipo });
    if (r.ok) { setTexto(''); setCerteza(false); router.refresh(); }
  };
  const nomes = { resposta: 'Responder', publicar: 'Publicar no Reclame Aqui', comentario: 'Comentar', cliente: 'Registrar' } as Record<string, string>;
  return <form className="pilha" onSubmit={(ev) => { ev.preventDefault(); if (tipo === 'publicar' && !certeza) return setCerteza(true); void mandarTexto(); }}>
    {responde && <Campo r="O que vai escrever"><select value={tipo} onChange={(x) => { setTipo(x.target.value); setCerteza(false); }}>{ra ? <option value="publicar">Resposta pública no Reclame Aqui</option> : <option value="resposta">Resposta ao cliente (portal e e-mail)</option>}<option value="cliente">O que o cliente disse por telefone ou WhatsApp</option><option value="comentario">Comentário interno</option></select></Campo>}
    <Campo r={tipo === 'comentario' ? 'Comentário interno' : 'Texto'} erro={e.texto}><textarea value={texto} onChange={(x) => { setTexto(x.target.value); setCerteza(false); }} required minLength={tipo === 'publicar' ? 10 : 2} maxLength={5000} rows={4} /></Campo>
    {sugestao && !texto && ['resposta', 'publicar'].includes(tipo) && <button type="button" className="link" onClick={() => setTexto(sugestao)}>Usar a resposta da solução proposta</button>}
    {certeza && <p className="aviso laranja" role="alert">Este texto ficará público na internet e não pode ser apagado pelo CRM. Confira se não há nome completo, telefone ou dados do pedido.</p>}
    <Falha erro={erro} /><div className="acoes"><button className="b p" disabled={ocupado}>{certeza ? 'Confirmar publicação' : nomes[tipo]}</button>{certeza && <button type="button" className="b" onClick={() => setCerteza(false)}>Revisar</button>}</div></form>;
}

/** Dado pessoal fica escondido até alguém pedir, e cada consulta vai para a auditoria. */
export function Consumidor({ id, consumidor }: { id: string; consumidor: boolean }) {
  const [d, setD] = useState<any>(null), [erro, setErro] = useState('');
  if (!d) return <><button className="link" onClick={async () => { const r = await enviar('GET', `/casos/${id}/${consumidor ? 'consumidor' : 'remetente'}`); r.ok ? setD(r.dados) : setErro(r.status === 404 ? 'Sem remetente registrado.' : r.erro); }}>{consumidor ? 'Ver dados do consumidor' : 'Ver quem enviou o e-mail'}</button><p className="nota">A consulta fica registrada.</p><Falha erro={erro} /></>;
  return <div><strong>{d.nome}</strong><p className="nota">{[d.telefone, d.email ?? d.de, d.cidade && `${d.cidade}, ${d.uf ?? ''}`].filter(Boolean).join(' · ')}</p>{consumidor && !d.anonimizado_em && <Acao rotulo="Apagar dados pessoais" estilo="r" rota={`/casos/${id}/consumidor/anonimizar`} titulo="Apagar os dados deste consumidor?" explica="Nome, telefone e e-mail são apagados e não voltam. A reclamação continua." />}</div>;
}
