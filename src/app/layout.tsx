import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";
import SolanaProviders from "@/components/SolanaProviders";
import Header from "@/components/Header";
import CoinGeckoBadge from "@/components/CoinGeckoBadge";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "SplitChain — split bills, pay with any token",
  description: "Split a bill in your local currency. Friends pay with any Solana token, you receive exact USDC.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-slate-50 text-slate-900">
        <SolanaProviders>
          <Header />
          <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-6">{children}</main>
          <footer className="border-t border-slate-200 py-6 text-center">
            <CoinGeckoBadge />
          </footer>
        </SolanaProviders>
      </body>
    </html>
  );
}
