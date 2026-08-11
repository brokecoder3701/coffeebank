import { PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import { config } from '../config';
import { pool } from '../db/pool';
import { logger } from '../utils/logger';
import { getConnection, sendTransactionWithRetry, sleep } from '../utils/solana';
import { takeSnapshot, HolderInfo } from './snapshot';
import { buybackTokens, getMintProgramId } from './buyback';

const LAMPORTS_PER_SOL = 1_000_000_000;
// Keep a small SOL buffer in the wallet for transaction fees and ATA rent
const GAS_BUFFER_SOL = 0.02;

export type DropEventType =
  | 'buyback_airdrop' // buy back the token, airdrop it to every hodler
  | 'lucky_vault'     // N random hodlers split the pot in SOL
  | 'golden_bat'    // 1 random hodler takes the whole pot
  | 'small_savers' // smallest hodlers split the pot equally
  | 'bank_holiday';    // every hodler gets an equal SOL share

interface DropEventOutcome {
  winners: Array<{ wallet: string; amount: string }>;
  txSignatures: string[];
  spentSol: number;
}

interface CupEventsState {
  running: boolean;
  lastEventAt: string | null;
  eventCount: number;
}

const state: CupEventsState = {
  running: false,
  lastEventAt: null,
  eventCount: 0,
};

export function getCupEventsState(): CupEventsState {
  return { ...state };
}

async function logEvent(type: string, message: string, data?: Record<string, unknown>): Promise<void> {
  await pool.query(
    'INSERT INTO events (type, message, data) VALUES ($1, $2, $3)',
    [type, message, data ? JSON.stringify(data) : null]
  );
}

// ── Pot management ──────────────────────────────────────────────────────────────

/** Called by the scheduler after each claim: routes a slice of the claim into the event pot. */
export async function addToPot(amountSol: number): Promise<void> {
  if (amountSol <= 0) return;
  await pool.query(
    'UPDATE cup_pot SET balance_sol = balance_sol + $1, updated_at = NOW() WHERE id = 1',
    [amountSol.toFixed(9)]
  );
  logger.info('Drop pot topped up', { added: amountSol.toFixed(9) });
}

export async function getPotBalance(): Promise<number> {
  const res = await pool.query<{ balance_sol: string }>('SELECT balance_sol FROM cup_pot WHERE id = 1');
  return res.rows.length > 0 ? parseFloat(res.rows[0].balance_sol) : 0;
}

async function deductFromPot(amountSol: number): Promise<void> {
  await pool.query(
    'UPDATE cup_pot SET balance_sol = GREATEST(balance_sol - $1, 0), updated_at = NOW() WHERE id = 1',
    [amountSol.toFixed(9)]
  );
}

// ── Event loop ──────────────────────────────────────────────────────────────────

export function startCupEvents(): void {
  if (state.running) {
    logger.warn('Drop events loop already running');
    return;
  }
  state.running = true;
  logger.info('Drop events started', {
    intervalMs: config.cupEventsIntervalMs,
    reservePercent: config.dropReservePercent,
    weights: config.dropEventWeights,
  });
  runLoop();
}

async function runLoop(): Promise<void> {
  // Offset the first event by one interval so the pot has time to fill
  await sleep(config.cupEventsIntervalMs);

  while (state.running) {
    try {
      await runDropEvent();
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      logger.error('Drop event failed', { error: errorMessage });
    }
    await sleep(config.cupEventsIntervalMs);
  }
}

export async function runDropEvent(): Promise<void> {
  // Work out how much we can spend: pot slice, capped by real wallet balance minus gas
  const pot = await getPotBalance();
  const spendTarget = pot * (config.dropSpendPercent / 100);

  const connection = getConnection();
  const walletLamports = await connection.getBalance(config.walletPublicKey);
  const walletAvailable = walletLamports / LAMPORTS_PER_SOL - GAS_BUFFER_SOL;

  const spendSol = Math.min(spendTarget, Math.max(walletAvailable, 0));

  if (spendSol < config.dropMinPotSol) {
    logger.info('Drop event skipped: pot below minimum', {
      pot: pot.toFixed(9),
      spendable: spendSol.toFixed(9),
      minimum: config.dropMinPotSol,
    });
    return;
  }

  const type = pickEventType();
  state.eventCount++;
  state.lastEventAt = new Date().toISOString();

  logger.info(`=== Drop event #${state.eventCount}: ${type} ===`, { spendSol: spendSol.toFixed(9) });

  const insert = await pool.query<{ id: number }>(
    `INSERT INTO cup_events (type, amount_sol, status) VALUES ($1, $2, 'running') RETURNING id`,
    [type, spendSol.toFixed(9)]
  );
  const eventId = insert.rows[0].id;

  try {
    const snapshot = await takeSnapshot();
    if (snapshot.holderCount === 0) {
      throw new Error('No qualified holders in snapshot');
    }

    let outcome: DropEventOutcome;
    switch (type) {
      case 'buyback_airdrop':
        outcome = await runBuybackAirdrop(spendSol, snapshot.holders, snapshot.totalSupply);
        break;
      case 'lucky_vault':
        outcome = await runLuckyVault(spendSol, snapshot.holders, config.dropLuckyCount);
        break;
      case 'golden_bat':
        outcome = await runLuckyVault(spendSol, snapshot.holders, 1);
        break;
      case 'small_savers':
        outcome = await runSmallSavers(spendSol, snapshot.holders);
        break;
      case 'bank_holiday':
        outcome = await runBankHoliday(spendSol, snapshot.holders);
        break;
    }

    await deductFromPot(outcome.spentSol);

    await pool.query(
      `UPDATE cup_events
       SET status = 'completed', winner_count = $1, winners = $2, tx_signatures = $3,
           amount_sol = $4, completed_at = NOW()
       WHERE id = $5`,
      [
        outcome.winners.length,
        JSON.stringify(outcome.winners),
        JSON.stringify(outcome.txSignatures),
        outcome.spentSol.toFixed(9),
        eventId,
      ]
    );

    await logEvent('drop_event', `Drop event: ${type} — ${outcome.winners.length} winner(s), ${outcome.spentSol.toFixed(4)} SOL`, {
      eventId,
      type,
      spentSol: outcome.spentSol.toFixed(9),
      winnerCount: outcome.winners.length,
      txSignatures: outcome.txSignatures,
    });

    logger.info(`Drop event #${eventId} completed`, {
      type,
      winners: outcome.winners.length,
      spentSol: outcome.spentSol.toFixed(9),
    });
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    await pool.query(
      `UPDATE cup_events SET status = 'failed', error_message = $1, completed_at = NOW() WHERE id = $2`,
      [errorMessage, eventId]
    );
    await logEvent('drop_event_failed', `Drop event ${type} failed: ${errorMessage}`, { eventId, type });
    throw err;
  }
}

// ── Event type selection ────────────────────────────────────────────────────────

function pickEventType(): DropEventType {
  const entries = Object.entries(config.dropEventWeights) as Array<[DropEventType, number]>;
  const valid = entries.filter(([name]) =>
    ['buyback_airdrop', 'lucky_vault', 'golden_bat', 'small_savers', 'bank_holiday'].includes(name)
  );
  if (valid.length === 0) return 'lucky_vault';

  const total = valid.reduce((sum, [, w]) => sum + w, 0);
  let roll = Math.random() * total;
  for (const [name, weight] of valid) {
    roll -= weight;
    if (roll <= 0) return name;
  }
  return valid[valid.length - 1][0];
}

// ── Winner selection ────────────────────────────────────────────────────────────

/** Picks up to `count` unique holders. Weighted mode gives bigger bags better odds. */
function pickWinners(holders: HolderInfo[], count: number, weighted: boolean): HolderInfo[] {
  const remaining = [...holders];
  const winners: HolderInfo[] = [];

  while (winners.length < count && remaining.length > 0) {
    let index: number;
    if (weighted) {
      const total = remaining.reduce((sum, h) => sum + parseFloat(h.tokenBalance), 0);
      let roll = Math.random() * total;
      index = remaining.length - 1;
      for (let i = 0; i < remaining.length; i++) {
        roll -= parseFloat(remaining[i].tokenBalance);
        if (roll <= 0) { index = i; break; }
      }
    } else {
      index = Math.floor(Math.random() * remaining.length);
    }
    winners.push(remaining[index]);
    remaining.splice(index, 1);
  }

  return winners;
}

// ── Event implementations ───────────────────────────────────────────────────────

/** N random hodlers split the pot equally (N=1 → golden arrow jackpot). */
async function runLuckyVault(spendSol: number, holders: HolderInfo[], count: number): Promise<DropEventOutcome> {
  const winners = pickWinners(holders, Math.min(count, holders.length), config.dropLuckyWeighted);
  const perWinner = spendSol / winners.length;
  return sendSolToWinners(winners.map((w) => ({ wallet: w.wallet, amountSol: perWinner })));
}

/** The smallest X% of qualified holders split the pot equally. */
async function runSmallSavers(spendSol: number, holders: HolderInfo[]): Promise<DropEventOutcome> {
  const sorted = [...holders].sort((a, b) => parseFloat(a.tokenBalance) - parseFloat(b.tokenBalance));
  const cutoff = Math.max(1, Math.floor(sorted.length * (config.dropSmallSaversPercent / 100)));
  const recipients = sorted.slice(0, cutoff);
  const perRecipient = spendSol / recipients.length;
  return sendSolToWinners(recipients.map((r) => ({ wallet: r.wallet, amountSol: perRecipient })));
}

/** Every qualified holder gets the same flat SOL share, whale or shrimp. */
async function runBankHoliday(spendSol: number, holders: HolderInfo[]): Promise<DropEventOutcome> {
  const perHolder = spendSol / holders.length;
  return sendSolToWinners(holders.map((h) => ({ wallet: h.wallet, amountSol: perHolder })));
}

/** Buys back the token with the pot, then airdrops the bought tokens pro-rata to all holders. */
async function runBuybackAirdrop(
  spendSol: number,
  holders: HolderInfo[],
  totalSupply: string
): Promise<DropEventOutcome> {
  const lamports = BigInt(Math.floor(spendSol * LAMPORTS_PER_SOL));
  const buyback = await buybackTokens(lamports);

  const totalSupplyNum = parseFloat(totalSupply);
  const programId = await getMintProgramId(config.tokenMint);
  const sourceAta = getAssociatedTokenAddressSync(config.tokenMint, config.walletPublicKey, false, programId);

  interface TokenDrop { wallet: string; amountRaw: bigint }
  const drops: TokenDrop[] = [];
  for (const holder of holders) {
    const share = parseFloat(holder.tokenBalance) / totalSupplyNum;
    const amountRaw = BigInt(Math.floor(Number(buyback.boughtRaw) * share));
    if (amountRaw > BigInt(0)) drops.push({ wallet: holder.wallet, amountRaw });
  }

  const txSignatures: string[] = [buyback.signature];
  const winners: Array<{ wallet: string; amount: string }> = [];

  // 4 recipients per tx: each needs an idempotent ATA create + transfer
  const batches = chunkArray(drops, 4);
  for (const batch of batches) {
    const instructions: TransactionInstruction[] = [];
    for (const drop of batch) {
      const owner = new PublicKey(drop.wallet);
      const destAta = getAssociatedTokenAddressSync(config.tokenMint, owner, true, programId);
      instructions.push(
        createAssociatedTokenAccountIdempotentInstruction(
          config.walletPublicKey,
          destAta,
          owner,
          config.tokenMint,
          programId
        ),
        createTransferInstruction(sourceAta, destAta, config.walletPublicKey, drop.amountRaw, [], programId)
      );
    }

    const result = await sendTransactionWithRetry(instructions, [config.walletKeypair], 3);
    txSignatures.push(result.signature);
    for (const drop of batch) {
      winners.push({
        wallet: drop.wallet,
        amount: formatTokenAmount(drop.amountRaw),
      });
    }
  }

  return { winners, txSignatures, spentSol: spendSol };
}

// ── SOL payout helper ───────────────────────────────────────────────────────────

async function sendSolToWinners(
  payments: Array<{ wallet: string; amountSol: number }>
): Promise<DropEventOutcome> {
  const eligible = payments.filter((p) => p.amountSol >= config.dropMinPaymentSol);
  if (eligible.length === 0) {
    throw new Error('All payouts below minimum payment threshold');
  }

  const txSignatures: string[] = [];
  const winners: Array<{ wallet: string; amount: string }> = [];
  let spentSol = 0;

  const batches = chunkArray(eligible, config.batchSize);
  for (const batch of batches) {
    const instructions = batch.map((p) =>
      SystemProgram.transfer({
        fromPubkey: config.walletPublicKey,
        toPubkey: new PublicKey(p.wallet),
        lamports: BigInt(Math.floor(p.amountSol * LAMPORTS_PER_SOL)),
      })
    );

    const result = await sendTransactionWithRetry(instructions, [config.walletKeypair], 3);
    txSignatures.push(result.signature);
    for (const p of batch) {
      winners.push({ wallet: p.wallet, amount: p.amountSol.toFixed(9) });
      spentSol += p.amountSol;
    }
  }

  return { winners, txSignatures, spentSol };
}

// ── Utils ───────────────────────────────────────────────────────────────────────

function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

function formatTokenAmount(rawAmount: bigint): string {
  const divisor = BigInt(10 ** config.tokenDecimals);
  const whole = rawAmount / divisor;
  const fraction = rawAmount % divisor;
  const fractionStr = fraction.toString().padStart(config.tokenDecimals, '0');
  return `${whole}.${fractionStr}`;
}
