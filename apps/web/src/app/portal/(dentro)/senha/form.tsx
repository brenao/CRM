'use client';
import { useState } from 'react';
import { enviar } from '@/lib/enviar';
import { Cartao } from '@/ui/base';
import { Campo, Falha } from '@/ui/form';
export function TrocarSenha() {
  const [erro, setErro] = useState(''), [ok, setOk] = useState(false), [ocupado, setOcupado] = useState(false);
  return <Cartao><form className="pilha" onSubmit={async (ev) => {
    ev.preventDefault(); const alvo = ev.currentTarget, f = new FormData(alvo); setOk(false); setErro('');
    if (f.get('nova') !== f.get('repete')) return setErro('As duas senhas novas não são iguais.');
    setOcupado(true); const r = await enviar('POST', '/portal/auth/change-password', { currentPassword: f.get('atual'), newPassword: f.get('nova'), revokeOtherSessions: true }); setOcupado(false);
    if (r.ok) { setOk(true); alvo.reset(); } else setErro(r.dados?.code === 'INVALID_PASSWORD' ? 'A senha atual está incorreta.' : r.erro);
  }}><Campo r="Senha atual"><input name="atual" type="password" autoComplete="current-password" required /></Campo><Campo r="Nova senha" ajuda="Ao menos 12 caracteres, sem seu nome nem sequências."><input name="nova" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></Campo><Campo r="Repita a nova senha"><input name="repete" type="password" autoComplete="new-password" required /></Campo><Falha erro={erro} />{ok && <p className="aviso verde" role="status">Senha trocada. Os outros aparelhos foram desconectados.</p>}<div className="acoes"><button className="b p" disabled={ocupado}>Trocar senha</button></div></form></Cartao>;
}
