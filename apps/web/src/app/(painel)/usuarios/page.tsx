import type { Metadata } from 'next';
import { api, quemSouEu } from '@/lib/api';
import { PERFIL, plural } from '@/lib/formato';
import { Cartao, Topo } from '@/ui/base';
import { Acao } from '@/ui/form';
import { FormUsuario, LinkSenha } from './acoes';
export const metadata: Metadata = { title: 'Usuários' };
export default async function Usuarios() {
  const eu = await quemSouEu(), lista = await api<any[]>('/usuarios'), { regioes } = await api('/equipe');
  return (
    <><Topo titulo="Usuários" sub={plural(lista.filter((u) => u.ativo).length, 'pessoa com acesso', 'pessoas com acesso')}><FormUsuario regioes={regioes} usuarios={lista} /></Topo>
      <Cartao><div className="rolagem"><table className="cel"><thead><tr><th>Nome</th><th>Perfil</th><th>Acesso</th><th><span className="so-leitor">Ações</span></th></tr></thead><tbody>
        {lista.map((u) => <tr key={u.id}><td><strong>{u.nome}</strong><small>{u.email}</small></td><td data-r="Perfil">{PERFIL[u.perfil]}</td><td data-r="Acesso">{!u.ativo ? <span className="e verm">Desativado</span> : u.com_senha ? <span className="e verde">Ativo</span> : <span className="e laranja">Falta criar a senha</span>}</td>
          <td><div className="acoes"><FormUsuario usuario={u} regioes={regioes} usuarios={lista} eu={eu.id === u.id} />{u.ativo && <LinkSenha id={u.id} nome={u.nome} nova={!u.com_senha} />}{u.ativo && u.com_senha && u.id !== eu.id && <Acao rotulo="Zerar segundo fator" metodo="DELETE" rota={`/usuarios/${u.id}/segundo-fator`} titulo={`Zerar o segundo fator de ${u.nome}?`} explica="Use só quando a pessoa perdeu o celular e você confirmou a identidade dela por outro meio. As sessões abertas são encerradas." />}</div></td></tr>)}
      </tbody></table></div></Cartao></>
  );
}
