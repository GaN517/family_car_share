import type { MetadataRoute } from 'next';

/** ホーム画面に追加したときのアプリ名・アイコン（Android / iOS 共通） */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Family Car Share',
    short_name: 'Car Share',
    start_url: '/',
    display: 'standalone',
    background_color: '#f4f6fb',
    theme_color: '#0a84ff',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
