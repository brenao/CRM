'use client';
import { BadgeCheck, Bell, Building2, ChartNoAxesColumn, Filter, Megaphone, MessageSquareWarning, PlugZap, ClipboardList, FileText, History, House, KeyRound, LogOut, MapPinned, Menu as Burger, Package, Settings, Tags, Upload, UserCog } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { enviar } from '@/lib/enviar';

const ICONE = { inicio: House, clientes: Building2, propostas: FileText, pedidos: ClipboardList, aprovacoes: BadgeCheck, lotes: Package, artigos: Tags, equipe: MapPinned, usuarios: UserCog, importar: Upload, configuracoes: Settings, auditoria: History, casos: MessageSquareWarning, perdas: ChartNoAxesColumn, leads: Megaphone, funil: Filter, integracoes: PlugZap };
export type Grupo = { titulo: string; itens: { href: string; rotulo: string; icone: keyof typeof ICONE; conta?: number }[] };

export function Menu({ grupos, nome, perfil, avisos }: { grupos: Grupo[]; nome: string; perfil: string; avisos: number }) {
  const rota = usePathname(), [aberto, setAberto] = useState(false);
  useEffect(() => setAberto(false), [rota]);
  const partes = nome.split(' ');
  return (
    <aside className={`lado ${aberto ? 'aberto' : ''}`}>
      <div className="marca"><span>Rosset <span>CRM</span></span><span className="menu-topo"><Link className="sino" href="/avisos" aria-label={avisos ? `${avisos} avisos por ler` : 'Avisos'}><Bell size={20} aria-hidden />{avisos > 0 && <b aria-hidden>{avisos > 99 ? '99+' : avisos}</b>}</Link><button type="button" className="menu-botao" aria-label="Abrir ou fechar menu" aria-expanded={aberto} onClick={() => setAberto(!aberto)}><Burger size={20} aria-hidden /></button></span></div>
      <div className="quem dobra"><span className="avatar" aria-hidden>{partes[0]?.[0]}{partes.length > 1 ? partes.at(-1)?.[0] : ''}</span><span><strong>{nome}</strong><br /><small>{perfil}</small></span></div>
      <nav className="menu dobra" aria-label="Menu principal">
        {grupos.map((g) => <div key={g.titulo}><h2>{g.titulo}</h2>{g.itens.map((i) => { const I = ICONE[i.icone]; const atual = i.href === '/' ? rota === '/' : rota === i.href || rota.startsWith(`${i.href}/`); return <Link key={i.href} href={i.href} aria-current={atual ? 'page' : undefined}><I size={18} aria-hidden />{i.rotulo}{!!i.conta && <span className="conta" aria-label={`${i.conta} pendentes`}>{i.conta}</span>}</Link>; })}</div>)}
        <div className="fim"><Link href="/seguranca"><KeyRound size={18} aria-hidden />Senha e segurança</Link><button type="button" onClick={async () => { await enviar('POST', '/auth/sign-out', {}); location.assign('/entrar'); }}><LogOut size={18} aria-hidden />Sair</button></div>
      </nav>
    </aside>
  );
}
