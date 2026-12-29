'use client';
import { FileAudio, FileText } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { enviarArquivos } from '@/lib/foto';
import { tamanho } from '@/lib/formato';
import { Falha } from './form';

export const ACEITA = 'image/*,application/pdf,audio/*';
export function Fotos({ itens, base }: { itens: { id: string; nome: string; tipo: string; tamanho: number; autor?: string }[]; base: string }) {
  if (!itens.length) return <p className="vazio">Nenhum arquivo ainda.</p>;
  return <div className="fotos">{itens.map((a) => <a key={a.id} href={`/api${base}/${a.id}`} target="_blank" rel="noreferrer">{/* eslint-disable-next-line @next/next/no-img-element */}{a.tipo.startsWith('image/') ? <img src={`/api${base}/${a.id}`} alt={a.nome} loading="lazy" /> : a.tipo.startsWith('audio/') ? <FileAudio size={40} aria-hidden /> : <FileText size={40} aria-hidden />}<span>{a.nome}</span><small>{tamanho(a.tamanho)}{a.autor && `, ${a.autor}`}</small></a>)}</div>;
}
export function Anexar({ rota }: { rota: string }) {
  const router = useRouter(), [ocupado, setOcupado] = useState(false), [erro, setErro] = useState('');
  return <div className="pilha"><label className="campo"><span>{ocupado ? 'Enviando...' : 'Adicionar fotos, PDF ou áudio'}</span><input type="file" multiple accept={ACEITA} disabled={ocupado} onChange={async (e) => {
    const c = e.currentTarget, l = [...(c.files ?? [])]; if (!l.length) return;
    setOcupado(true); setErro(''); const f = await enviarArquivos(rota, l); setOcupado(false); c.value = ''; setErro(f.join(' ')); router.refresh();
  }} /><small>Até 10 MB cada. A localização da foto é removida.</small></label><Falha erro={erro} /></div>;
}
