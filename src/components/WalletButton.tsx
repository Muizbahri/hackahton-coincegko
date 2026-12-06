"use client";

import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";

export default function WalletButton() {
  return (
    <WalletMultiButton
      style={{ height: 40, fontSize: 14, borderRadius: 12, background: "#4f46e5", padding: "0 16px" }}
    />
  );
}
