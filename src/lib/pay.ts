import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import { USDC_MINT } from "./format";

const USDC = new PublicKey(USDC_MINT);

/** Direct USDC transfer to the host. Creates the host's USDC account if missing (payer covers rent). */
export function buildDirectUsdcTx(payer: PublicKey, hostWallet: string, amountAtomic: string): Transaction {
  const host = new PublicKey(hostWallet);
  const from = getAssociatedTokenAddressSync(USDC, payer);
  const to = getAssociatedTokenAddressSync(USDC, host, true);
  return new Transaction().add(
    createAssociatedTokenAccountIdempotentInstruction(payer, to, host, USDC),
    createTransferCheckedInstruction(from, USDC, to, payer, BigInt(amountAtomic), 6),
  );
}

export function decodeSwapTx(base64: string): VersionedTransaction {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return VersionedTransaction.deserialize(bytes);
}

export function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/reject|denied|cancel/i.test(msg)) return "You cancelled the payment in your wallet.";
  if (/insufficient/i.test(msg)) return "Your balance isn't enough to cover this payment and network fees.";
  return msg || "Payment failed. Please try again.";
}
