'use client';
import QRCode from 'qrcode';
import { useState } from 'react';
import type { Eu } from '@/lib/api';
import { enviar } from '@/lib/enviar';
import { Campo, Falha } from '@/ui/form';

export function Seguranca({ eu }: { eu: Eu }) {
  const [conf, setConf] = useState<{ qr: string; segredo: string; codigos: string[] } | null>(null), [pronto, setPronto] = useState(false);
  const [erro, setErro] = useState(''), [erroSenha, setErroSenha] = useState(''), [ok, setOk] = useState(false), [ocupado, setOcupado] = useState(false);
  const valor = (e: React.FormEvent<HTMLFormElement>, n: string) => { e.preventDefault(); return String(new FormData(e.currentTarget).get(n) ?? ''); };
  const comecar = async (e: React.FormEvent<HTMLFormElement>) => {
    const password = valor(e, 'senha');
    setOcupado(true); setErro('');
    const r = await enviar<{ totpURI: string; backupCodes: string[] }>('POST', '/auth/two-factor/enable', { password });
    setOcupado(false);
    if (!r.ok) return setErro(r.status === 429 ? 'Muitas tentativas. Aguarde um minuto.' : 'Senha incorreta.');
    const svg = await QRCode.toString(r.dados.totpURI, { type: 'svg', margin: 1 });
    setConf({ qr: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`, segredo: new URL(r.dados.totpURI).searchParams.get('secret') ?? '', codigos: r.dados.backupCodes });
  };
  const confirmar = async (e: React.FormEvent<HTMLFormElement>) => {
    const code = valor(e, 'codigo').replace(/\s/g, '');
    setOcupado(true); setErro('');
    const r = await enviar('POST', '/auth/two-factor/verify-totp', { code });
    setOcupado(false);
    if (!r.ok) return setErro('Código incorreto. Espere o próximo número e tente de novo.');
    setPronto(true);
  };
  const trocar = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    setErroSenha(''); setOk(false);
    if (f.nova !== f.repete) return setErroSenha('As duas senhas não são iguais.');
    const r = await enviar('POST', '/auth/change-password', { currentPassword: f.atual, newPassword: f.nova, revokeOtherSessions: true });
    if (!r.ok) return setErroSenha(r.status === 429 ? 'Muitas tentativas. Aguarde um minuto.' : 'Confira a senha atual. A nova precisa ter ao menos 12 caracteres.');
    form.reset(); setOk(true);
  };
  if (pronto && conf) return (
    <section className="cartao"><h1>Guarde seus códigos de reserva</h1><p>Se perder o celular, cada código abaixo permite entrar uma vez. Eles não aparecem de novo.</p><div className="codigos">{conf.codigos.map((c) => <span key={c}>{c}</span>)}</div>
      <button className="b" onClick={() => navigator.clipboard.writeText(conf.codigos.join('\n'))}>Copiar códigos</button><button className="b p" onClick={() => location.assign('/')}>Já guardei, entrar no CRM</button></section>
  );
  return (
    <>
      <section className="cartao">
        <h1>Segundo fator</h1>
        {eu.segundoFator ? <p>Ativo. A cada entrada, o CRM pede a senha e o código do seu aplicativo autenticador.</p> : !conf ? <>
          <p>{eu.precisaSegundoFator ? 'Seu perfil vê dados de muitos clientes. Por isso, além da senha, o CRM pede um código do celular.' : 'Além da senha, o CRM passa a pedir um código do celular.'}</p>
          <form className="pilha" onSubmit={comecar}><Campo r="Confirme sua senha"><input name="senha" type="password" autoComplete="current-password" required /></Campo><Falha erro={erro} /><button className="b p" disabled={ocupado}>Continuar</button></form>
        </> : <>
          <p>Leia o código com um aplicativo como Google Authenticator ou Microsoft Authenticator.</p>
          <img className="qr" src={conf.qr} alt="Código QR para o aplicativo autenticador" />
          <details><summary>Não consigo ler o código</summary><p className="segredo">{conf.segredo}</p></details>
          <form className="pilha" onSubmit={confirmar}><Campo r="Número que apareceu no aplicativo"><input name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" title="Seis números" required autoFocus /></Campo><Falha erro={erro} /><button className="b p" disabled={ocupado}>Ativar</button></form>
        </>}
      </section>
      {!eu.precisaSegundoFator && <section className="cartao"><h2>Trocar senha</h2>
        <form className="pilha" onSubmit={trocar}>
          <Campo r="Senha atual"><input name="atual" type="password" autoComplete="current-password" required /></Campo>
          <Campo r="Nova senha" ajuda="Ao menos 12 caracteres."><input name="nova" type="password" autoComplete="new-password" minLength={12} required /></Campo>
          <Campo r="Repita a nova senha"><input name="repete" type="password" autoComplete="new-password" required /></Campo>
          <Falha erro={erroSenha} />{ok && <p className="aviso verde" role="status">Senha trocada. Os outros aparelhos foram desconectados.</p>}
          <button className="b">Trocar senha</button>
        </form></section>}
    </>
  );
}
