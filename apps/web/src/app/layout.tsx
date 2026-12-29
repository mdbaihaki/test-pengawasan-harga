import type { Metadata } from 'next';
import { Inter, Plus_Jakarta_Sans, Quantico } from 'next/font/google';
import './globals.css';
import { ReactQueryProvider } from '@/lib/react-query';

const inter = Inter({ subsets: ['latin'] });

// Fonts of the price-range card (Kad Julat Harga).
const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});
const quantico = Quantico({
  subsets: ['latin'],
  weight: ['400', '700'],
  variable: '--font-quantico',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Dashboard Pengawasan Harga',
  description: 'Dashboard Pengawasan Harga FAMA',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ms" suppressHydrationWarning>
      <body className={`${inter.className} ${jakarta.variable} ${quantico.variable} antialiased`}>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('kiro-theme')==='dark'){document.documentElement.classList.add('dark')}}catch(e){}",
          }}
        />
        <ReactQueryProvider>{children}</ReactQueryProvider>
      </body>
    </html>
  );
}
