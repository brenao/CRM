'use client';
import { useEffect, useState } from 'react';
import { enviar, useEnvio } from '@/lib/enviar';
import { Campo, Falha } from '@/ui/form';

export function Convite() {
  const [token, setToken] = useState(''), [quem, setQuem] = useState<{ nome: string; email: string } | null>(null), [invalido, setInvalido] = useState('');
  const { ocupado, erro, campos, mandar, setErro } = useEnvio();
  useEffect(() => {
    const t = location.hash.slice(1);
    history.replaceState(null, '', '/convite');
    if (!t) return setInvalido('Abra o link completo que você recebeu.');
    setToken(t);
    void enviar('POST', '/convites/consultar', { token: t }).then((r) => (r.ok ? setQuem(r.dados) : setInvalido(r.status === 404 || r.status === 0 ? r.erro : 'Este link não é válido.')));
  }, []);
  const ir = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget), senha = String(f.get('senha'));
    if (senha !== f.get('repete')) return setErro('As duas senhas não são iguais.');
    const r = await mandar('POST', '/convites/aceitar', { token, senha });
    if (!r.ok) return;
    const p = r.dados.portal ? '/portal' : '';
    const l = await enviar('POST', `${p}/auth/sign-in/email`, { email: r.dados.email, password: senha });
    location.assign(l.ok && !l.dados?.twoFactorRedirect ? p || '/' : `${p}/entrar`);
  };
  return (
    <section className="cartao">
      <p className="logo">Rosset <span>CRM</span></p>
      <h1>{invalido ? 'Link inválido' : 'Crie sua senha'}</h1>
      {invalido && <p>{invalido}</p>}
      {quem && <form className="pilha" onSubmit={ir}>
        <p>{quem.nome}, este será o seu acesso: <strong>{quem.email}</strong></p>
        <input type="hidden" name="usuario" autoComplete="username" value={quem.email} readOnly />
        <Campo r="Senha" erro={campos.senha} ajuda="Ao menos 12 caracteres, sem seu nome nem sequências."><input name="senha" type="password" autoComplete="new-password" minLength={12} maxLength={128} required autoFocus /></Campo>
        <Campo r="Repita a senha"><input name="repete" type="password" autoComplete="new-password" required /></Campo>
        <Falha erro={erro} />
        <button className="b p" disabled={ocupado}>Criar senha e entrar</button>
      </form>}
    </section>
  );
}
