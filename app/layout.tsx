import type { Metadata, Viewport } from 'next';
// Self-hosted variable fonts (SIL Open Font License; see README credits). Anek has width and
// weight axes ("standard"); Hanken Grotesk and JetBrains Mono use weight only.
import '@fontsource-variable/anek-latin/standard.css';
import '@fontsource-variable/anek-tamil/standard.css';
import '@fontsource-variable/anek-devanagari/standard.css';
import '@fontsource-variable/hanken-grotesk';
import '@fontsource-variable/jetbrains-mono';
import './globals.css';
import { RegisterSW } from './components/RegisterSW';

export const metadata: Metadata = {
  title: 'GestureTalk – sign glove that speaks for people who cannot',
  description: 'A sensor glove and app that learn the personal signs of people who cannot speak (ALS, stroke, ICU) and translate them into speech. Offline and open hardware.',
  manifest: '/manifest.json',
  appleWebApp: { capable: true, statusBarStyle: 'default', title: 'GestureTalk' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  themeColor: [
    { color: '#f2eee5' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <RegisterSW />
      </body>
    </html>
  );
}
