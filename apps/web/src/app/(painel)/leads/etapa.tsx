import { LEAD } from '@/lib/formato';
export const EtapaLead = ({ s }: { s: string }) => <span className={`e ${{ novo: 'laranja', em_contato: 'azul', qualificado: 'azul', convertido: 'verde' }[s] ?? ''}`}>{LEAD[s]}</span>;
