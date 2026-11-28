import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Dobrovinky', robots: { index: false, follow: false } };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="cs"><body>{children}</body></html>;
}
