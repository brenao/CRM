'use client';
import { useState } from 'react';
import { enviar } from '@/lib/enviar';
import { Campo, Falha } from '@/ui/form';

export function Entrar() {
  const [etapa, setEtapa] = useState<'senha' | 'codigo' | 'reserva'>('senha'), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false);
  const ir = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setOcupado(true); setErro('');
    const r = etapa === 'senha' ? await enviar('POST', '/auth/sign-in/email', { email: f.email.trim(), password: f.senha })
      : etapa === 'codigo' ? await enviar('POST', '/auth/two-factor/verify-totp', { code: f.codigo.replace(/\s/g, '') })
      : await enviar('POST', '/auth/two-factor/verify-backup-code', { code: f.codigo.trim() });
    setOcupado(false);
    if (r.ok && r.dados?.twoFactorRedirect) return setEtapa('codigo');
    if (r.ok) return location.assign('/');
    if (r.status === 0) return setErro(r.erro);
    if (r.status === 429) return setErro('Muitas tentativas. Aguarde 15 minutos e tente de novo.');
    if (r.dados?.code === 'INVALID_TWO_FACTOR_COOKIE' || r.dados?.code === 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE') { setEtapa('senha'); return setErro('O tempo do código acabou. Entre com a senha de novo.'); }
    setErro(etapa === 'senha' ? 'E-mail ou senha incorretos.' : 'Código incorreto. Confira o aplicativo e tente de novo.');
  };
  return (
    <section className="cartao">
      <p className="logo">Rosset <span>CRM</span></p>
      <h1>{etapa === 'senha' ? 'Entrar' : 'Confirme que é você'}</h1>
      <form className="pilha" onSubmit={ir} key={etapa}>
        {etapa === 'senha' && <><Campo r="E-mail"><input name="email" type="email" autoComplete="username" required autoFocus /></Campo><Campo r="Senha"><input name="senha" type="password" autoComplete="current-password" required /></Campo></>}
        {etapa === 'codigo' && <Campo r="Código do aplicativo autenticador"><input name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" title="Seis números" required autoFocus /></Campo>}
        {etapa === 'reserva' && <Campo r="Código de reserva" ajuda="Cada código funciona uma vez."><input name="codigo" autoComplete="off" required autoFocus /></Campo>}
        <Falha erro={erro} />
        <button className="b p" disabled={ocupado}>{etapa === 'senha' ? 'Entrar' : 'Confirmar'}</button>
      </form>
      {etapa === 'senha' ? <p className="nota">Esqueceu a senha? Peça um novo link ao administrador do CRM.</p> : <button className="link" onClick={() => { setErro(''); setEtapa(etapa === 'codigo' ? 'reserva' : 'codigo'); }}>{etapa === 'codigo' ? 'Estou sem o celular: usar código de reserva' : 'Usar o aplicativo autenticador'}</button>}
    </section>
  );
}
