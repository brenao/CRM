import type { Metadata } from 'next';
import Link from 'next/link';
import { api, filtros, quemSouEu } from '@/lib/api';
import { CANAL, CASO, CATEGORIA, plural } from '@/lib/formato';
import { Cartao, Filtros, Paginas, Topo } from '@/ui/base';
import { ListaCasos } from '@/ui/caso';
export const metadata: Metadata = { title: 'Reclamações' };
export default async function Casos({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const eu = await quemSouEu(), { f } = await filtros(searchParams, ['q', 'situacao', 'categoria', 'canal', 'quem', 'prazo', 'pagina']);
  const usa = { ...f, situacao: f.situacao || (f.q ? '' : 'abertos') }, r = await api(`/casos?${new URLSearchParams(Object.entries(usa).filter(([, v]) => v && v !== 'todos'))}`), n = r.numeros;
  return <><Topo titulo="Reclamações" sub="Quem vence primeiro aparece no alto.">{eu.perfil !== 'qualidade' && <Link className="b p" href="/casos/novo">Registrar reclamação</Link>}</Topo>
    <section className="numeros" aria-label="Indicadores"><Link href="/casos"><span>Abertas</span><strong>{n.abertos}</strong></Link><Link href="/casos?prazo=vencido"><span>Fora do prazo</span><strong>{n.vencidos}</strong></Link><Link href="/casos?quem=sem"><span>Sem responsável</span><strong>{n.sem_dono}</strong></Link><div><span>Críticas abertas</span><strong>{n.criticos}</strong></div></section>
    <Cartao><Filtros q={f.q} dica="Cliente, protocolo ou assunto">
      <select name="situacao" defaultValue={f.situacao || 'abertos'} aria-label="Etapa"><option value="abertos">Abertas</option><option value="todos">Todas</option>{Object.entries(CASO).map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select>
      <select name="categoria" defaultValue={f.categoria} aria-label="Assunto"><option value="">Todos os assuntos</option>{Object.entries(CATEGORIA).map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select>
      <select name="canal" defaultValue={f.canal} aria-label="Canal"><option value="">Todos os canais</option>{Object.entries(CANAL).map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select>
      <select name="prazo" defaultValue={f.prazo} aria-label="Prazo"><option value="">Qualquer prazo</option><option value="vencido">Fora do prazo</option><option value="hoje">Vence hoje</option></select>
      {eu.perfil === 'atendimento' && <select name="quem" defaultValue={f.quem} aria-label="Responsável"><option value="">Toda a equipe</option><option value="meus">Comigo</option><option value="sem">Sem responsável</option></select>}
    </Filtros><p className="nota">{plural(r.total, 'reclamação', 'reclamações')}</p><ListaCasos itens={r.itens} vazio="Nenhuma reclamação com estes filtros." /><Paginas total={r.total} porPagina={r.por_pagina} pagina={Number(f.pagina) || 1} filtros={f} /></Cartao></>;
}
