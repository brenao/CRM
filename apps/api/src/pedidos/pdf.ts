import PDFDocument from 'pdfkit';

const brl = (v: string) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');
const preco = (v: string) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 4 }).replace(/\u00a0/g, ' ');
const num = (v: string) => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const data = (v: string) => v.slice(0, 10).split('-').reverse().join('/');
// As fontes padrão do PDF cobrem o português. O que estiver fora disso vira "?" em vez de quebrar o arquivo.
const t = (v: unknown) => String(v ?? '').replace(/[^\x20-\x7e\u00a0-\u00ff\n–—‘’“”•€]/g, '?');

export function pdfProposta(p: any): Promise<Buffer> {
  return new Promise((ok, erro) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true, info: { Title: `Proposta ${p.numero}`, Author: 'Rosset' } });
    const partes: Buffer[] = [];
    doc.on('data', (b: Buffer) => partes.push(b)).on('end', () => ok(Buffer.concat(partes))).on('error', erro);
    const E = 48, L = doc.page.width - 96, cinza = '#56627A', tinta = '#172033';
    doc.font('Helvetica-Bold').fontSize(18).fillColor(tinta).text('Rosset', E, 48);
    doc.font('Helvetica-Bold').fontSize(13).text(`Proposta ${p.numero}`, E, 50, { width: L, align: 'right' });
    doc.font('Helvetica').fontSize(9.5).fillColor(cinza).text(`Válida até ${data(p.validade)}`, E, 68, { width: L, align: 'right' });
    doc.moveTo(E, 90).lineTo(E + L, 90).strokeColor('#DFE4EC').stroke();
    let y = 104;
    const campo = (rotulo: string, valor: string, x: number, w: number) => {
      doc.font('Helvetica').fontSize(8.5).fillColor(cinza).text(rotulo, x, y);
      doc.fontSize(10.5).fillColor(tinta).text(t(valor), x, y + 12, { width: w });
      return doc.y;
    };
    y = Math.max(campo('Cliente', `${p.razao_social}\nCNPJ ${p.cnpj.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5')}\n${p.cidade}, ${p.uf}`, E, L / 2 - 16), campo('Condição de pagamento', `${p.condicao}\nRepresentante: ${p.representante}${p.contato ? `\nAos cuidados de ${p.contato}` : ''}`, E + L / 2, L / 2)) + 20;

    const colunas = [[E, L * 0.42, 'left'], [E + L * 0.42, L * 0.18, 'right'], [E + L * 0.6, L * 0.19, 'right'], [E + L * 0.79, L * 0.21, 'right']] as const;
    const linha = (v: string[], negrito = false) => {
      doc.font(negrito ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5).fillColor(negrito ? cinza : tinta);
      const h = Math.max(...v.map((s, i) => doc.heightOfString(t(s), { width: colunas[i]![1] - 6 }))) + 10;
      if (y + h > doc.page.height - 120) { doc.addPage(); y = 56; }
      v.forEach((s, i) => doc.text(t(s), colunas[i]![0], y + 5, { width: colunas[i]![1] - 6, align: colunas[i]![2] }));
      y += h;
      doc.moveTo(E, y).lineTo(E + L, y).strokeColor('#DFE4EC').stroke();
    };
    linha(['Artigo e cor', 'Quantidade', 'Preço', 'Total'], true);
    for (const i of p.itens) linha([`${i.artigo}, ${i.cor}`, `${num(i.quantidade)} ${i.unidade}`, preco(i.preco), brl(i.total)]);
    y += 12;
    if (y > doc.page.height - 190) { doc.addPage(); y = 56; }
    const soma = (r: string, v: string, forte = false) => {
      doc.font(forte ? 'Helvetica-Bold' : 'Helvetica').fontSize(forte ? 12 : 10).fillColor(tinta).text(r, E + L * 0.5, y, { width: L * 0.25 }).text(v, E + L * 0.75, y, { width: L * 0.25 - 6, align: 'right' });
      y += forte ? 22 : 17;
    };
    if (Number(p.desconto_pct) > 0) { soma('Subtotal', brl(p.subtotal)); soma('Desconto', `${num(p.desconto_pct)}%`); }
    soma('Total', brl(p.total), true);
    const notas = [p.observacao, p.desconto_acima && p.situacao !== 'aceita' ? 'O desconto desta proposta depende de aprovação interna da Rosset.' : null, 'O lote de cada item é informado na entrega.'].filter(Boolean).join('\n');
    doc.font('Helvetica').fontSize(9.5).fillColor(cinza).text(t(notas), E, y + 14, { width: L });
    doc.end();
  });
}
