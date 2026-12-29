import { ORIGEM, SEGMENTO, UFS } from '@/lib/formato';
import type { CampoForm } from '@/ui/formulario';
export const camposLead = (l: any = {}): CampoForm[] => [
  { n: 'empresa', r: 'Empresa', valor: l.empresa }, { n: 'cnpj', r: 'CNPJ', valor: l.cnpj, livre: true, max: 20, ajuda: 'Obrigatório só para virar cliente.' }, { n: 'contato', r: 'Contato', valor: l.contato, max: 120 },
  { n: 'telefone', r: 'Telefone', tipo: 'telefone', valor: l.telefone, livre: true, max: 30 }, { n: 'email', r: 'E-mail', tipo: 'email', valor: l.email, livre: true }, { n: 'cidade', r: 'Cidade', valor: l.cidade, livre: true, max: 120 }, { n: 'uf', r: 'Estado', tipo: 'escolha', opcoes: UFS.map((u) => [u, u]), valor: l.uf },
  { n: 'segmento', r: 'Segmento', tipo: 'escolha', opcoes: Object.entries(SEGMENTO), valor: l.segmento, livre: true }, { n: 'volume_estimado', r: 'Volume estimado por ano (R$)', tipo: 'numero', valor: l.volume_estimado, livre: true }, { n: 'tecido', r: 'Tecidos de interesse', valor: l.tecido, livre: true },
  { n: 'mensagem', r: 'Observação', tipo: 'area', valor: l.mensagem, livre: true, max: 2000 }];
export const origem: CampoForm = { n: 'origem', r: 'Origem', tipo: 'escolha', opcoes: Object.entries(ORIGEM).filter(([v]) => v !== 'site') };
