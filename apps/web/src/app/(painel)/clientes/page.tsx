import type { Metadata } from 'next';
import Link from 'next/link';
import { api, filtros, quemSouEu } from '@/lib/api';
import { cnpj, data, plural, SEGMENTO, UFS } from '@/lib/formato';
import { Cartao, Filtros, Paginas, Topo } from '@/ui/base';
export const metadata: Metadata = { title: 'Clientes' };

export default async function Clientes({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const eu = await quemSouEu(), { f, q } = await filtros(searchParams, ['q', 'uf', 'segmento', 'situacao', 'representante', 'pagina']);
  const r = await api(`/contas${q}`), venda = ['representante', 'gerente', 'diretora'].includes(eu.perfil);
  return (
    <>
      <Topo titulo={eu.perfil === 'representante' ? 'Minha carteira' : 'Clientes'} sub={plural(r.total, 'cliente', 'clientes')}>{venda && <Link className="b p" href="/clientes/novo">Novo cliente</Link>}</Topo>
      <Cartao>
        <Filtros q={f.q} dica="Nome, cidade ou CNPJ">
          <select name="uf" defaultValue={f.uf} aria-label="Estado"><option value="">Todos os estados</option>{UFS.map((u) => <option key={u}>{u}</option>)}</select>
          <select name="segmento" defaultValue={f.segmento} aria-label="Segmento"><option value="">Todos os segmentos</option>{Object.entries(SEGMENTO).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>
          <select name="situacao" defaultValue={f.situacao || 'ativa'} aria-label="Situação"><option value="ativa">Ativos</option><option value="inativa">Inativos</option></select>
          {f.representante && <input type="hidden" name="representante" value={f.representante} />}
        </Filtros>
        {r.itens.length ? <div className="rolagem"><table className="cel"><thead><tr><th>Cliente</th><th>CNPJ</th><th>Cidade</th><th>Segmento</th>{eu.perfil !== 'representante' && <th>Representante</th>}<th>Último pedido</th></tr></thead>
          <tbody>{r.itens.map((c: any) => <tr key={c.id}><td><Link href={`/clientes/${c.id}`}>{c.nome_fantasia}</Link>{c.critico && <> <span className="e verm">Reclamação crítica</span></>}<small>{c.razao_social}</small></td><td data-r="CNPJ">{cnpj(c.cnpj)}</td><td data-r="Cidade">{c.cidade}, {c.uf}</td><td data-r="Segmento">{c.segmentos.map((s: string) => SEGMENTO[s]).join(', ')}</td>{eu.perfil !== 'representante' && <td data-r="Representante"><span>{c.representante}<small>{c.regiao}</small></span></td>}<td data-r="Último pedido">{data(c.ultimo_pedido) || 'Sem pedidos'}</td></tr>)}</tbody></table></div> : <p className="vazio">Nenhum cliente encontrado. {venda && !q && <Link href="/clientes/novo">Cadastre o primeiro.</Link>}</p>}
        <Paginas total={r.total} porPagina={r.por_pagina} pagina={Number(f.pagina) || 1} filtros={f} />
      </Cartao>
    </>
  );
}
