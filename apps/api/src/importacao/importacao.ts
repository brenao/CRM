import { BadRequestException, ConflictException, Controller, Get, NotFoundException, Param, Patch, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import writeExcelFile from 'write-excel-file/node';
import { z } from 'zod';
import { como, type Tx, type Usuario } from '../banco/banco.js';
import { Consulta, Corpo, Id, pagina } from '../comum/http.js';
import { Eu, Perfis } from '../acesso/guarda.js';
import { ErroPlanilha, lerPlanilha, MAX_LINHAS } from './leitor.js';
import { CAMPOS, conferirContas, conferirPedidos, gravarContas, gravarPedidos, type Linha, mapear, type Tipo } from './regras.js';

const Envio = z.object({ tipo: z.enum(['contas', 'pedidos']) });
const Filtro = z.object({ ver: z.enum(['erros', 'todas', 'ignoradas']).default('erros'), pagina });
const Edicao = z.object({ dados: z.record(z.string().max(40), z.string().max(500)).optional(), ignorada: z.boolean().optional(), repetir: z.boolean().default(false) });

async function carregar(tx: Tx, id: string, travar = false) {
  const i = await tx.um<{ tipo: Tipo; situacao: string }>(`select * from crm.importacao where id = $1 ${travar ? 'for update' : ''}`, [id]);
  if (!i) throw new NotFoundException();
  return i;
}
const linhasDe = (tx: Tx, id: string) => tx.todos<Linha>('select linha, dados, ignorada, erros from crm.importacao_linha where importacao_id = $1 order by linha', [id]);
async function conferir(tx: Tx, id: string, tipo: Tipo, linhas: Linha[]) {
  const antes = new Map(linhas.map((l) => [l.linha, l.erros.join('|')]));
  const prontas = tipo === 'contas' ? await conferirContas(tx, linhas) : await conferirPedidos(tx, linhas);
  const mudou = linhas.filter((l) => antes.get(l.linha) !== l.erros.join('|'));
  if (mudou.length) await tx.roda(`update crm.importacao_linha l set erros = array(select jsonb_array_elements_text(x.e)) from (select * from unnest($2::int[], $3::jsonb[]) y(n, e)) x where l.importacao_id = $1 and l.linha = x.n`,
    [id, mudou.map((l) => l.linha), mudou.map((l) => JSON.stringify(l.erros))]);
  return prontas;
}

@Perfis('administrador', 'diretora')
@Controller('importacoes')
export class ImportacaoController {
  @Get()
  lista(@Eu() u: Usuario) {
    return como(u, (tx) => tx.todos('select id, tipo, arquivo, situacao, criado_em, concluida_em, gravados, crm.nome_usuario(autor_id) as autor from crm.importacao order by criado_em desc limit 20'));
  }

  @Get('modelo/:tipo')
  async modelo(@Param('tipo') tipo: string, @Res() res: Response) {
    if (tipo !== 'contas' && tipo !== 'pedidos') throw new NotFoundException();
    const campos = CAMPOS[tipo];
    const b = await writeExcelFile([
      campos.map((c) => ({ value: c.rotulo, fontWeight: 'bold' as const })),
      campos.map((c) => ({ value: c.exemplo, type: String })),
    ], { columns: campos.map((c) => ({ width: Math.max(16, c.rotulo.length + 4) })) }).toBuffer();
    res.setHeader('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('content-disposition', `attachment; filename="modelo-${tipo}.xlsx"`);
    res.end(b);
  }

  @Post()
  @UseInterceptors(FileInterceptor('arquivo', { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 2, fieldSize: 100, parts: 4 } }))
  async enviar(@Eu() u: Usuario, @Corpo(Envio) d: z.infer<typeof Envio>, @UploadedFile() arq?: Express.Multer.File) {
    if (!arq?.size) throw new BadRequestException({ mensagem: 'Escolha a planilha.' });
    let bruto: string[][];
    try { bruto = await lerPlanilha(arq.buffer); } catch (e) { throw new BadRequestException({ mensagem: e instanceof ErroPlanilha ? e.message : 'Não conseguimos abrir esta planilha.' }); }
    const inicio = bruto.findIndex((l) => l.filter(Boolean).length >= 3);
    if (inicio < 0) throw new BadRequestException({ mensagem: 'A planilha está vazia.' });
    const { mapa, faltam, sobram } = mapear(d.tipo, bruto[inicio]!);
    if (faltam.length) throw new BadRequestException({ mensagem: `Não encontramos estas colunas: ${faltam.join(', ')}. Baixe o modelo para comparar os títulos.` });
    const linhas: Linha[] = [];
    for (let k = inicio + 1; k < bruto.length; k++) {
      const l = bruto[k]!;
      if (!l.some(Boolean)) continue;
      linhas.push({ linha: k + 1, ignorada: false, erros: [], dados: Object.fromEntries(Object.entries(mapa).map(([c, i]) => [c, l[i] ?? '']).filter(([, v]) => v)) });
    }
    if (!linhas.length) throw new BadRequestException({ mensagem: 'A planilha só tem o título das colunas.' });
    if (linhas.length > MAX_LINHAS) throw new BadRequestException({ mensagem: `Use até ${MAX_LINHAS.toLocaleString('pt-BR')} linhas por planilha.` });
    return como(u, async (tx) => {
      // Conferência esquecida guarda dado pessoal à toa: some depois de 7 dias.
      await tx.roda(`delete from crm.importacao_linha where importacao_id in (select id from crm.importacao where situacao = 'conferencia' and criado_em < now() - interval '7 days')`);
      await tx.roda(`update crm.importacao set situacao = 'descartada', concluida_em = now() where situacao = 'conferencia' and criado_em < now() - interval '7 days'`);
      const nome = Buffer.from(arq.originalname, 'latin1').toString('utf8').replace(/[^\p{L}\p{N} ._()-]/gu, '').slice(0, 200) || 'planilha';
      const imp = await tx.um<{ id: string }>('insert into crm.importacao (tipo, arquivo) values ($1, $2) returning id', [d.tipo, nome]);
      await tx.roda('insert into crm.importacao_linha (importacao_id, linha, dados) select $1::uuid, * from unnest($2::int[], $3::jsonb[])', [imp!.id, linhas.map((l) => l.linha), linhas.map((l) => JSON.stringify(l.dados))]);
      await conferir(tx, imp!.id, d.tipo, linhas);
      return { id: imp!.id, sobram };
    });
  }

  @Get(':id')
  ver(@Eu() u: Usuario, @Id() id: string, @Consulta(Filtro) f: z.infer<typeof Filtro>) {
    return como(u, async (tx) => {
      const i = await carregar(tx, id);
      const onde = { erros: `and erros <> '{}' and not ignorada`, todas: '', ignoradas: 'and ignorada' }[f.ver];
      return {
        ...i, campos: CAMPOS[i.tipo].map(({ nome, rotulo, obrigatorio }) => ({ nome, rotulo, obrigatorio: !!obrigatorio })),
        totais: await tx.um(`select count(*)::int as linhas, count(*) filter (where erros <> '{}' and not ignorada)::int as erros, count(*) filter (where ignorada)::int as ignoradas,
          count(distinct dados->>'numero') filter (where not ignorada)::int as pedidos from crm.importacao_linha where importacao_id = $1`, [id]),
        linhas: await tx.todos(`select linha, dados, erros, ignorada from crm.importacao_linha where importacao_id = $1 ${onde} order by linha limit 50 offset $2`, [id, (f.pagina - 1) * 50]),
      };
    });
  }

  @Patch(':id/linhas/:linha')
  corrigir(@Eu() u: Usuario, @Id() id: string, @Param('linha') linha: string, @Corpo(Edicao) d: z.infer<typeof Edicao>) {
    return como(u, async (tx) => {
      const i = await carregar(tx, id, true);
      if (i.situacao !== 'conferencia') throw new ConflictException({ mensagem: 'Esta importação já foi concluída.' });
      const linhas = await linhasDe(tx, id);
      const alvo = linhas.find((l) => String(l.linha) === linha);
      if (!alvo) throw new NotFoundException();
      const mudadas = new Set<Linha>([alvo]);
      if (d.dados) {
        const validos = new Set(CAMPOS[i.tipo].map((c) => c.nome));
        for (const [c, v] of Object.entries(d.dados)) {
          if (!validos.has(c)) continue;
          const antes = alvo.dados[c] ?? '', novo = v.trim();
          if (antes === novo) continue;
          for (const l of d.repetir && antes ? linhas.filter((x) => x.dados[c] === antes) : [alvo]) { l.dados[c] = novo; mudadas.add(l); }
        }
      }
      if (d.ignorada !== undefined) {
        // Tirar só um item deixaria o pedido pela metade: a escolha vale para o pedido inteiro.
        const grupo = i.tipo === 'pedidos' && alvo.dados.numero ? linhas.filter((l) => l.dados.numero === alvo.dados.numero) : [alvo];
        for (const l of grupo) { l.ignorada = d.ignorada; mudadas.add(l); }
      }
      const m = [...mudadas];
      await tx.roda('update crm.importacao_linha l set dados = x.d, ignorada = x.g from unnest($2::int[], $3::jsonb[], $4::boolean[]) x(n, d, g) where l.importacao_id = $1 and l.linha = x.n', [id, m.map((l) => l.linha), m.map((l) => JSON.stringify(l.dados)), m.map((l) => l.ignorada)]);
      await conferir(tx, id, i.tipo, linhas);
      return { alteradas: m.length };
    });
  }

  /** Tudo ou nada: confere outra vez e grava em uma só transação. */
  @Post(':id/gravar')
  gravar(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      const i = await carregar(tx, id, true);
      if (i.situacao !== 'conferencia') throw new ConflictException({ mensagem: 'Esta importação já foi concluída.' });
      const linhas = await linhasDe(tx, id);
      const prontas = await conferir(tx, id, i.tipo, linhas);
      if (linhas.some((l) => l.erros.length)) return { gravados: 0, pendentes: linhas.filter((l) => l.erros.length).length };
      if (!prontas.length) throw new BadRequestException({ mensagem: 'Não há linhas para importar.' });
      const n = i.tipo === 'contas' ? await gravarContas(tx, prontas as never) : await gravarPedidos(tx, prontas as never);
      await tx.roda('delete from crm.importacao_linha where importacao_id = $1', [id]);
      await tx.roda(`update crm.importacao set situacao = 'gravada', concluida_em = now(), gravados = $2 where id = $1`, [id, n]);
      return { gravados: n, pendentes: 0 };
    });
  }

  @Post(':id/descartar')
  descartar(@Eu() u: Usuario, @Id() id: string) {
    return como(u, async (tx) => {
      const i = await carregar(tx, id, true);
      if (i.situacao !== 'conferencia') throw new ConflictException({ mensagem: 'Esta importação já foi concluída.' });
      await tx.roda('delete from crm.importacao_linha where importacao_id = $1', [id]);
      await tx.roda(`update crm.importacao set situacao = 'descartada', concluida_em = now() where id = $1`, [id]);
      return { ok: true };
    });
  }
}
