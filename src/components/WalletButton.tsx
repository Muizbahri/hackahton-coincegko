"use client";

import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { useWallet } from "@solana/wallet-adapter-react";

export default function WalletButton() {
  const { publicKey, connected, connecting, wallet } = useWallet();
  const address = publicKey?.toBase58();

  return (
    <WalletMultiButton>
      {connected && address ? (
        <>
          {address.slice(0, 4)}..{address.slice(-4)}
          <span className="wallet-connected-dot" role="img" aria-label="Connected" />
        </>
      ) : connecting ? "Connecting…" : wallet ? "Connect" : "Connect wallet"}
    </WalletMultiButton>
  );
}
