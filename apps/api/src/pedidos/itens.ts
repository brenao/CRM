import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import type { Tx } from '../banco/banco.js';
import { positivo, uuid } from '../comum/http.js';

// Não existe campo de preço aqui de propósito: o preço sempre vem da tabela vigente, lida no servidor.
export const Itens = z.array(z.object({ artigo_id: uuid, cor_id: uuid, quantidade: positivo(3) })).min(1, 'Inclua ao menos um item.').max(200, 'Use até 200 itens.');
export type Itens = z.infer<typeof Itens>;
type Dono = 'pedido' | 'proposta';

export async function gravarItens(tx: Tx, dono: Dono, id: string, itens: Itens) {
  const cat = await tx.todos<{ i: number; nome: string; unidade: string; preco: string | null; ok: boolean }>(
    `select x.i::int, a.nome, a.unidade, crm.preco_vigente(a.id) as preco, a.ativo and c.ativa as ok
     from unnest($1::uuid[], $2::uuid[]) with ordinality x(artigo, cor, i) join crm.artigo a on a.id = x.artigo join crm.artigo_cor c on c.id = x.cor and c.artigo_id = a.id order by x.i`,
    [itens.map((i) => i.artigo_id), itens.map((i) => i.cor_id)]);
  if (cat.length !== itens.length || cat.some((c) => !c.ok)) throw new BadRequestException({ mensagem: 'Um dos artigos ou cores não está mais disponível.', campos: { itens: 'Revise os artigos.' } });
  const sem = cat.find((c) => c.preco === null);
  if (sem) throw new BadRequestException({ mensagem: `${sem.nome} não tem preço na tabela vigente.`, campos: { itens: 'Artigo sem preço.' } });
  const peca = cat.find((c, k) => c.unidade === 'pc' && !Number.isInteger(Number(itens[k]!.quantidade)));
  if (peca) throw new BadRequestException({ mensagem: `${peca.nome} é vendido por peça inteira.`, campos: { itens: 'Quantidade inválida.' } });
  await tx.roda(`delete from crm.${dono}_item where ${dono}_id = $1`, [id]);
  await tx.roda(`insert into crm.${dono}_item (${dono}_id, ordem, artigo_id, cor_id, quantidade, unidade, preco)
    select $1::uuid, i, a, c, q, un::crm.unidade, p from unnest($2::int[], $3::uuid[], $4::uuid[], $5::numeric[], $6::text[], $7::numeric[]) x(i, a, c, q, un, p)`,
    [id, itens.map((_, k) => k + 1), itens.map((i) => i.artigo_id), itens.map((i) => i.cor_id), itens.map((i) => i.quantidade), cat.map((c) => c.unidade), cat.map((c) => c.preco)]);
  await somar(tx, dono, id);
}
export const somar = (tx: Tx, dono: Dono, id: string) =>
  tx.roda(`update crm.${dono} set subtotal = (select coalesce(sum(total), 0) from crm.${dono}_item where ${dono}_id = $1) where id = $1`, [id]);

export async function contaParaVenda(tx: Tx, contaId: string, contatoId: string | null) {
  const c = await tx.um<{ representante_id: string; regiao_id: string }>('select representante_id, regiao_id from crm.conta where id = $1 and ativa', [contaId]);
  if (!c) throw new BadRequestException({ mensagem: 'Confira os campos destacados.', campos: { conta_id: 'Escolha um cliente ativo.' } });
  if (contatoId && !(await tx.um('select 1 from crm.contato where id = $1 and conta_id = $2 and anonimizado_em is null', [contatoId, contaId])))
    throw new BadRequestException({ mensagem: 'Confira os campos destacados.', campos: { contato_id: 'O contato não é deste cliente.' } });
  return c;
}
