import Link from 'next/link';
import { api } from '@/lib/api';
import { data } from '@/lib/formato';
import { Cartao, Topo } from '@/ui/base';
import { EtapaCaso } from '@/ui/caso';
export default async function Inicio() {
  const [eu, casos] = await Promise.all([api('/portal/eu'), api<any[]>('/portal/casos')]), espera = casos.filter((c) => c.espera_voce).length;
  return <><Topo titulo="Suas reclamações" sub={eu.contas.map((c: any) => `${c.nome}, atendida por ${c.representante}`).join(' · ')}><Link className="b p" href="/portal/reclamacoes/nova">Abrir reclamação</Link></Topo>
    {espera > 0 && <p className="aviso laranja">{espera === 1 ? 'Uma reclamação espera' : `${espera} reclamações esperam`} sua resposta.</p>}
    <Cartao>{casos.length ? <ul className="lista">{casos.map((c) => <li key={c.id}><div><Link href={`/portal/reclamacoes/${c.id}`}>{c.titulo}</Link><br /><span className="nota">{c.protocolo} · aberta em {data(c.criado_em)}{eu.contas.length > 1 && ` · ${c.cliente}`}</span></div>{c.espera_voce ? <span className="e laranja">Espera sua resposta</span> : <EtapaCaso s={c.situacao} />}</li>)}</ul> : <p className="vazio">Nenhuma reclamação aberta. Se algo não saiu como esperado, conte para nós.</p>}</Cartao></>;
}
