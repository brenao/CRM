import type { MetadataRoute } from 'next';
export default function manifest(): MetadataRoute.Manifest {
  return { name: 'Rosset CRM', short_name: 'CRM', lang: 'pt-BR', start_url: '/', display: 'standalone', background_color: '#F4F6F9', theme_color: '#101B2E', icons: [{ src: '/icone.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }] };
}
