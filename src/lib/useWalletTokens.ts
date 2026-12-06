"use client";

import { useCallback, useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { api, USE_MOCK } from "@/lib/api";
import { SOL_MINT, USDC_MINT } from "@/lib/format";
import type { EligibleToken, WalletToken } from "@/lib/types";

/** Reads SOL + SPL balances from the connected wallet, then asks the backend which are eligible. */
export function useWalletTokens(billId: string, participantId: string | null) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const [tokens, setTokens] = useState<EligibleToken[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const scan = useCallback(async () => {
    if (!publicKey || !participantId) return;
    setLoading(true);
    setError(null);
    try {
      // Mock mode: fake wallet contents so no RPC is needed.
      const [lamports, accounts] = USE_MOCK
        ? [2e9, { value: [] as Awaited<ReturnType<typeof connection.getParsedTokenAccountsByOwner>>["value"] }]
        : await Promise.all([
            connection.getBalance(publicKey),
            connection.getParsedTokenAccountsByOwner(publicKey, { programId: TOKEN_PROGRAM_ID }),
          ]);
      const list: WalletToken[] = [{ mint: SOL_MINT, symbol: "SOL", uiAmount: lamports / 1e9, decimals: 9 }];
      if (USE_MOCK) {
        list.push(
          { mint: USDC_MINT, symbol: "USDC", uiAmount: 1000, decimals: 6 },
          { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", symbol: "JUP", uiAmount: 5000, decimals: 6 },
          { mint: "RUGxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", symbol: "RUG", uiAmount: 99999, decimals: 6 },
        );
      }
      for (const { account } of accounts.value) {
        const info = account.data.parsed.info;
        const ui = info.tokenAmount.uiAmount as number | null;
        if (ui && ui > 0) list.push({ mint: info.mint, uiAmount: ui, decimals: info.tokenAmount.decimals });
      }
      const res = await api.eligibility(billId, participantId, list.filter((t) => t.uiAmount > 0));
      setTokens(res.sort((a, b) => Number(b.eligible) - Number(a.eligible) || (b.valueUsd ?? 0) - (a.valueUsd ?? 0)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read your wallet. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [connection, publicKey, billId, participantId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    scan();
  }, [scan]);

  return { tokens, loading, error, rescan: scan };
}
