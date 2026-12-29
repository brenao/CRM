import Link from 'next/link';
export default function NaoEncontrado() {
  return <div className="fora"><section className="cartao"><h1>Não encontramos esta página</h1><p>O registro não existe ou não faz parte do seu acesso.</p><Link className="b p" href="/">Ir para o início</Link></section></div>;
}
