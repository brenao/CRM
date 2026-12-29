import { parentPort, workerData, Worker } from 'node:worker_threads';
import { parse } from 'csv-parse/sync';
import { readSheet } from 'read-excel-file/node';

export const MAX_LINHAS = 10_000;
export class ErroPlanilha extends Error {}

/** Soma o tamanho descompactado declarado no zip, para recusar arquivos-bomba antes de abrir. */
export function tamanhoReal(b: Buffer) {
  let i = b.length - 22;
  while (i >= 0 && b.readUInt32LE(i) !== 0x06054b50) i--;
  if (i < 0) throw new ErroPlanilha('O arquivo não é uma planilha .xlsx válida.');
  const n = b.readUInt16LE(i + 10);
  let p = b.readUInt32LE(i + 16), soma = 0;
  for (let k = 0; k < n; k++) {
    if (p + 46 > b.length || b.readUInt32LE(p) !== 0x02014b50) throw new ErroPlanilha('O arquivo está corrompido.');
    soma += b.readUInt32LE(p + 24);
    p += 46 + b.readUInt16LE(p + 28) + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return soma;
}

const celula = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10).split('-').reverse().join('/');
  if (typeof v === 'number') return (Number.isInteger(v) ? v.toFixed(0) : String(Number(v.toPrecision(12)))).replace('.', ',');
  return String(v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 500);
};

async function ler(b: Buffer): Promise<string[][]> {
  if (b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4]))) {
    if (tamanhoReal(b) > 80 * 1024 * 1024) throw new ErroPlanilha('A planilha é grande demais. Divida em partes.');
    return ((await readSheet(b)) as unknown[][]).map((l) => l.map(celula));
  }
  if (b.includes(0)) throw new ErroPlanilha('Envie um arquivo .xlsx ou .csv.');
  let s: string;
  try { s = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { s = new TextDecoder('windows-1252').decode(b); }
  const cab = s.split(/\r?\n/, 1)[0] ?? '';
  const sep = [';', '\t', ','].sort((x, y) => cab.split(y).length - cab.split(x).length)[0]!;
  return (parse(s, { delimiter: sep, bom: true, relax_column_count: true, relax_quotes: true, skip_empty_lines: false, to: MAX_LINHAS + 2 }) as string[][]).map((l) => l.map(celula));
}

/** O arquivo vem de fora: é lido em uma linha de execução separada, com memória e tempo limitados. */
export function lerPlanilha(b: Buffer): Promise<string[][]> {
  return new Promise((ok, erro) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { crm: true, b }, resourceLimits: { maxOldGenerationSizeMb: 384 }, env: {} });
    const t = setTimeout(() => { void w.terminate(); erro(new ErroPlanilha('A planilha demorou demais para abrir. Divida em partes.')); }, 20_000);
    w.once('message', (m: { linhas?: string[][]; erro?: string }) => { clearTimeout(t); m.linhas ? ok(m.linhas) : erro(new ErroPlanilha(m.erro)); });
    w.once('error', () => { clearTimeout(t); erro(new ErroPlanilha('Não conseguimos abrir esta planilha.')); });
  });
}

if (parentPort && workerData?.crm) {
  ler(Buffer.from(workerData.b)).then(
    (linhas) => parentPort!.postMessage({ linhas }),
    (e) => parentPort!.postMessage({ erro: e instanceof ErroPlanilha ? e.message : 'Não conseguimos abrir esta planilha.' }));
}
