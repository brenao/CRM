import type { Metadata } from 'next';
import Link from 'next/link';
import { api, quemSouEu } from '@/lib/api';
import { cnpj, data, DESCARTE, LEAD, ORIGEM, quando, reais, SEGMENTO } from '@/lib/formato';
import { Cartao, Dado, Topo } from '@/ui/base';
import { Acao } from '@/ui/form';
import { BotaoForm } from '@/ui/formulario';
import { Converter } from '../acoes';
import { camposLead } from '../campos';
import { EtapaLead } from '../etapa';
export const metadata: Metadata = { title: 'Lead' };
export default async function Lead({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, eu = await quemSouEu(), l = await api(`/leads/${id}`), s = l.situacao as string, chefia = eu.perfil !== 'representante', aberto = !['convertido', 'desqualificado'].includes(s);
  const reps = chefia && aberto ? (await api('/equipe')).representantes.filter((r: any) => r.ativo) : [];
  return <><Topo titulo={l.empresa} voltar={['/leads', 'Leads']} sub={<>{[l.cidade, l.uf].filter(Boolean).join(', ')} · {ORIGEM[l.origem]} · <EtapaLead s={s} /></>}>
      {aberto && <BotaoForm rotulo="Editar" titulo="Editar lead" rota={`/leads/${id}`} metodo="PUT" corpo={{ versao: l.versao }} campos={camposLead(l)} />}
      {chefia && aberto && <BotaoForm rotulo={l.representante_id ? 'Trocar representante' : 'Distribuir'} estilo={l.representante_id ? '' : 'p'} titulo="Quem vai atender" explica={l.sugestao ? `Sugestão para ${l.uf}: ${l.sugestao.nome}, com menos leads abertos.` : `Nenhum representante atende ${l.uf}.`} rota={`/leads/${id}/distribuir`} campos={[{ n: 'representante_id', r: 'Representante', tipo: 'escolha', opcoes: reps.map((r: any) => [r.id, r.nome]), valor: l.representante_id ?? l.sugestao?.id }]} />}
      {aberto && <BotaoForm rotulo="Desqualificar" estilo="r" titulo="Desqualificar lead" rota={`/leads/${id}/etapa`} corpo={{ para: 'desqualificado' }} campos={[{ n: 'motivo', r: 'Motivo', tipo: 'escolha', opcoes: Object.entries(DESCARTE) }, { n: 'nota', r: 'Detalhe', tipo: 'area', livre: true, max: 1000 }]} confirmar="Desqualificar" />}
      {s === 'novo' && l.representante_id && <Acao rotulo="Registrar contato" estilo="p" rota={`/leads/${id}/etapa`} corpo={{ para: 'em_contato' }} titulo="Primeiro contato" motivo="O que foi conversado" campo="nota" />}
      {s === 'em_contato' && <Acao rotulo="Qualificar" estilo="p" rota={`/leads/${id}/etapa`} corpo={{ para: 'qualificado' }} titulo="Qualificar este lead?" explica={!l.segmento || !l.volume_estimado ? 'Antes, edite o lead e informe segmento e volume estimado.' : 'O próximo passo é converter em cliente.'} />}
      {s === 'qualificado' && l.cnpj && !l.de_outro && <Converter l={l} />}{s === 'desqualificado' && <Acao rotulo="Reabrir" rota={`/leads/${id}/etapa`} corpo={{ para: 'em_contato' }} titulo="Reabrir o lead?" motivo="Por que voltou" campo="nota" />}
    </Topo>
    {s === 'convertido' && <p className="aviso verde"><span>Virou cliente em {data(l.convertido_em)}. {l.conta_id && <Link href={`/clientes/${l.conta_id}`}>Ver cliente</Link>}{l.oportunidade && <> · <Link href={`/funil/${l.oportunidade.id}`}>Ver oportunidade {l.oportunidade.numero}</Link></>}</span></p>}
    {s === 'desqualificado' && <p className="aviso">Desqualificado: {DESCARTE[l.motivo]}</p>}
    {aberto && l.conta && <p className="aviso laranja"><span>Este CNPJ já é o cliente <Link href={`/clientes/${l.conta.id}`}>{l.conta.nome_fantasia}</Link>, de {l.conta.representante}. Ao qualificar, você pode ligar o lead a ele.</span></p>}
    {aberto && l.de_outro && <p className="aviso laranja">Este CNPJ já é cliente de outra carteira. Fale com a gerência antes de seguir.</p>}
    {s === 'qualificado' && !l.cnpj && <p className="aviso laranja">Informe o CNPJ em Editar para converter.</p>}
    <div className="duas"><div className="pilha"><Cartao titulo="Dados"><dl className="dados"><Dado r="Contato">{l.contato}</Dado><Dado r="Telefone">{l.telefone && <a href={`tel:${l.telefone.replace(/[^\d+]/g, '')}`}>{l.telefone}</a>}</Dado><Dado r="E-mail">{l.email && <a href={`mailto:${l.email}`}>{l.email}</a>}</Dado><Dado r="CNPJ">{l.cnpj && cnpj(l.cnpj)}</Dado><Dado r="Segmento">{SEGMENTO[l.segmento]}</Dado><Dado r="Volume estimado por ano">{l.volume_estimado && reais(l.volume_estimado)}</Dado><Dado r="Tecidos de interesse">{l.tecido}</Dado><Dado r="Representante">{l.representante ?? 'Sem representante'}</Dado><Dado r="Região">{l.regiao}</Dado></dl>{l.mensagem && <div><h3>Mensagem</h3><p className="texto">{l.mensagem}</p></div>}</Cartao></div>
      <Cartao titulo="Histórico" acao={<BotaoForm rotulo="Anotar" rota={`/leads/${id}/notas`} campos={[{ n: 'texto', r: 'Anotação', tipo: 'area', max: 1000 }]} />}><ol className="linha-tempo">{l.eventos.map((e: any, i: number) => <li key={i}><strong>{e.para ? LEAD[e.para] : 'Anotação'}</strong>{e.texto && <span>: {e.texto}</span>}<small>{quando(e.em)}, {e.autor ?? (l.origem === 'site' ? 'Site' : 'CRM')}</small></li>)}</ol></Cartao></div></>;
}
