'use client';
export default function Erro({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <div className="fora"><section className="cartao"><h1>Algo deu errado</h1><p>Tente de novo em instantes. Se continuar, informe o código {error.digest ?? 'desta tela'} ao administrador.</p><button className="b p" onClick={reset}>Tentar de novo</button></section></div>;
}
