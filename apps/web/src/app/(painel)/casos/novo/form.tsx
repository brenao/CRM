'use client';
import { useState } from 'react';
import { enviarArquivos } from '@/lib/foto';
import { useEnvio } from '@/lib/enviar';
import { CANAL, CATEGORIA, GRAVIDADE, paraDecimal, UFS } from '@/lib/formato';
import { ACEITA } from '@/ui/anexos';
import { Cartao } from '@/ui/base';
import { type Cliente, EscolheCliente } from '@/ui/cliente';
import { Campo, Falha } from '@/ui/form';
import { EscolheReclamado, type Reclamado } from '@/ui/reclamado';

export function NovoCaso({ atende, subs, cliente, pedido }: { atende: boolean; subs: { id: string; categoria_id: string; nome: string }[]; cliente: Cliente | null; pedido: string }) {
  const { ocupado, erro, campos: e, mandar, router, setErro, setCampos } = useEnvio(), [cli, setCli] = useState(cliente), [quem, setQuem] = useState('cliente'), [cat, setCat] = useState('qualidade'), [chave] = useState(() => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : undefined));
  const [rec, setRec] = useState<Reclamado>({ pedido_id: pedido, pedido_item_id: '', lote_id: '' }), consumidor = quem === 'consumidor';
  const salvar = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget), t = (n: string) => String(f.get(n) ?? '');
    if (quem === 'cliente' && !cli) { setCampos({ conta_id: 'Escolha o cliente na lista.' }); return setErro('Confira os campos destacados.'); }
    const r = await mandar('POST', '/casos', { canal: atende ? t('canal') : 'representante', protocolo_externo: t('protocolo_externo'), conta_id: quem === 'cliente' ? cli!.id : null, ...(quem === 'cliente' ? rec : {}), consumidor: consumidor ? { nome: t('nome'), email: t('email'), telefone: t('telefone'), cidade: t('cidade'), uf: t('uf') } : null,
      categoria_id: cat, subcategoria_id: t('subcategoria_id'), gravidade: t('gravidade'), quantidade_afetada: paraDecimal(t('quantidade_afetada')), titulo: t('titulo'), descricao: t('descricao'), chave });
    if (!r.ok) { if (r.status === 409 && r.dados?.caso) router.push(`/casos/${r.dados.caso}`); return; }
    const falhas = await enviarArquivos(`/casos/${r.dados.id}/anexos`, f.getAll('fotos').filter((x): x is File => x instanceof File && x.size > 0));
    router.push(`/casos/${r.dados.id}${falhas.length ? `?falha=${encodeURIComponent(falhas.join(' ').slice(0, 200))}` : ''}`); router.refresh();
  };
  return <form className="pilha" onSubmit={salvar}>
    <Cartao titulo="Quem reclamou"><div className="grade">
      {atende && <><Campo r="Por onde chegou"><select name="canal" defaultValue="telefone">{Object.entries(CANAL).filter(([v]) => !['portal', 'interno'].includes(v)).map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select></Campo><Campo r="Protocolo do outro canal (opcional)" erro={e.protocolo_externo} ajuda="Evita registrar a mesma reclamação duas vezes."><input name="protocolo_externo" maxLength={80} /></Campo>
        <Campo r="Reclamante"><select value={quem} onChange={(x) => setQuem(x.target.value)}><option value="cliente">Cliente da carteira</option><option value="consumidor">Consumidor final</option><option value="depois">Identificar depois</option></select></Campo></>}
      {quem === 'cliente' && <div className="campo larga"><span>Cliente</span><EscolheCliente rotulo="Cliente" rota={atende ? '/casos/identificar' : undefined} valor={cli} mudar={(c) => { setCli(c); setRec({ pedido_id: '', pedido_item_id: '', lote_id: '' }); }} invalido={!!e.conta_id} />{e.conta_id ? <span className="erro" role="alert">{e.conta_id}</span> : atende && <small>Também busca por número do pedido ou da nota.</small>}</div>}
      {consumidor && <><Campo r="Nome" erro={e['consumidor.nome']}><input name="nome" required maxLength={120} /></Campo><Campo r="Telefone (opcional)"><input name="telefone" type="tel" maxLength={30} /></Campo><Campo r="E-mail (opcional)" erro={e['consumidor.email']}><input name="email" type="email" maxLength={200} /></Campo><Campo r="Cidade (opcional)"><input name="cidade" maxLength={120} /></Campo><Campo r="Estado (opcional)"><select name="uf" defaultValue=""><option value="">Não informado</option>{UFS.map((u) => <option key={u}>{u}</option>)}</select></Campo></>}
    </div></Cartao>
    <Cartao titulo="O que aconteceu"><div className="grade">
      <Campo r="Assunto" erro={e.categoria_id}><select value={cat} onChange={(x) => setCat(x.target.value)}>{Object.entries(CATEGORIA).map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select></Campo>
      <Campo r="Problema (opcional)" erro={e.subcategoria_id}><select name="subcategoria_id" key={cat} defaultValue=""><option value="">Definir depois</option>{subs.filter((s) => s.categoria_id === cat).map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}</select></Campo>
      <Campo r="Gravidade" ajuda="Crítica: cliente parado ou risco de perder a conta."><select name="gravidade" defaultValue="media">{Object.entries(GRAVIDADE).map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select></Campo>
      {quem === 'cliente' && cli && <><EscolheReclamado conta={cli.id} valor={rec} mudar={setRec} erros={e} /><Campo r="Quantidade afetada (opcional)" erro={e.quantidade_afetada}><input name="quantidade_afetada" inputMode="decimal" /></Campo></>}
      <Campo r="Resumo" erro={e.titulo} larga><input name="titulo" required minLength={3} maxLength={140} placeholder="Por exemplo: tecido com diferença de cor entre rolos" /></Campo>
      <Campo r="Detalhes" erro={e.descricao} larga><textarea name="descricao" required minLength={3} maxLength={5000} rows={5} /></Campo>
      <Campo r="Fotos, PDF ou áudio (opcional)" ajuda="No celular, dá para tirar a foto na hora." larga><input name="fotos" type="file" multiple accept={ACEITA} /></Campo>
    </div><Falha erro={erro} /><div className="acoes"><button className="b p" disabled={ocupado}>{ocupado ? 'Registrando...' : 'Registrar'}</button></div></Cartao></form>;
}
