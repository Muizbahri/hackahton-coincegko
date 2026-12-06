"use client";

import { useCallback, useMemo, type ReactNode } from "react";
import type { WalletError } from "@solana/wallet-adapter-base";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-wallets";
import "@solana/wallet-adapter-react-ui/styles.css";

export const RPC_URL = process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() ?? "";

// Phantom, Backpack, and other Wallet Standard wallets are auto-detected by WalletProvider.
export default function SolanaProviders({ children }: { children: ReactNode }) {
  const wallets = useMemo(() => [new SolflareWalletAdapter()], []);

  const handleWalletError = useCallback((error: WalletError) => {
    const msg = error.message || "";
    if (/reject|denied|cancel|user declined/i.test(msg)) {
      return;
    }
    console.warn("[wallet]", error.name, msg);
  }, []);

  if (!RPC_URL) {
    throw new Error(
      "NEXT_PUBLIC_SOLANA_RPC_URL is not configured. Set it in your .env file.",
    );
  }

  return (
    <ConnectionProvider endpoint={RPC_URL}>
      <WalletProvider
        wallets={wallets}
        autoConnect={false}
        onError={handleWalletError}
      >
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
