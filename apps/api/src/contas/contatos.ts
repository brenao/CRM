import { Controller, Delete, Get, NotFoundException, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { como, type Usuario } from '../banco/banco.js';
import { Corpo, Id, opcional, texto } from '../comum/http.js';
import { poolAuth } from '../banco/banco.js';
import { Eu, Perfis } from '../acesso/guarda.js';

export const PAPEIS = ['compras', 'financeiro', 'qualidade', 'diretoria', 'logistica', 'outro'] as const;
const Contato = z.object({
  nome: texto(2, 120), papel: z.enum(PAPEIS, { error: 'Escolha o papel.' }), telefone: opcional(30), principal: z.boolean().default(false),
  email: z.union([z.literal(''), z.email('Informe um e-mail válido.').max(200)]).nullish().transform((v) => v || null),
}).refine((c) => c.email || c.telefone, { path: ['telefone'], message: 'Informe telefone ou e-mail.' });
const Consentimento = z.object({ canal: z.enum(['email', 'whatsapp']), concedido: z.boolean(), origem: texto(2, 200) });

@Perfis('representante', 'gerente', 'diretora')
@Controller()
export class ContatosController {
  @Perfis('representante', 'gerente', 'diretora', 'atendimento') @Get('contas/:id/contatos')
  lista(@Eu() u: Usuario, @Id() id: string) {
    return como(u, (tx) => tx.todos(`select c.id, c.nome, c.papel, c.email, c.telefone, c.principal,
        (select u.auth_id is not null from crm.cliente_conta k join crm.usuario_portal() u on u.id = k.usuario_id where k.contato_id = c.id) as portal,
        (select jsonb_object_agg(x.canal, jsonb_build_object('concedido', x.concedido, 'em', x.em, 'origem', x.origem, 'autor', crm.nome_usuario(x.autor_id)))
         from (select distinct on (canal) * from crm.consentimento where contato_id = c.id order by canal, id desc) x) as consentimentos
      from crm.contato c where c.conta_id = $1 and c.anonimizado_em is null order by c.principal desc, c.nome`, [id]));
  }

  @Post('contas/:id/contatos')
  criar(@Eu() u: Usuario, @Id() id: string, @Corpo(Contato) d: z.infer<typeof Contato>) {
    return como(u, async (tx) => {
      if (d.principal) await tx.roda('update crm.contato set principal = false where conta_id = $1 and principal', [id]);
      return tx.um('insert into crm.contato (conta_id, nome, papel, email, telefone, principal) values ($1,$2,$3,$4,$5,$6) returning id', [id, d.nome, d.papel, d.email, d.telefone, d.principal]);
    });
  }

  @Put('contatos/:id')
  editar(@Eu() u: Usuario, @Id() id: string, @Corpo(Contato) d: z.infer<typeof Contato>) {
    return como(u, async (tx) => {
      const c = await tx.um<{ conta_id: string }>('select conta_id from crm.contato where id = $1 and anonimizado_em is null for update', [id]);
      if (!c) throw new NotFoundException();
      if (d.principal) await tx.roda('update crm.contato set principal = false where conta_id = $1 and principal and id <> $2', [c.conta_id, id]);
      await tx.roda('update crm.contato set nome=$2, papel=$3, email=$4, telefone=$5, principal=$6 where id=$1', [id, d.nome, d.papel, d.email, d.telefone, d.principal]);
      return { ok: true };
    });
  }

  @Post('contatos/:id/consentimentos')
  consentir(@Eu() u: Usuario, @Id() id: string, @Corpo(Consentimento) d: z.infer<typeof Consentimento>) {
    return como(u, async (tx) => {
      await tx.roda('insert into crm.consentimento (contato_id, canal, concedido, origem) values ($1,$2,$3,$4)', [id, d.canal, d.concedido, d.origem]);
      return { ok: true };
    });
  }

  /** LGPD: apaga os dados pessoais e mantém o vínculo com pedidos antigos. */
  @Delete('contatos/:id')
  async anonimizar(@Eu() u: Usuario, @Id() id: string) {
    const acesso = await como(u, async (tx) => {
      const portal = (await tx.um<{ a: string | null }>('select crm.portal_retirar($1) as a', [id]))!.a;
      const n = await tx.roda(`update crm.contato set nome='Contato removido', email=null, telefone=null, principal=false, anonimizado_em=now() where id=$1 and anonimizado_em is null`, [id]);
      if (!n) throw new NotFoundException();
      return portal;
    });
    // O login do portal também é dado pessoal: some junto, com as sessões.
    if (acesso) await poolAuth.query('delete from "user" where id = $1', [acesso]);
    return { ok: true };
  }
}
