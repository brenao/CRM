import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';

export const LIMITE_ANEXO = 10 * 1024 * 1024;
/** O tipo vem do conteúdo, nunca do nome nem do que o navegador diz. Fora desta lista, não entra. */
export function tipoDoArquivo(b: Buffer): string | null {
  const t = (de: number, ate: number) => b.subarray(de, ate).toString('latin1');
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (t(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (t(0, 4) === 'RIFF' && t(8, 12) === 'WEBP') return 'image/webp';
  if (t(0, 5) === '%PDF-') return 'application/pdf';
  if (t(0, 3) === 'ID3' || (b[0] === 0xff && [0xfb, 0xf3, 0xf2].includes(b[1]!))) return 'audio/mpeg';
  if (t(4, 8) === 'ftyp' && /^(M4A |M4B |mp42|isom|dash)/.test(t(8, 12))) return 'audio/mp4';
  if (t(0, 4) === 'OggS') return 'audio/ogg';
  if (t(0, 4) === 'RIFF' && t(8, 12) === 'WAVE') return 'audio/wav';
  if (b.length > 4 && b.readUInt32BE(0) === 0x1a45dfa3) return 'audio/webm';
  return null;
}
export const nomeSeguro = (n: string) => n.normalize('NFC').replace(/[\x00-\x1f\x7f"\\/<>:|?*\u202a-\u202e\u2066-\u2069]/g, '_').trim().slice(-160) || 'arquivo';

export function conferirArquivo(f: Express.Multer.File | undefined) {
  if (!f?.buffer?.length) throw new BadRequestException({ mensagem: 'Escolha um arquivo.' });
  const tipo = tipoDoArquivo(f.buffer);
  if (!tipo) throw new BadRequestException({ mensagem: 'Envie foto (JPG, PNG ou WebP), PDF ou áudio.' });
  // O multer entrega o nome em latin1; volta para UTF-8.
  return { tipo, nome: nomeSeguro(Buffer.from(f.originalname, 'latin1').toString('utf8')), tamanho: f.buffer.length, resumo: createHash('sha256').update(f.buffer).digest('hex'), conteudo: f.buffer };
}

/** Entrega sem deixar o navegador interpretar o arquivo como página. */
export function entregarArquivo(res: import('express').Response, a: { nome: string; tipo: string; conteudo: Buffer }) {
  const ver = a.tipo.startsWith('image/') || a.tipo.startsWith('audio/');
  res.set({
    'content-type': a.tipo, 'content-length': String(a.conteudo.length), 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox", 'cache-control': 'private, no-store',
    'content-disposition': `${ver ? 'inline' : 'attachment'}; filename="${a.nome.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(a.nome).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16))}`,
  });
  res.end(a.conteudo);
}
