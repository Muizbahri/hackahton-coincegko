"use client";

import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { Wallet } from "lucide-react";
import { Button, Card } from "./ui";

export default function WalletConnectPrompt() {
  const { setVisible } = useWalletModal();
  return (
    <Card className="space-y-3 text-center">
      <p className="text-slate-600">Connect your wallet to see which tokens you can pay with.</p>
      <Button onClick={() => setVisible(true)} className="w-full"><Wallet size={18} /> Connect wallet</Button>
    </Card>
  );
}
