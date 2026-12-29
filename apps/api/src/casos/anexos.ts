import { Controller, Get, NotFoundException, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { como, type Usuario } from '../banco/banco.js';
import { conferirArquivo, entregarArquivo, LIMITE_ANEXO } from '../comum/arquivo.js';
import { Id } from '../comum/http.js';
import { Eu, Perfis } from '../acesso/guarda.js';

export const UmArquivo = () => FileInterceptor('arquivo', { storage: memoryStorage(), limits: { fileSize: LIMITE_ANEXO, files: 1, fields: 0, parts: 2 } });

@Perfis('representante', 'gerente', 'diretora', 'atendimento', 'qualidade')
@Controller()
export class AnexosController {
  @Get('casos/:id/anexos')
  lista(@Eu() u: Usuario, @Id() id: string) {
    return como(u, (tx) => tx.todos(`select a.id, a.nome, a.tipo, a.tamanho, a.publico, coalesce(crm.nome_usuario(a.autor_id), 'Recebido do cliente') as autor, a.criado_em
      from crm.anexo a join crm.caso c on c.id = a.caso_id where c.id = $1 or c.unido_a = $1 order by a.criado_em`, [id]));
  }

  @Post('casos/:id/anexos') @UseInterceptors(UmArquivo())
  enviar(@Eu() u: Usuario, @Id() id: string, @UploadedFile() f: Express.Multer.File) {
    const a = conferirArquivo(f);
    return como(u, async (tx) => {
      if (!(await tx.um('select 1 from crm.caso where id = $1', [id]))) throw new NotFoundException();
      const r = await tx.um<{ id: string }>('insert into crm.anexo (caso_id, nome, tipo, tamanho, resumo, autor_id) values ($1,$2,$3,$4,$5,$6) returning id', [id, a.nome, a.tipo, a.tamanho, a.resumo, u.id]);
      await tx.roda('insert into crm.anexo_conteudo values ($1, $2)', [r!.id, a.conteudo]);
      return r;
    });
  }

  @Get('anexos/:id')
  async baixar(@Eu() u: Usuario, @Id() id: string, @Res() res: Response) {
    const a = await como(u, (tx) => tx.um('select a.nome, a.tipo, x.conteudo from crm.anexo a join crm.anexo_conteudo x on x.anexo_id = a.id where a.id = $1', [id]));
    if (!a) throw new NotFoundException();
    entregarArquivo(res, a);
  }
}
