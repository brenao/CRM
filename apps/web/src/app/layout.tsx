import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import './globals.css';

export const metadata: Metadata = { title: { default: 'Rosset CRM', template: '%s · Rosset CRM' }, icons: '/icone.svg', robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: '#101B2E' };
export default async function Raiz({ children }: { children: React.ReactNode }) {
  await connection();
  return <html lang="pt-BR"><body>{children}</body></html>;
}
