import { toBaseUnits } from "@/features/app/lib/format";
import {
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  isAddress,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address as SolAddress,
  type Blockhash,
  type Instruction,
} from "@solana/kit";
import { getTransferSolInstruction } from "@solana-program/system";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";

/** LI.FI's chain id for Solana mainnet. */
export const LIFI_SOLANA_CHAIN_ID = 1151111081099710;
export const SOL_DECIMALS = 9;
export const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export type SolAsset = { mint: string | null; symbol: string; decimals: number; raw: string; program: "spl" | "token2022" | "native"; name?: string; priceUsd?: number; logo?: string | null };
export type SolLine = { asset: SolAsset; to: string; raw: bigint };

export const isSolAddress = (s: string) => isAddress(s.trim());

/** Basic sanity: a Solana address is never an EVM one and vice versa. */
export function solRecipientError(to: string, from: string): string | null {
  if (/^0x[0-9a-fA-F]{40}$/.test(to)) return "That's an EVM address — Solana sends need a Solana address";
  if (!isSolAddress(to)) return "Not a valid Solana address";
  if (to === from) return "That's your own wallet";
  return null;
}

/**
 * Builds ONE transaction with every transfer (SOL + classic SPL) as separate instructions.
 * Recipient token accounts are created idempotently (payer funds rent ≈ 0.002 SOL each).
 * The returned wire tx is UNSIGNED — the user's wallet signs it after review.
 */
export async function buildSolanaBatch(from: string, lines: SolLine[], blockhash: { blockhash: string; lastValidBlockHeight: bigint }) {
  if (!lines.length) throw new Error("Nothing to send");
  if (lines.length > 8) throw new Error("Max 8 transfers per Solana transaction");
  const payer = createNoopSigner(address(from));
  const ixs: Instruction[] = [];
  let newAtas = 0;
  for (const l of lines) {
    if (l.raw <= 0n) throw new Error("Amount must be positive");
    const err = solRecipientError(l.to, from);
    if (err) throw new Error(err);
    const dest = address(l.to);
    if (l.asset.program === "native") {
      ixs.push(getTransferSolInstruction({ source: payer, destination: dest, amount: l.raw }));
      continue;
    }
    if (!l.asset.mint) throw new Error(`${l.asset.symbol}: missing mint`);
    // Token-2022 uses the same transferChecked layout under a different program id (+ its own ATAs).
    // Mints with transfer hooks need extra accounts — the RPC preflight rejects those before anything is sent.
    const tokenProgram = l.asset.program === "token2022" ? address(TOKEN_2022) : TOKEN_PROGRAM_ADDRESS;
    const mint = address(l.asset.mint);
    const [srcAta] = await findAssociatedTokenPda({ owner: payer.address, mint, tokenProgram });
    const [dstAta] = await findAssociatedTokenPda({ owner: dest, mint, tokenProgram });
    ixs.push(getCreateAssociatedTokenIdempotentInstruction({ payer, ata: dstAta, owner: dest, mint, tokenProgram }));
    newAtas++;
    ixs.push(getTransferCheckedInstruction({ source: srcAta, mint, destination: dstAta, authority: payer, amount: l.raw, decimals: l.asset.decimals }, { programAddress: tokenProgram }));
  }
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: blockhash.blockhash as Blockhash, lastValidBlockHeight: blockhash.lastValidBlockHeight }, m),
    (m) => appendTransactionMessageInstructions(ixs, m),
  );
  const tx = compileTransaction(msg);
  return { tx, base64: getBase64EncodedWireTransaction(tx), instructions: ixs.length, maxRentAccounts: newAtas };
}

export type SolRow = { id: string; to: string; mint: string; amount: string };
export const keyOf = (a: SolAsset) => a.mint ?? "SOL";
export const BASE_FEE_LAMPORTS = 5000n;
export const ATA_RENT_LAMPORTS = 2_039_280n;

/** Pure: validates rows against balances → lines or an error (exported for tests). */
export function rowsToLines(rows: SolRow[], assets: SolAsset[], from: string): SolLine[] | string {
  const lines: SolLine[] = [];
  const spend = new Map<string, bigint>();
  for (const r of rows) {
    const a = assets.find((x) => keyOf(x) === r.mint);
    if (!a) return "Pick an asset";
    const e = solRecipientError(r.to.trim(), from);
    if (e) return e;
    const raw = toBaseUnits(r.amount, a.decimals);
    if (!raw || raw <= 0n) return "Enter an amount";
    spend.set(keyOf(a), (spend.get(keyOf(a)) ?? 0n) + raw);
    if (spend.get(keyOf(a))! > BigInt(a.raw)) return `Not enough ${a.symbol}`;
    lines.push({ asset: a, to: r.to.trim(), raw });
  }
  return lines;
}

/** Native SOL as LI.FI expects it. */
export const LIFI_SOL_TOKEN = "11111111111111111111111111111111";

export type SolBridgeQuote = {
  tx: string; // base64 unsigned wire tx from LI.FI
  tool: string;
  toAmount: string;
  toAmountMin: string;
  toSymbol: string;
  toDecimals: number;
  fromAmountUsd: number;
  toAmountUsd: number;
  gasUsd: number;
  durationSec: number;
  expiresAt: number;
};

/**
 * Guard for a LI.FI Solana-origin quote: the user must be the ONLY signer and fee payer,
 * and the quote must say exactly what we asked (amount, destination chain/token/recipient).
 */
export function checkSolQuote(
  want: { fromAddress: string; fromToken: string; fromAmount: string; toChainId: number; toToken: string; toAddress: string },
  got: { action?: { fromAmount?: string; fromToken?: { address?: string }; toChainId?: number; toToken?: { address?: string }; toAddress?: string; fromAddress?: string } },
  wire: { signers: string[] },
): string | null {
  const a = got.action ?? {};
  // EVM hex is case-insensitive; Solana base58 is not.
  const sameChain = want.toChainId === LIFI_SOLANA_CHAIN_ID;
  const lc = (x?: string) => (sameChain ? (x ?? "") : (x ?? "").toLowerCase());
  if (a.fromAmount !== want.fromAmount) return "Quote amount mismatch";
  if (a.fromToken?.address !== want.fromToken) return "Quote token mismatch";
  if (a.toChainId !== want.toChainId) return "Quote destination chain mismatch";
  if (lc(a.toToken?.address) !== lc(want.toToken)) return "Quote destination token mismatch";
  if (lc(a.toAddress) !== lc(want.toAddress)) return "Quote recipient mismatch";
  if (wire.signers.length !== 1 || wire.signers[0] !== want.fromAddress) return "Transaction needs a signer other than you";
  return null;
}

export type { SolAddress };
