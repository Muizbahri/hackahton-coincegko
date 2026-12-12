import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
  type ParsedAccountData,
  type ParsedTransactionWithMeta,
  type TokenBalance,
} from "@solana/web3.js";

/** Solana Mainnet-Beta Circle USDC mint address (6 decimals). */
export const SOLANA_USDC_MINT_ADDRESS =
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOLANA_USDC_DECIMALS = 6;
export const SOLANA_USDC_ATOMIC_MULTIPLIER = 1_000_000;

/** Native SOL / Wrapped SOL mint address (9 decimals) used by Jupiter & CoinGecko Onchain API. */
export const SOLANA_WRAPPED_SOL_MINT_ADDRESS =
  "So11111111111111111111111111111111111111112";
export const SOLANA_WRAPPED_SOL_DECIMALS = 9;

export const SOLANA_USDC_MINT = new PublicKey(SOLANA_USDC_MINT_ADDRESS);

const DEFAULT_RPC_TIMEOUT_MS = 8_000;
const VERIFY_TX_RETRY_COUNT = 2;
const VERIFY_TX_RETRY_DELAY_MS = 1_200;

export class SolanaRpcError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 503, code = "SOLANA_RPC_ERROR") {
    super(message);
    this.name = "SolanaRpcError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class SolanaPaymentError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 400, code = "PAYMENT_ERROR") {
    super(message);
    this.name = "SolanaPaymentError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

let cachedConnection: { url: string; connection: Connection } | null = null;

export function getSolanaRpcUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim();
  if (!configured) {
    throw new SolanaRpcError(
      "Solana RPC URL is not configured (NEXT_PUBLIC_SOLANA_RPC_URL).",
      503,
      "SOLANA_RPC_NOT_CONFIGURED",
    );
  }
  return configured;
}

export function getSolanaConnection(): Connection {
  const rpcUrl = getSolanaRpcUrl();
  if (cachedConnection && cachedConnection.url === rpcUrl) {
    return cachedConnection.connection;
  }

  const connection = new Connection(rpcUrl, "confirmed");
  cachedConnection = { url: rpcUrl, connection };
  return connection;
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
    });
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/**
 * Validates that a string is a canonical Base58 Solana public key.
 */
export function isValidSolanaAddress(address: string): boolean {
  const trimmed = address.trim();
  if (trimmed.length < 32 || trimmed.length > 44) {
    return false;
  }

  try {
    const pubkey = new PublicKey(trimmed);
    return pubkey.toBase58() === trimmed;
  } catch {
    return false;
  }
}

const BASE58_ALPHABET =
  "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function decodeBase58ByteLength(input: string): number | null {
  let leadingZeros = 0;
  while (leadingZeros < input.length && input[leadingZeros] === "1") {
    leadingZeros++;
  }

  const bytes: number[] = [];
  for (let i = leadingZeros; i < input.length; i++) {
    const value = BASE58_ALPHABET.indexOf(input[i]);
    if (value < 0) return null;

    let carry = value;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }

  return leadingZeros + bytes.length;
}

/**
 * Validates Base58 encoding and exact 64-byte Ed25519 length for a Solana transaction signature.
 */
export function isValidSolanaSignature(signature: string): boolean {
  const trimmed = signature.trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,96}$/.test(trimmed)) {
    return false;
  }
  return decodeBase58ByteLength(trimmed) === 64;
}

/**
 * Deterministically derives the Associated Token Account (ATA) for USDC.
 * Uses allowOwnerOffCurve=true so PDA/multisig wallets (e.g. Squads) also work.
 */
export function deriveUsdcAta(walletAddress: string): string {
  const owner = new PublicKey(walletAddress);
  const ata = getAssociatedTokenAddressSync(
    SOLANA_USDC_MINT,
    owner,
    true,
    TOKEN_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID,
  );
  return ata.toBase58();
}

export interface HostUsdcAtaCheckResult {
  hostUsdcAta: string;
  exists: boolean;
  checkUnavailable: boolean;
}

/**
 * Derives the Host's USDC ATA and checks on Solana RPC whether it is already initialized.
 * Fails gracefully (checkUnavailable: true) if the RPC is temporarily unreachable.
 */
export async function checkHostUsdcAta(
  hostWallet: string,
  timeoutMs = 5_000,
): Promise<HostUsdcAtaCheckResult> {
  const hostUsdcAta = deriveUsdcAta(hostWallet);
  const ataPubkey = new PublicKey(hostUsdcAta);
  const connection = getSolanaConnection();

  try {
    const accountInfo = await withTimeout(
      connection.getAccountInfo(ataPubkey, "confirmed"),
      timeoutMs,
      "Solana RPC timeout while checking Host USDC ATA",
    );

    const exists =
      accountInfo !== null && accountInfo.owner.equals(TOKEN_PROGRAM_ID);

    return {
      hostUsdcAta,
      exists,
      checkUnavailable: false,
    };
  } catch (error) {
    console.warn(
      "[solana] Unable to verify Host USDC ATA on RPC:",
      error instanceof Error ? error.message : "Unknown RPC error",
    );
    return {
      hostUsdcAta,
      exists: false,
      checkUnavailable: true,
    };
  }
}

export function getSolscanTxUrl(txSignature: string): string {
  return `https://solscan.io/tx/${encodeURIComponent(txSignature)}`;
}

/**
 * Converts a decimal USDC value (e.g. "12.345678") to exact 6-decimal atomic units ("12345678")
 * using string arithmetic to avoid IEEE-754 floating-point drift.
 */
export function usdcDecimalToAtomicString(value: string | number): string {
  const normalized =
    typeof value === "number" ? value.toFixed(SOLANA_USDC_DECIMALS) : value.trim();

  const [rawInt = "0", rawFrac = ""] = normalized.split(".");
  const cleanInt = rawInt.replace(/^0+(?=\d)/, "") || "0";
  const paddedFrac = rawFrac
    .slice(0, SOLANA_USDC_DECIMALS)
    .padEnd(SOLANA_USDC_DECIMALS, "0");

  const combined = `${cleanInt}${paddedFrac}`.replace(/^0+(?=\d)/, "");
  return combined || "0";
}

/**
 * Formats a raw integer token amount (e.g. "100000000" with 9 decimals) into a clean
 * human-readable decimal string ("0.1") using BigInt arithmetic.
 */
export function formatRawAmountToDecimalString(
  rawAmount: string,
  decimals: number,
): string {
  const trimmed = rawAmount.trim();
  if (!/^\d+$/.test(trimmed)) {
    return trimmed;
  }

  const amount = BigInt(trimmed);
  if (decimals <= 0) {
    return amount.toString();
  }

  const divisor = BigInt(10) ** BigInt(decimals);
  const whole = amount / divisor;
  const remainder = amount % divisor;

  if (remainder === BigInt(0)) {
    return whole.toString();
  }

  const frac = remainder
    .toString()
    .padStart(decimals, "0")
    .replace(/0+$/, "");

  return `${whole.toString()}.${frac}`;
}

export interface RawWalletTokenBalance {
  mint: string;
  decimals: number;
  rawBalance: string;
  balance: number;
  isNativeSol: boolean;
  isUsdc: boolean;
}

function isParsedAccountData(data: unknown): data is ParsedAccountData {
  return (
    typeof data === "object" &&
    data !== null &&
    "parsed" in data &&
    typeof (data as ParsedAccountData).parsed === "object"
  );
}

/**
 * Fetches native SOL and all non-zero SPL token balances for a Solana wallet.
 * Skips 1-of-1 NFTs (decimals === 0 and rawBalance === 1) to avoid noisy results.
 */
export async function fetchWalletTokenBalances(
  walletAddress: string,
): Promise<RawWalletTokenBalance[]> {
  const owner = new PublicKey(walletAddress);
  const connection = getSolanaConnection();

  try {
    const [lamports, splAccounts] = await withTimeout(
      Promise.all([
        connection.getBalance(owner, "confirmed"),
        connection.getParsedTokenAccountsByOwner(
          owner,
          { programId: TOKEN_PROGRAM_ID },
          "confirmed",
        ),
      ]),
      DEFAULT_RPC_TIMEOUT_MS,
      "Solana RPC timed out while scanning wallet balances",
    );

    const byMint = new Map<
      string,
      {
        decimals: number;
        rawBigInt: bigint;
        isNativeSol: boolean;
      }
    >();

    if (lamports > 0) {
      byMint.set(SOLANA_WRAPPED_SOL_MINT_ADDRESS, {
        decimals: SOLANA_WRAPPED_SOL_DECIMALS,
        rawBigInt: BigInt(lamports),
        isNativeSol: true,
      });
    }

    for (const item of splAccounts.value) {
      const accountData = item.account.data;
      if (!isParsedAccountData(accountData)) {
        continue;
      }

      const info = accountData.parsed?.info as
        | {
            mint?: string;
            tokenAmount?: {
              amount?: string;
              decimals?: number;
            };
          }
        | undefined;

      const mint = info?.mint?.trim();
      const amountStr = info?.tokenAmount?.amount;
      const decimals = info?.tokenAmount?.decimals;

      if (!mint || !amountStr || typeof decimals !== "number") {
        continue;
      }

      let rawAmount: bigint;
      try {
        rawAmount = BigInt(amountStr);
      } catch {
        continue;
      }

      if (rawAmount <= BigInt(0)) {
        continue;
      }

      // Skip 1-of-1 NFTs
      if (decimals === 0 && rawAmount === BigInt(1)) {
        continue;
      }

      // Keep native SOL balance as the canonical entry for Wrapped SOL mint
      if (mint === SOLANA_WRAPPED_SOL_MINT_ADDRESS && byMint.has(mint)) {
        continue;
      }

      const existing = byMint.get(mint);
      if (existing) {
        existing.rawBigInt += rawAmount;
      } else {
        byMint.set(mint, {
          decimals,
          rawBigInt: rawAmount,
          isNativeSol: false,
        });
      }
    }

    const balances: RawWalletTokenBalance[] = [];
    for (const [mint, entry] of byMint.entries()) {
      const balance =
        entry.isNativeSol
          ? Number(entry.rawBigInt) / LAMPORTS_PER_SOL
          : Number(
              formatRawAmountToDecimalString(
                entry.rawBigInt.toString(),
                entry.decimals,
              ),
            );

      balances.push({
        mint,
        decimals: entry.decimals,
        rawBalance: entry.rawBigInt.toString(),
        balance,
        isNativeSol: entry.isNativeSol,
        isUsdc: mint === SOLANA_USDC_MINT_ADDRESS,
      });
    }

    return balances;
  } catch (error) {
    console.error(
      "[solana] Failed to fetch wallet balances:",
      error instanceof Error ? error.message : "Unknown RPC error",
    );
    throw new SolanaRpcError(
      "Could not fetch wallet token balances from Solana RPC. Please try again.",
      503,
      "SOLANA_WALLET_SCAN_FAILED",
    );
  }
}

/**
 * Resolves the on-chain decimals for a Solana token mint.
 */
export async function getTokenMintDecimals(mintAddress: string): Promise<number> {
  if (mintAddress === SOLANA_USDC_MINT_ADDRESS) {
    return SOLANA_USDC_DECIMALS;
  }
  if (mintAddress === SOLANA_WRAPPED_SOL_MINT_ADDRESS) {
    return SOLANA_WRAPPED_SOL_DECIMALS;
  }

  const connection = getSolanaConnection();
  try {
    const info = await withTimeout(
      connection.getParsedAccountInfo(new PublicKey(mintAddress), "confirmed"),
      DEFAULT_RPC_TIMEOUT_MS,
      "Solana RPC timed out while loading token mint decimals",
    );

    const data = info.value?.data;
    if (isParsedAccountData(data)) {
      const decimals = (data.parsed?.info as { decimals?: unknown } | undefined)
        ?.decimals;
      if (typeof decimals === "number" && Number.isInteger(decimals)) {
        return decimals;
      }
    }
  } catch (error) {
    console.warn(
      "[solana] Could not read mint decimals from RPC, falling back to 6:",
      error instanceof Error ? error.message : "Unknown RPC error",
    );
  }

  return 6;
}

export interface DirectUsdcTransferResult {
  transactionBase64: string;
  hostUsdcAta: string;
  hostAtaCreatedInTx: boolean;
  lastValidBlockHeight: number;
}

/**
 * Builds an unsigned VersionedTransaction (v0) for a direct SPL USDC transfer
 * from the payer's USDC ATA to the Host's USDC ATA.
 * Automatically includes createAssociatedTokenAccountInstruction (paid by payer)
 * if the Host's USDC ATA does not exist on-chain yet.
 */
export async function buildDirectUsdcTransferTransaction(params: {
  payerWallet: string;
  hostWallet: string;
  amountUsdcAtomic: string;
}): Promise<DirectUsdcTransferResult> {
  const payerPubkey = new PublicKey(params.payerWallet);
  const hostPubkey = new PublicKey(params.hostWallet);
  const amountBigInt = BigInt(params.amountUsdcAtomic);

  if (amountBigInt <= BigInt(0)) {
    throw new SolanaPaymentError(
      "USDC payment amount must be greater than zero.",
      400,
      "INVALID_AMOUNT",
    );
  }

  const payerUsdcAta = getAssociatedTokenAddressSync(
    SOLANA_USDC_MINT,
    payerPubkey,
    true,
    TOKEN_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID,
  );
  const hostUsdcAta = getAssociatedTokenAddressSync(
    SOLANA_USDC_MINT,
    hostPubkey,
    true,
    TOKEN_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID,
  );

  if (payerUsdcAta.equals(hostUsdcAta)) {
    throw new SolanaPaymentError(
      "Payer wallet cannot be the same as the Host wallet.",
      400,
      "SELF_PAYMENT_NOT_ALLOWED",
    );
  }

  const connection = getSolanaConnection();

  let payerAtaInfo;
  let hostAtaInfo;
  let latestBlockhash;

  try {
    [payerAtaInfo, hostAtaInfo, latestBlockhash] = await withTimeout(
      Promise.all([
        connection.getParsedAccountInfo(payerUsdcAta, "confirmed"),
        connection.getAccountInfo(hostUsdcAta, "confirmed"),
        connection.getLatestBlockhash("confirmed"),
      ]),
      DEFAULT_RPC_TIMEOUT_MS,
      "Solana RPC timed out while preparing USDC transfer transaction",
    );
  } catch (error) {
    console.error(
      "[solana] Failed to prepare direct USDC transfer:",
      error instanceof Error ? error.message : "Unknown RPC error",
    );
    throw new SolanaRpcError(
      "Could not reach Solana RPC to build USDC transfer transaction.",
      503,
      "SOLANA_RPC_UNAVAILABLE",
    );
  }

  let payerBalanceAtomic = BigInt(0);
  if (payerAtaInfo.value && isParsedAccountData(payerAtaInfo.value.data)) {
    const rawAmount = (
      payerAtaInfo.value.data.parsed?.info as
        | { tokenAmount?: { amount?: string } }
        | undefined
    )?.tokenAmount?.amount;
    if (rawAmount && /^\d+$/.test(rawAmount)) {
      payerBalanceAtomic = BigInt(rawAmount);
    }
  }

  if (payerBalanceAtomic < amountBigInt) {
    throw new SolanaPaymentError(
      "Insufficient USDC balance in connected wallet to cover this share.",
      400,
      "INSUFFICIENT_USDC_BALANCE",
    );
  }

  const hostAtaExists =
    hostAtaInfo !== null && hostAtaInfo.owner.equals(TOKEN_PROGRAM_ID);

  const instructions: TransactionInstruction[] = [];

  if (!hostAtaExists) {
    instructions.push(
      createAssociatedTokenAccountInstruction(
        payerPubkey,
        hostUsdcAta,
        hostPubkey,
        SOLANA_USDC_MINT,
        TOKEN_PROGRAM_ID,
        ASSOCIATED_TOKEN_PROGRAM_ID,
      ),
    );
  }

  instructions.push(
    createTransferCheckedInstruction(
      payerUsdcAta,
      SOLANA_USDC_MINT,
      hostUsdcAta,
      payerPubkey,
      amountBigInt,
      SOLANA_USDC_DECIMALS,
      [],
      TOKEN_PROGRAM_ID,
    ),
  );

  const messageV0 = new TransactionMessage({
    payerKey: payerPubkey,
    recentBlockhash: latestBlockhash.blockhash,
    instructions,
  }).compileToV0Message();

  const transaction = new VersionedTransaction(messageV0);
  const transactionBase64 = Buffer.from(transaction.serialize()).toString("base64");

  return {
    transactionBase64,
    hostUsdcAta: hostUsdcAta.toBase58(),
    hostAtaCreatedInTx: !hostAtaExists,
    lastValidBlockHeight: latestBlockhash.lastValidBlockHeight,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getAllAccountKeysBase58(tx: ParsedTransactionWithMeta): string[] {
  const staticAndIncluded = tx.transaction.message.accountKeys.map((key) =>
    key.pubkey.toBase58(),
  );

  const loadedWritable =
    tx.meta?.loadedAddresses?.writable.map((key) => key.toBase58()) ?? [];
  const loadedReadonly =
    tx.meta?.loadedAddresses?.readonly.map((key) => key.toBase58()) ?? [];

  // In getParsedTransaction, some RPCs already append lookup table accounts into accountKeys.
  // Only append loadedAddresses if they are not already present at the tail.
  const combined = [...staticAndIncluded];
  for (const addr of [...loadedWritable, ...loadedReadonly]) {
    if (!combined.includes(addr)) {
      combined.push(addr);
    }
  }
  return combined;
}

function extractHostUsdcBalanceAtomic(
  balances: TokenBalance[] | null | undefined,
  accountKeys: string[],
  hostUsdcAta: string,
  hostWallet: string,
): bigint {
  if (!balances || balances.length === 0) {
    return BigInt(0);
  }

  // First try exact Host USDC ATA match
  for (const entry of balances) {
    if (entry.mint !== SOLANA_USDC_MINT_ADDRESS) {
      continue;
    }
    const accountAddress = accountKeys[entry.accountIndex];
    if (accountAddress === hostUsdcAta) {
      return BigInt(entry.uiTokenAmount.amount || "0");
    }
  }

  // Fallback: match by owner === hostWallet & USDC mint (covers v0 ALT index edge cases)
  let fallbackTotal = BigInt(0);
  for (const entry of balances) {
    if (
      entry.mint === SOLANA_USDC_MINT_ADDRESS &&
      entry.owner === hostWallet
    ) {
      fallbackTotal += BigInt(entry.uiTokenAmount.amount || "0");
    }
  }

  return fallbackTotal;
}

export interface VerifiedUsdcPaymentResult {
  receivedUsdcAtomic: string;
  slot: number;
  blockTime: number | null;
}

/**
 * Verifies a confirmed Solana transaction on-chain:
 * 1. Transaction exists and succeeded (meta.err === null).
 * 2. payerWallet signed the transaction.
 * 3. Host's USDC ATA balance increased (post - pre) by at least expectedUsdcAtomic.
 */
export async function verifyUsdcPaymentTransaction(params: {
  txSignature: string;
  hostWallet: string;
  expectedUsdcAtomic: string;
  payerWallet: string;
}): Promise<VerifiedUsdcPaymentResult> {
  const connection = getSolanaConnection();
  let parsedTx: ParsedTransactionWithMeta | null = null;

  for (let attempt = 0; attempt <= VERIFY_TX_RETRY_COUNT; attempt++) {
    try {
      parsedTx = await withTimeout(
        connection.getParsedTransaction(params.txSignature, {
          commitment: "confirmed",
          maxSupportedTransactionVersion: 0,
        }),
        DEFAULT_RPC_TIMEOUT_MS,
        "Solana RPC timed out while verifying transaction",
      );
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : "Unknown RPC error";
      if (/invalid param/i.test(errorMsg)) {
        throw new SolanaPaymentError(
          "Must be a valid Solana transaction signature.",
          400,
          "INVALID_TX_SIGNATURE",
        );
      }
      if (attempt === VERIFY_TX_RETRY_COUNT) {
        console.error(
          "[solana] Failed to fetch transaction for verification:",
          errorMsg,
        );
        throw new SolanaRpcError(
          "Could not reach Solana RPC to verify transaction. Please retry.",
          503,
          "SOLANA_VERIFY_RPC_ERROR",
        );
      }
    }

    if (parsedTx) {
      break;
    }

    if (attempt < VERIFY_TX_RETRY_COUNT) {
      await sleep(VERIFY_TX_RETRY_DELAY_MS);
    }
  }

  if (!parsedTx) {
    throw new SolanaPaymentError(
      "Transaction was not found on Solana yet. Wait a few seconds for confirmation and retry.",
      404,
      "TX_NOT_FOUND",
    );
  }

  if (!parsedTx.meta || parsedTx.meta.err !== null) {
    throw new SolanaPaymentError(
      "This Solana transaction failed on-chain and cannot settle the bill.",
      400,
      "TX_FAILED_ON_CHAIN",
    );
  }

  const payerSigned = parsedTx.transaction.message.accountKeys.some(
    (account) =>
      account.signer && account.pubkey.toBase58() === params.payerWallet,
  );
  if (!payerSigned) {
    throw new SolanaPaymentError(
      "Transaction was not signed by the provided payerWallet.",
      400,
      "PAYER_SIGNATURE_MISMATCH",
    );
  }

  const hostUsdcAta = deriveUsdcAta(params.hostWallet);
  const allAccountKeys = getAllAccountKeysBase58(parsedTx);

  const preAtomic = extractHostUsdcBalanceAtomic(
    parsedTx.meta.preTokenBalances,
    allAccountKeys,
    hostUsdcAta,
    params.hostWallet,
  );
  const postAtomic = extractHostUsdcBalanceAtomic(
    parsedTx.meta.postTokenBalances,
    allAccountKeys,
    hostUsdcAta,
    params.hostWallet,
  );

  const receivedAtomic = postAtomic - preAtomic;
  const requiredAtomic = BigInt(params.expectedUsdcAtomic);

  if (receivedAtomic < requiredAtomic) {
    throw new SolanaPaymentError(
      `Host USDC account received ${formatRawAmountToDecimalString(
        receivedAtomic > BigInt(0) ? receivedAtomic.toString() : "0",
        SOLANA_USDC_DECIMALS,
      )} USDC, which is less than the required ${formatRawAmountToDecimalString(
        params.expectedUsdcAtomic,
        SOLANA_USDC_DECIMALS,
      )} USDC.`,
      400,
      "INSUFFICIENT_USDC_RECEIVED",
    );
  }

  return {
    receivedUsdcAtomic: receivedAtomic.toString(),
    slot: parsedTx.slot,
    blockTime: parsedTx.blockTime ?? null,
  };
}
