'use client';
import { useState } from 'react';
import { enviar } from '@/lib/enviar';
import { Campo, Falha } from '@/ui/form';
export function Entrar() {
  const [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false);
  return <section className="cartao"><p className="logo">Rosset <span>Portal do cliente</span></p><h1>Entrar</h1><form className="pilha" onSubmit={async (e) => {
    e.preventDefault(); const f = new FormData(e.currentTarget); setOcupado(true); setErro('');
    const r = await enviar('POST', '/portal/auth/sign-in/email', { email: String(f.get('email')).trim(), password: f.get('senha') }); setOcupado(false);
    if (r.ok) return location.assign('/portal');
    setErro(r.status === 0 ? r.erro : r.status === 429 ? 'Muitas tentativas. Aguarde 15 minutos e tente de novo.' : 'E-mail ou senha incorretos.');
  }}><Campo r="E-mail"><input name="email" type="email" autoComplete="username" required autoFocus /></Campo><Campo r="Senha"><input name="senha" type="password" autoComplete="current-password" required /></Campo><Falha erro={erro} /><button className="b p" disabled={ocupado}>Entrar</button></form><p className="nota">Esqueceu a senha ou ainda não tem acesso? Fale com seu representante Rosset.</p></section>;
}
