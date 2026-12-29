import { type ArgumentMetadata, type ArgumentsHost, BadRequestException, Body, Catch, type ExceptionFilter, HttpException, Param, ParseUUIDPipe, type PipeTransform, Query } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z, type ZodType } from 'zod';
import { alertar, registro } from './registro.js';

class Validar implements PipeTransform {
  constructor(private esquema: ZodType) {}
  transform(valor: unknown, _meta: ArgumentMetadata) {
    const r = this.esquema.safeParse(valor ?? {});
    if (r.success) return r.data;
    const campos: Record<string, string> = {};
    for (const i of r.error.issues) campos[i.path.join('.') || 'geral'] ??= i.message;
    throw new BadRequestException({ mensagem: 'Confira os campos destacados.', campos });
  }
}
export const Corpo = (e: ZodType) => Body(new Validar(e));
export const Consulta = (e: ZodType) => Query(new Validar(e));
export const Id = (nome = 'id') => Param(nome, new ParseUUIDPipe({ version: undefined }));

/** Campos usados em mais de um módulo. Mensagens em português, porque aparecem na tela. */
export const texto = (min: number, max: number) =>
  z.string({ error: 'Preencha este campo.' }).trim().min(min, min <= 1 ? 'Preencha este campo.' : `Use ao menos ${min} caracteres.`).max(max, `Use até ${max} caracteres.`);
export const opcional = (max: number) =>
  z.string().trim().max(max, `Use até ${max} caracteres.`).nullish().transform((v) => v || null);
export const uuid = z.uuid({ error: 'Escolha uma opção.' });
export const uuidOpcional = z.union([z.uuid(), z.literal('')]).nullish().transform((v) => v || null);
export const dia = z.iso.date({ error: 'Informe uma data válida.' });
export const diaOpcional = z.union([dia, z.literal('')]).nullish().transform((v) => v || null);
/** Números com decimais trafegam como texto, para nunca passar por ponto flutuante. */
export const decimal = (casas: number, inteiros = 9) =>
  z.union([z.string(), z.number()], { error: 'Informe um número.' })
    .transform((v) => String(v).trim())
    .refine((v) => new RegExp(`^\\d{1,${inteiros}}(\\.\\d{1,${casas}})?$`).test(v), `Informe um número com até ${casas} casas decimais.`);
export const percentual = decimal(2, 3).refine((v) => Number(v) < 100, 'Informe um percentual menor que 100.');
export const positivo = (casas: number) => decimal(casas).refine((v) => Number(v) > 0, 'Informe um valor maior que zero.');
export const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'] as const;
export const uf = z.enum(UFS, { error: 'Escolha o estado.' });
export const pagina = z.coerce.number().int().min(1).max(10000).default(1);

const DUPLICADO: Record<string, string> = {
  conta_cnpj_key: 'Este CNPJ já está cadastrado. Se a conta não aparece para você, fale com a gerência.',
  usuario_email_key: 'Já existe um usuário com este e-mail.',
  regiao_nome_key: 'Já existe uma região com este nome.',
  artigo_codigo_key: 'Já existe um artigo com este código.',
  artigo_cor_artigo_id_nome_key: 'Este artigo já tem essa cor.',
  condicao_pagamento_nome_key: 'Esta condição já existe.',
  pedido_proposta_id_key: 'Esta proposta já virou pedido.',
  caso_canal_protocolo_externo_key: 'Já existe um caso com este protocolo externo.',
  subcategoria_categoria_id_nome_key: 'Esta subcategoria já existe.',
  causa_raiz_nome_key: 'Esta causa já existe.',
  anexo_caso_id_resumo_key: 'Este arquivo já está no caso.',
  publicacao_uma_por_vez: 'Já há uma resposta sendo publicada neste caso.',
  publicacao_sem_repeticao: 'Esta mesma resposta já foi publicada.',
  motivo_queda_nome_key: 'Este motivo já existe.',
  lead_cnpj_aberto: 'Já existe um lead aberto com este CNPJ. Se ele não aparece para você, fale com a gerência.',
  oportunidade_proposta_id_key: 'Esta proposta já está ligada a outra oportunidade.',
  feriado_pkey: 'Este dia já está cadastrado.',
  aprovacao_pedido_id_idx: 'Este pedido já aguarda aprovação.',
};

type ErroPg = Error & { code?: string; constraint?: string };

@Catch()
export class FiltroErros implements ExceptionFilter {
  catch(erro: ErroPg, host: ArgumentsHost) {
    const req = host.switchToHttp().getRequest<Request & { idRequisicao: string }>();
    const res = host.switchToHttp().getResponse<Response>();
    if (res.headersSent) return res.end();
    const [status, corpo] = traduzir(erro);
    if (status >= 500) {
      registro.error({ requisicao: req.idRequisicao, metodo: req.method, rota: req.path, erro: erro.message, codigo: erro.code, pilha: erro.stack }, 'erro interno');
      alertar(req.idRequisicao, `${req.method} ${req.path}`);
    }
    res.status(status).json({ ...corpo, requisicao: req.idRequisicao });
  }
}

/** Mensagens do banco escritas por nós (P0001) podem ir para a tela. As demais nunca vão. */
export function traduzir(erro: ErroPg): [number, { mensagem: string; [k: string]: unknown }] {
  if (erro instanceof HttpException) {
    const r = erro.getResponse();
    const corpo = typeof r === 'string' ? { mensagem: r } : (r as Record<string, unknown>);
    const padrao = { 400: 'Pedido inválido.', 401: 'Entre novamente para continuar.', 403: 'Você não tem acesso a isto.', 404: 'Não encontramos este registro.', 413: 'O arquivo é maior que o permitido.' }[erro.getStatus()];
    const { message: _m, error: _e, statusCode: _s, ...resto } = corpo;
    return [erro.getStatus(), { ...resto, mensagem: String(corpo.mensagem ?? padrao ?? 'Não foi possível concluir.') }];
  }
  switch (erro.code) {
    case 'P0001': return [422, { mensagem: erro.message }];
    case '42501': return [403, { mensagem: 'Você não tem permissão para fazer isto.' }];
    case '23505': return [409, { mensagem: DUPLICADO[erro.constraint ?? ''] ?? 'Já existe um registro igual a este.' }];
    case '23P01': return [409, { mensagem: 'Já existe uma tabela publicada neste período.' }];
    case '23503': return [422, { mensagem: 'Um dos itens escolhidos não existe mais.' }];
    case '23514': case '22P02': case '22003': case '22001': return [422, { mensagem: 'Um dos valores informados não é aceito.' }];
    case '40001': case '40P01': return [409, { mensagem: 'Outra pessoa alterou isto agora. Tente de novo.' }];
    case 'LIMIT_FILE_SIZE': return [413, { mensagem: 'O arquivo é maior que o permitido.' }];
    default: return [500, { mensagem: 'Algo deu errado do nosso lado. Tente de novo em instantes.' }];
  }
}
