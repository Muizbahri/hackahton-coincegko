import type { Metadata } from "next";
import "./globals.css";
import SolanaProviders from "@/components/SolanaProviders";
import Header from "@/components/Header";

export const metadata: Metadata = {
  title: "SplitChain — split bills, pay with any token",
  description: "Split a bill in your local currency. Friends pay with any Solana token, you receive exact USDC.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        <SolanaProviders>
          <Header />
          <main className="flex flex-1 flex-col">{children}</main>
        </SolanaProviders>
      </body>
    </html>
  );
}
