import { VersionedTransaction } from "@solana/web3.js";
import { ApiError } from "./api";

/** Browser-safe base64 decoder for Solana VersionedTransaction (v0). */
export function deserializeVersionedTx(base64: string): VersionedTransaction {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return VersionedTransaction.deserialize(bytes);
}

export function friendlyError(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case "SELF_PAYMENT_NOT_ALLOWED":
        return "You are connected with the Host's wallet. Switch to a friend's wallet to pay this share.";
      case "ALREADY_PAID":
        return "This share has already been settled.";
      case "HOST_USDC_ATA_MISSING":
        return "The Host's wallet hasn't initialized a USDC account yet. Pay directly with USDC (which sets it up automatically) or ask the Host to receive a tiny amount of USDC first.";
      case "JUPITER_NO_ROUTE":
        return "No swap route is available for this token right now. Please select another eligible token or USDC.";
      case "INSUFFICIENT_USDC_BALANCE":
        return "Your wallet doesn't have enough USDC to cover this share.";
      case "TX_NOT_FOUND":
        return "Your transaction is still confirming on Solana. Please wait a few seconds and try again.";
      case "TX_FAILED_ON_CHAIN":
        return "The transaction reverted on Solana. No share was marked paid — please try again.";
      case "TX_SIGNATURE_REPLAY":
        return "This transaction signature has already been used for another payment.";
      case "COINGECKO_RATE_LIMITED":
      case "JUPITER_RATE_LIMITED":
        return "Market data is temporarily rate-limited. Please retry in a few seconds.";
      default:
        return e.message || "Payment failed. Please try again.";
    }
  }

  const msg = e instanceof Error ? e.message : String(e);
  if (/reject|denied|cancel|user declined/i.test(msg)) {
    return "You cancelled the payment in your wallet.";
  }
  if (/block height exceeded|expired/i.test(msg)) {
    return "Your transaction expired before confirming on Solana. Please try again.";
  }
  if (/insufficient/i.test(msg)) {
    return "Your balance isn't enough to cover this payment and network fees.";
  }
  return msg || "Payment failed. Please try again.";
}
