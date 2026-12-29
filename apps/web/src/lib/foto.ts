'use client';
import { enviar } from './enviar';

/** Reduz a foto antes de enviar: gasta menos dados no celular e remove a localização gravada pela câmera. */
export async function prepararArquivo(f: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(f.type) || f.size < 300_000) return f;
  try {
    const img = await createImageBitmap(f), k = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.82));
    return b ? new File([b], f.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : f;
  } catch { return f; }
}
/** Envia um por vez. Devolve o que falhou, para a pessoa saber o que repetir. */
export async function enviarArquivos(rota: string, arquivos: File[]) {
  const falhas: string[] = [];
  for (const a of arquivos) { const d = new FormData(); d.append('arquivo', await prepararArquivo(a)); const r = await enviar('POST', rota, d); if (!r.ok) falhas.push(`${a.name}: ${r.erro}`); }
  return falhas;
}
