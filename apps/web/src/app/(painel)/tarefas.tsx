import Link from 'next/link';
import { data } from '@/lib/formato';
import { Acao } from '@/ui/form';
export function Tarefas({ itens, comCliente }: { itens: any[]; comCliente?: boolean }) {
  return itens.length ? <ul className="lista">{itens.map((t) => <li key={t.id}><div>{comCliente && t.conta_id ? <Link href={`/clientes/${t.conta_id}?aba=perdas`}>{t.titulo}</Link> : <strong>{t.titulo}</strong>}<br /><span className="nota">{t.atrasada ? <span className="e verm">Venceu em {data(t.vence_em)}</span> : `até ${data(t.vence_em)}`}{!t.minha && ` · ${t.responsavel}`}</span></div>{t.minha && <Acao rotulo="Concluir" rota={`/tarefas/${t.id}/concluir`} titulo={t.titulo} motivo="Qual foi o resultado?" campo="resultado" />}</li>)}</ul> : <p className="vazio">Nenhuma ação pendente.</p>;
}
