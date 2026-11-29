import type { Metadata } from 'next';
import { JetBrains_Mono, Space_Grotesk, Geist } from 'next/font/google';
import 'mapbox-gl/dist/mapbox-gl.css';
import './globals.css';
import { cn } from "@/lib/utils";

const geist = Geist({ subsets: ['latin'], variable: '--font-sans' });

const display = Space_Grotesk({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
});

const mono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Rawi — Bicol Utility Storm Predictor',
  description:
    'Deterministic cascading storm risk modeling for electricity, water, and internet connectivity across the Bicol Region (Region V).',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={cn("dark", mono.variable, display.variable, "font-sans", geist.variable)}>
      <body className="bg-[#0B0F14] text-[#F3F6FA] antialiased selection:bg-amber-500/30 selection:text-amber-100">
        {children}
      </body>
    </html>
  );
}
