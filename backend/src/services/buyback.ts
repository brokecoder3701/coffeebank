import { PublicKey, VersionedTransaction } from '@solana/web3.js';
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from '@solana/spl-token';
import { config } from '../config';
import { logger } from '../utils/logger';
import { getConnection } from '../utils/solana';

// pump.fun mints live on Token-2022; ATAs must be derived with the mint's real
// owner program or balances/transfers silently target the wrong account.
const mintProgramCache = new Map<string, PublicKey>();

export async function getMintProgramId(mint: PublicKey): Promise<PublicKey> {
  const key = mint.toBase58();
  const cached = mintProgramCache.get(key);
  if (cached) return cached;
  const info = await getConnection().getAccountInfo(mint);
  if (!info) throw new Error(`Mint account not found: ${key}`);
  const programId = info.owner.equals(TOKEN_2022_PROGRAM_ID) ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  mintProgramCache.set(key, programId);
  return programId;
}

export interface BuybackResult {
  signature: string;
  spentLamports: bigint;
  boughtRaw: bigint;
}

interface JupiterQuote {
  outAmount: string;
  error?: string;
}

interface JupiterSwapResponse {
  swapTransaction?: string;
  error?: string;
}

/**
 * Market-buys a token with SOL through the Jupiter aggregator and returns
 * how many raw token units landed in the treasury wallet. Defaults to the
 * project token; pass another mint (e.g. the reward token) to buy that instead.
 */
export async function buybackTokens(
  lamports: bigint,
  tokenMint = config.tokenMint
): Promise<BuybackResult> {
  const connection = getConnection();
  const mint = tokenMint.toBase58();
  const wallet = config.walletPublicKey.toBase58();

  const programId = await getMintProgramId(tokenMint);
  const ata = getAssociatedTokenAddressSync(tokenMint, config.walletPublicKey, false, programId);
  const balanceBefore = await getTokenBalanceRaw(ata.toBase58());

  logger.info('Buyback: requesting Jupiter quote', { lamports: lamports.toString(), mint });

  const quoteUrl =
    `${config.jupiterApiUrl}/quote` +
    `?inputMint=${config.wsolMint.toBase58()}` +
    `&outputMint=${mint}` +
    `&amount=${lamports.toString()}` +
    `&slippageBps=${config.buybackSlippageBps}`;

  const quoteRes = await fetch(quoteUrl);
  if (!quoteRes.ok) throw new Error(`Jupiter quote failed: HTTP ${quoteRes.status}`);
  const quote = (await quoteRes.json()) as JupiterQuote;
  if (quote.error) throw new Error(`Jupiter quote error: ${quote.error}`);

  const swapRes = await fetch(`${config.jupiterApiUrl}/swap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      quoteResponse: quote,
      userPublicKey: wallet,
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: 'auto',
    }),
  });
  if (!swapRes.ok) throw new Error(`Jupiter swap failed: HTTP ${swapRes.status}`);
  const swap = (await swapRes.json()) as JupiterSwapResponse;
  if (!swap.swapTransaction) throw new Error(`Jupiter swap error: ${swap.error || 'no transaction returned'}`);

  const tx = VersionedTransaction.deserialize(Buffer.from(swap.swapTransaction, 'base64'));
  tx.sign([config.walletKeypair]);

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const signature = await connection.sendRawTransaction(tx.serialize(), {
    skipPreflight: true,
    maxRetries: 2,
  });
  logger.info('Buyback: swap sent', { signature });

  const confirmation = await connection.confirmTransaction(
    { signature, blockhash, lastValidBlockHeight },
    'confirmed'
  );
  if (confirmation.value.err) {
    throw new Error(`Buyback swap failed: ${JSON.stringify(confirmation.value.err)}`);
  }

  const balanceAfter = await getTokenBalanceRaw(ata.toBase58());
  const boughtRaw = balanceAfter - balanceBefore;
  logger.info('Buyback: confirmed', { signature, boughtRaw: boughtRaw.toString() });

  if (boughtRaw <= BigInt(0)) {
    throw new Error('Buyback confirmed but no tokens received');
  }

  return { signature, spentLamports: lamports, boughtRaw };
}

async function getTokenBalanceRaw(ataAddress: string): Promise<bigint> {
  const connection = getConnection();
  try {
    const balance = await connection.getTokenAccountBalance(new PublicKey(ataAddress));
    return BigInt(balance.value.amount);
  } catch {
    // ATA doesn't exist yet — zero balance
    return BigInt(0);
  }
}
