import type { Metadata, Viewport } from 'next';
import { APP_CANVAS } from '@snouty/ui/tokens';
import { Figtree, IBM_Plex_Mono } from 'next/font/google';
import { THEME_INIT_SCRIPT } from '../components/theme-toggle';
import { LOCALE_INIT_SCRIPT, LocaleProvider } from '../components/locale';
import { IllustrationSprite } from '../components/illustration/illustration';
import './globals.css';

/**
 * Font di-host sendiri (SPEC §16). `next/font/google` mengunduh berkasnya saat
 * build dan menyajikannya dari domain kita — nol permintaan ke Google saat
 * runtime, sehingga CSP bisa dibuat ketat tanpa pengecualian.
 *
 * Figtree untuk seluruh antarmuka (DD-02); mono hanya untuk gambar teknik dan back-office.
 */
const sans = Figtree({
  subsets: ['latin'],
  variable: '--font-figtree',
  display: 'swap',
});

const mono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-ibm-plex-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'SNOUTY — Pralon Pipe Solution Assistant',
  description: 'Asisten solusi perpipaan Pralon.',
  // Nama di bawah ikon layar utama iPhone, dan dibuka tanpa bilah Safari. iOS tidak membaca
  // manifest untuk dua hal ini.
  appleWebApp: { capable: true, title: 'SNOUTY', statusBarStyle: 'default' },
};

/**
 * Bilah status ponsel mengikuti warna kanvas, terang dan gelap, supaya aplikasi yang dipasang
 * tidak bertepi warna browser. `viewport-fit=cover` tidak dipakai: tata letaknya belum
 * memperhitungkan poni layar.
 */
export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: APP_CANVAS.light },
    { media: '(prefers-color-scheme: dark)', color: APP_CANVAS.dark },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        {/* Tema sebelum cat pertama — string statis milik kita, bukan keluaran model. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {/* Bahasa juga sebelum cat pertama — string statis milik kita. */}
        <script dangerouslySetInnerHTML={{ __html: LOCALE_INIT_SCRIPT }} />
      </head>
      <body>
        <IllustrationSprite />
        <LocaleProvider>{children}</LocaleProvider>
      </body>
    </html>
  );
}
