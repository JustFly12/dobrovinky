import type { Metadata } from 'next';
import '@fontsource/gelasio/400.css';
import '@fontsource/arimo/400.css';
import '@fontsource/arimo/700.css';
import './shell-tokens.css';
import './global.css';
import { Footer, Header } from './shell';

export const metadata: Metadata = { title: 'Dobrovinky', robots: { index: false, follow: false } };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="cs"><body id="top"><Header />{children}<Footer /></body></html>;
}
