import { randomBytes } from 'node:crypto';
import { Controller, Delete, Get, NotFoundException, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { resumo } from '../acesso/acesso.js';
import { type Cliente, DoPortal, Eu, EuCliente, Perfis } from '../acesso/guarda.js';
import { como, comoCliente, poolAuth, type Usuario } from '../banco/banco.js';
import { UmArquivo } from '../casos/anexos.js';
import { CATEGORIAS } from '../casos/casos.js';
import { ambiente } from '../comum/ambiente.js';
import { conferirArquivo, entregarArquivo } from '../comum/arquivo.js';
import { Corpo, Id, opcional, positivo, texto, uuid, uuidOpcional } from '../comum/http.js';

const Abrir = z.object({
  conta_id: uuid, pedido_id: uuidOpcional, pedido_item_id: uuidOpcional, lote_id: uuidOpcional, categoria_id: z.enum(CATEGORIAS, { error: 'Escolha o assunto.' }),
  titulo: texto(3, 140), descricao: texto(10, 5000), quantidade_afetada: z.union([z.literal(''), positivo(3)]).nullish().transform((v) => v || null), chave: z.uuid(),
});
const Mensagem = z.object({ texto: texto(2, 5000) });
const Aceite = z.object({ aceitou: z.boolean(), comentario: opcional(2000) }).refine((d) => d.aceitou || d.comentario, { path: ['comentario'], message: 'Conte o que faltou resolver.' });

/** Tudo aqui roda com o papel crm_portal, que não lê tabela nenhuma: só as funções que já filtram pela empresa do cliente. */
@DoPortal()
@Controller('portal')
export class PortalController {
  private json = (c: Cliente, sql: string, p: unknown[] = []) => comoCliente(c, async (tx) => {
    const r = (await tx.um<{ r: unknown }>(`select ${sql} as r`, p))!.r;
    if (r === null) throw new NotFoundException();
    return r;
  });
  @Get('eu') eu(@EuCliente() c: Cliente) { return this.json(c, 'crm.portal_eu()'); }
  @Get('pedidos') pedidos(@EuCliente() c: Cliente) { return this.json(c, 'crm.portal_pedidos()'); }
  @Get('casos') casos(@EuCliente() c: Cliente) { return this.json(c, 'crm.portal_casos()'); }
  @Get('casos/:id') caso(@EuCliente() c: Cliente, @Id() id: string) { return this.json(c, 'crm.portal_caso($1)', [id]); }

  @Post('casos')
  abrir(@EuCliente() c: Cliente, @Corpo(Abrir) d: z.infer<typeof Abrir>) { return comoCliente(c, (tx) => tx.um('select * from crm.portal_abrir($1)', [d])); }
  @Post('casos/:id/mensagens')
  mensagem(@EuCliente() c: Cliente, @Id() id: string, @Corpo(Mensagem) d: z.infer<typeof Mensagem>) {
    return comoCliente(c, async (tx) => { await tx.roda('select crm.portal_mensagem($1, $2)', [id, d.texto]); return { ok: true }; });
  }
  @Post('casos/:id/aceite')
  aceite(@EuCliente() c: Cliente, @Id() id: string, @Corpo(Aceite) d: z.infer<typeof Aceite>) {
    return comoCliente(c, async (tx) => { await tx.roda('select crm.portal_aceite($1, $2, $3)', [id, d.aceitou, d.comentario]); return { ok: true }; });
  }
  @Post('casos/:id/anexos') @UseInterceptors(UmArquivo())
  anexar(@EuCliente() c: Cliente, @Id() id: string, @UploadedFile() f: Express.Multer.File) {
    const a = conferirArquivo(f);
    return comoCliente(c, async (tx) => { await tx.roda('select crm.portal_anexar($1,$2,$3,$4,$5)', [id, a.nome, a.tipo, a.resumo, a.conteudo]); return { ok: true }; });
  }
  @Get('anexos/:id')
  async anexo(@EuCliente() c: Cliente, @Id() id: string, @Res() res: Response) {
    const a = await comoCliente(c, (tx) => tx.um('select * from crm.portal_anexo($1)', [id]));
    if (!a) throw new NotFoundException();
    entregarArquivo(res, a);
  }
}

/** Quem da equipe libera ou retira o portal de um contato. */
@Controller('contatos')
export class PortalAcessoController {
  @Perfis('representante', 'gerente', 'diretora', 'atendimento') @Post(':id/portal')
  async liberar(@Eu() u: Usuario, @Id() id: string) {
    const segredo = randomBytes(32).toString('base64url');
    const r = await como(u, (tx) => tx.um<{ com_convite: boolean }>('select * from crm.portal_convidar($1, $2)', [id, resumo(segredo)]));
    return r!.com_convite ? { link: `${ambiente.APP_URL}/convite#${segredo}` } : { link: null };
  }
  @Perfis('representante', 'gerente', 'diretora', 'atendimento', 'administrador') @Delete(':id/portal')
  async retirar(@Eu() u: Usuario, @Id() id: string) {
    const a = (await como(u, (tx) => tx.um<{ a: string | null }>('select crm.portal_retirar($1) as a', [id])))!.a;
    if (a) await poolAuth.query('delete from "user" where id = $1', [a]);
    return { ok: true };
  }
}
