import Link from 'next/link';
import { mes, reais } from '@/lib/formato';

/** Barras horizontais de uma medida só. O valor vai escrito, então a cor não carrega informação. */
export function Barras({ itens, rotulo }: { itens: { chave: string; nome: string; valor: number; texto?: string; nota?: string; href?: string }[]; rotulo: string }) {
  const teto = Math.max(1, ...itens.map((i) => i.valor));
  return <ul className="barras" aria-label={rotulo}>{itens.map((i) => <li key={i.chave}><div>{i.href ? <Link href={i.href}>{i.nome}</Link> : <span>{i.nome}</span>}<strong>{i.texto ?? reais(i.valor)}</strong></div>
    <svg aria-hidden width="100%" height="8"><rect className="trilho" width="100%" height="8" rx="4" />{i.valor > 0 && <rect className="barra" width={`${Math.max(1, (i.valor / teto) * 100)}%`} height="8" rx="4" />}</svg>{i.nota && <small>{i.nota}</small>}</li>)}</ul>;
}

/** 24 meses de compras: os 12 mais antigos em tom claro. Cada coluna mostra o valor ao passar o mouse, e a tabela traz todos. */
export function Meses({ meses }: { meses: { mes: string; total: string }[] }) {
  const teto = Math.max(1, ...meses.map((m) => Number(m.total))), L = 30, A = 130;
  const soma = (l: typeof meses) => l.reduce((s, m) => s + Number(m.total), 0);
  return <figure className="meses">
    <figcaption><span><i className="claro" />12 meses anteriores: {reais(soma(meses.slice(0, 12)))}</span><span><i />Últimos 12 meses: {reais(soma(meses.slice(12)))}</span></figcaption>
    <svg viewBox={`0 0 ${L * 24} ${A + 26}`} role="img" aria-label="Compras por mês nos últimos 24 meses">
      <line x1="0" x2={L * 24} y1={A + 0.5} y2={A + 0.5} className="base" />
      {meses.map((m, i) => { const h = Number(m.total) > 0 ? Math.max(3, (Number(m.total) / teto) * (A - 8)) : 0; return <g key={m.mes} className="coluna"><rect x={i * L} y="0" width={L} height={A} className="alvo" />{h > 0 && <path d={`M${i * L + 4} ${A}v${-(h - 3)}q0 -3 3 -3h${L - 14}q3 0 3 3v${h - 3}z`} className={i < 12 ? 'claro' : ''} />}{i % 3 === 0 && <text x={i * L + 4} y={A + 18}>{mes(m.mes)}</text>}<title>{`${mes(m.mes)}: ${reais(m.total)}`}</title></g>; })}
    </svg>
    <details><summary>Ver em tabela</summary><table><thead><tr><th>Mês</th><th className="n">Compras</th></tr></thead><tbody>{[...meses].reverse().map((m) => <tr key={m.mes}><td>{mes(m.mes)}</td><td className="n">{reais(m.total)}</td></tr>)}</tbody></table></details>
  </figure>;
}
