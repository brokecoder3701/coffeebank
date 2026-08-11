import { PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import { config } from '../config';
import { pool } from '../db/pool';
import { logger } from '../utils/logger';
import { getConnection, sendTransactionWithRetry } from '../utils/solana';
import { HolderInfo } from './snapshot';
import { buybackTokens, getMintProgramId } from './buyback';

// Rent-exempt minimum for a 0-byte account (system account)
const RENT_EXEMPT_MINIMUM = BigInt(890_880); // ~0.00089 SOL

export interface DistributionResult {
  distributionId: number;
  totalDistributed: string;
  successCount: number;
  failCount: number;
  status: string;
}

interface PaymentInfo {
  wallet: string;
  amountSol: string;
  amountRaw: bigint;
  tokenBalance: string;
  percentage: string;
}

async function logEvent(type: string, message: string, data?: Record<string, unknown>): Promise<void> {
  await pool.query(
    'INSERT INTO events (type, message, data) VALUES ($1, $2, $3)',
    [type, message, data ? JSON.stringify(data) : null]
  );
}

export async function distributeSol(
  claimRoundId: number,
  snapshotId: number,
  holders: HolderInfo[],
  totalAmountSol: string,
  totalSupply: string
): Promise<DistributionResult> {
  logger.info('Starting SOL distribution', {
    claimRoundId,
    snapshotId,
    holderCount: holders.length,
    totalAmountSol,
  });

  // Create distribution record (total_amount_usdc column stores SOL values — schema unchanged)
  const distResult = await pool.query<{ id: number }>(
    `INSERT INTO distributions (claim_round_id, snapshot_id, total_amount_usdc, holder_count, status)
     VALUES ($1, $2, $3, $4, 'distributing') RETURNING id`,
    [claimRoundId, snapshotId, totalAmountSol, holders.length]
  );
  const distributionId = distResult.rows[0].id;

  await logEvent('distribution_started', `Distribution #${distributionId} started`, {
    distributionId,
    claimRoundId,
    totalAmountSol,
    holderCount: holders.length,
  });

  // Calculate each holder's share
  const totalAmountRaw = parseSolToRaw(totalAmountSol);
  const totalSupplyNum = parseFloat(totalSupply);
  const dustThreshold = BigInt(1); // 1 lamport minimum

  const payments: PaymentInfo[] = [];

  for (const holder of holders) {
    const holderBalance = parseFloat(holder.tokenBalance);
    const share = holderBalance / totalSupplyNum;
    const amountRaw = BigInt(Math.floor(Number(totalAmountRaw) * share));

    if (amountRaw < dustThreshold) continue;

    const amountSol = formatSolAmount(amountRaw);

    payments.push({
      wallet: holder.wallet,
      amountSol,
      amountRaw,
      tokenBalance: holder.tokenBalance,
      percentage: holder.percentage,
    });
  }

  logger.info(`Preparing ${payments.length} payments`);

  // Insert all payment records (amount_usdc column stores SOL values — schema unchanged)
  for (const payment of payments) {
    await pool.query(
      `INSERT INTO distribution_payments
       (distribution_id, wallet, amount_usdc, token_balance, percentage, status)
       VALUES ($1, $2, $3, $4, $5, 'pending')`,
      [distributionId, payment.wallet, payment.amountSol, payment.tokenBalance, payment.percentage]
    );
  }

  // Batch and send payments
  let successCount = 0;
  let failCount = 0;
  let skippedCount = 0;
  const batches = chunkArray(payments, config.batchSize);

  for (let batchIdx = 0; batchIdx < batches.length; batchIdx++) {
    const batch = batches[batchIdx];
    logger.info(`Processing batch ${batchIdx + 1}/${batches.length} (${batch.length} payments)`);

    try {
      const connection = getConnection();

      // Check which destination wallets exist on-chain
      const pubkeys = batch.map(p => new PublicKey(p.wallet));
      const accountInfos = await connection.getMultipleAccountsInfo(pubkeys);

      // Filter: skip wallets that don't exist AND would receive less than rent-exempt minimum
      const validPayments: PaymentInfo[] = [];
      const skippedPayments: PaymentInfo[] = [];

      for (let i = 0; i < batch.length; i++) {
        const payment = batch[i];
        const accountExists = accountInfos[i] !== null;

        if (!accountExists && payment.amountRaw < RENT_EXEMPT_MINIMUM) {
          skippedPayments.push(payment);
        } else {
          validPayments.push(payment);
        }
      }

      // Mark skipped payments
      for (const payment of skippedPayments) {
        await pool.query(
          `UPDATE distribution_payments
           SET status = 'skipped', error_message = 'Wallet not initialized on-chain; amount below rent-exempt minimum'
           WHERE distribution_id = $1 AND wallet = $2 AND status = 'pending'`,
          [distributionId, payment.wallet]
        );
        skippedCount++;
      }

      if (validPayments.length === 0) {
        logger.info(`Batch ${batchIdx + 1} skipped entirely (all below rent threshold)`);
        continue;
      }

      // Native SOL transfers — no ATAs needed
      const instructions = validPayments.map((payment) =>
        SystemProgram.transfer({
          fromPubkey: config.walletPublicKey,
          toPubkey: new PublicKey(payment.wallet),
          lamports: payment.amountRaw,
        })
      );

      const result = await sendTransactionWithRetry(instructions, [config.walletKeypair], 3);

      // Mark batch payments as sent
      for (const payment of validPayments) {
        await pool.query(
          `UPDATE distribution_payments
           SET status = 'confirmed', tx_signature = $1, sent_at = NOW()
           WHERE distribution_id = $2 AND wallet = $3 AND status = 'pending'`,
          [result.signature, distributionId, payment.wallet]
        );
        successCount++;
      }

      await logEvent('payment_sent', `Batch ${batchIdx + 1} sent: ${validPayments.length} payments${skippedPayments.length > 0 ? ` (${skippedPayments.length} skipped)` : ''}`, {
        distributionId,
        batchIndex: batchIdx,
        txSignature: result.signature,
        paymentCount: validPayments.length,
        skippedCount: skippedPayments.length,
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : (typeof err === 'object' ? JSON.stringify(err) : String(err));
      logger.error(`Batch ${batchIdx + 1} failed`, { error: errorMessage, stack: err instanceof Error ? err.stack : undefined });

      // Mark batch payments as failed
      for (const payment of batch) {
        await pool.query(
          `UPDATE distribution_payments
           SET status = 'failed', error_message = $1
           WHERE distribution_id = $2 AND wallet = $3 AND status = 'pending'`,
          [errorMessage, distributionId, payment.wallet]
        );
        failCount++;
      }

      await logEvent('payment_failed', `Batch ${batchIdx + 1} failed: ${errorMessage}`, {
        distributionId,
        batchIndex: batchIdx,
        error: errorMessage,
      });
    }
  }

  // Update distribution status — skipped wallets don't count as failures
  const status = failCount === 0 ? 'completed' : successCount === 0 ? 'failed' : 'partial';

  await pool.query(
    `UPDATE distributions SET status = $1, completed_at = NOW() WHERE id = $2`,
    [status, distributionId]
  );

  const totalDistributed = payments
    .reduce((sum, p) => sum + p.amountRaw, BigInt(0));

  const result: DistributionResult = {
    distributionId,
    totalDistributed: formatSolAmount(totalDistributed),
    successCount,
    failCount,
    status,
  };

  await logEvent('distribution_completed', `Distribution #${distributionId} ${status}`, {
    distributionId,
    totalDistributed: result.totalDistributed,
    successCount: result.successCount,
    failCount: result.failCount,
    status: result.status,
  });

  logger.info('Distribution complete', {
    distributionId: result.distributionId,
    totalDistributed: result.totalDistributed,
    successCount: result.successCount,
    failCount: result.failCount,
    status: result.status,
  });
  return result;
}

/**
 * COFFEEBANK flow: spends `spendSol` (the airdrop share of a claim) market-buying
 * the reward token ($COFFEE) via Jupiter, then airdrops the bought tokens
 * pro-rata to every qualified holder.
 *
 * DB note (schema unchanged): distributions.total_amount_usdc initially stores the SOL
 * budget for the cycle, then is overwritten with the reward-token quantity actually
 * airdropped when the distribution completes. Legacy comment below:
 * it used to permanently store the SOL
 * spent on the buy; distribution_payments.amount_usdc stores reward-token units.
 */
export async function distributeRewardToken(
  claimRoundId: number,
  snapshotId: number,
  holders: HolderInfo[],
  spendSol: string,
  totalSupply: string
): Promise<DistributionResult> {
  logger.info('Starting reward-token distribution', {
    claimRoundId,
    snapshotId,
    holderCount: holders.length,
    spendSol,
    rewardMint: config.rewardTokenMint.toBase58(),
  });

  const distResult = await pool.query<{ id: number }>(
    `INSERT INTO distributions (claim_round_id, snapshot_id, total_amount_usdc, holder_count, status)
     VALUES ($1, $2, $3, $4, 'distributing') RETURNING id`,
    [claimRoundId, snapshotId, spendSol, holders.length]
  );
  const distributionId = distResult.rows[0].id;

  await logEvent('distribution_started', `Distribution #${distributionId} started (buy + airdrop)`, {
    distributionId,
    claimRoundId,
    spendSol,
    rewardMint: config.rewardTokenMint.toBase58(),
    holderCount: holders.length,
  });

  try {
    // Step 1: market-buy the reward token with the airdrop share
    const lamports = parseSolToRaw(spendSol);
    const buyback = await buybackTokens(lamports, config.rewardTokenMint);

    await logEvent('reward_buyback', `Bought ${formatRewardAmount(buyback.boughtRaw)} reward tokens with ${spendSol} SOL`, {
      distributionId,
      txSignature: buyback.signature,
      spentSol: spendSol,
      boughtRaw: buyback.boughtRaw.toString(),
    });

    // Step 2: split the bought tokens pro-rata by COFFEEBANK balance
    const totalSupplyNum = parseFloat(totalSupply);
    const spendSolNum = parseFloat(spendSol);
    interface TokenDrop { wallet: string; amountRaw: bigint; valueSol: number; tokenBalance: string; percentage: string }
    const drops: TokenDrop[] = [];
    for (const holder of holders) {
      const share = parseFloat(holder.tokenBalance) / totalSupplyNum;
      const amountRaw = BigInt(Math.floor(Number(buyback.boughtRaw) * share));
      if (amountRaw <= BigInt(0)) continue;
      drops.push({
        wallet: holder.wallet,
        amountRaw,
        valueSol: spendSolNum * share,
        tokenBalance: holder.tokenBalance,
        percentage: holder.percentage,
      });
    }

    logger.info(`Preparing ${drops.length} reward-token airdrops`);

    for (const drop of drops) {
      await pool.query(
        `INSERT INTO distribution_payments
         (distribution_id, wallet, amount_usdc, token_balance, percentage, status)
         VALUES ($1, $2, $3, $4, $5, 'pending')`,
        [distributionId, drop.wallet, formatRewardAmount(drop.amountRaw), drop.tokenBalance, drop.percentage]
      );
    }

    // Step 3: ATA rent policy — the treasury only funds a recipient's reward-token
    // ATA when the drop is worth at least ATA_RENT_THRESHOLD_SOL, and at most once
    // per wallet ever. Wallets that close a treasury-funded ATA (rent farming) are
    // skipped until they recreate it themselves; ATA-holding wallets always receive.
    const rewardProgramId = await getMintProgramId(config.rewardTokenMint);
    const sourceAta = getAssociatedTokenAddressSync(config.rewardTokenMint, config.walletPublicKey, false, rewardProgramId);
    const connection = getConnection();

    const destAtas = drops.map((d) =>
      getAssociatedTokenAddressSync(config.rewardTokenMint, new PublicKey(d.wallet), true, rewardProgramId)
    );
    const ataExists: boolean[] = [];
    for (const chunk of chunkArray(destAtas, 100)) {
      const infos = await connection.getMultipleAccountsInfo(chunk);
      for (const info of infos) ataExists.push(info !== null);
    }

    const missingWallets = drops.filter((_, i) => !ataExists[i]).map((d) => d.wallet);
    const rentLedger = new Set<string>();
    if (missingWallets.length > 0) {
      const res = await pool.query<{ wallet: string }>(
        'SELECT wallet FROM ata_rent_paid WHERE mint = $1 AND wallet = ANY($2)',
        [config.rewardTokenMint.toBase58(), missingWallets]
      );
      for (const row of res.rows) rentLedger.add(row.wallet);
    }

    // Grace counter: consecutive below-threshold skips since the wallet's last
    // confirmed payment. At ataSkipGraceCycles the treasury funds the ATA anyway,
    // so a zero-volume stretch can only delay a holder, never exclude them.
    const skipStreak = new Map<string, number>();
    if (config.ataSkipGraceCycles > 0) {
      const graceCandidates = drops
        .filter((d, i) => !ataExists[i] && !rentLedger.has(d.wallet) && d.valueSol < config.ataRentThresholdSol)
        .map((d) => d.wallet);
      if (graceCandidates.length > 0) {
        const res = await pool.query<{ wallet: string; streak: string }>(
          `SELECT wallet, COUNT(*) AS streak
           FROM distribution_payments dp
           WHERE wallet = ANY($1)
             AND status = 'skipped'
             AND error_message LIKE 'Drop below ATA rent threshold%'
             AND id > COALESCE((
               SELECT MAX(id) FROM distribution_payments dp2
               WHERE dp2.wallet = dp.wallet AND dp2.status = 'confirmed'
             ), 0)
           GROUP BY wallet`,
          [graceCandidates]
        );
        for (const row of res.rows) skipStreak.set(row.wallet, parseInt(row.streak, 10));
      }
    }

    const transferDrops: TokenDrop[] = [];
    const createDrops: TokenDrop[] = [];
    let skippedCount = 0;
    let graceFunded = 0;

    for (let i = 0; i < drops.length; i++) {
      const drop = drops[i];
      if (ataExists[i]) {
        transferDrops.push(drop);
      } else if (rentLedger.has(drop.wallet)) {
        await pool.query(
          `UPDATE distribution_payments
           SET status = 'skipped', error_message = 'ATA closed after the treasury already funded it — recreate it to resume receiving'
           WHERE distribution_id = $1 AND wallet = $2 AND status = 'pending'`,
          [distributionId, drop.wallet]
        );
        skippedCount++;
      } else if (
        drop.valueSol < config.ataRentThresholdSol &&
        (config.ataSkipGraceCycles <= 0 || (skipStreak.get(drop.wallet) ?? 0) < config.ataSkipGraceCycles)
      ) {
        await pool.query(
          `UPDATE distribution_payments
           SET status = 'skipped', error_message = 'Drop below ATA rent threshold — the Bank funds your reward-token account after ${config.ataSkipGraceCycles} consecutive skipped cycles, or create it yourself to receive now'
           WHERE distribution_id = $1 AND wallet = $2 AND status = 'pending'`,
          [distributionId, drop.wallet]
        );
        skippedCount++;
      } else {
        if (drop.valueSol < config.ataRentThresholdSol) graceFunded++;
        createDrops.push(drop);
      }
    }

    logger.info('ATA rent policy applied', {
      transfers: transferDrops.length,
      newAtasFunded: createDrops.length,
      graceFunded,
      skipped: skippedCount,
    });

    let successCount = 0;
    let failCount = 0;
    let totalDropped = BigInt(0);

    // Existing-ATA recipients: cheap transfers, batchSize per tx.
    // New-ATA recipients: create + transfer, 4 per tx.
    const sendQueues: Array<{ batch: TokenDrop[]; withCreate: boolean }> = [
      ...chunkArray(transferDrops, config.batchSize).map((batch) => ({ batch, withCreate: false })),
      ...chunkArray(createDrops, 4).map((batch) => ({ batch, withCreate: true })),
    ];

    for (let batchIdx = 0; batchIdx < sendQueues.length; batchIdx++) {
      const { batch, withCreate } = sendQueues[batchIdx];
      try {
        const instructions: TransactionInstruction[] = [];
        for (const drop of batch) {
          const owner = new PublicKey(drop.wallet);
          const destAta = getAssociatedTokenAddressSync(config.rewardTokenMint, owner, true, rewardProgramId);
          if (withCreate) {
            instructions.push(
              createAssociatedTokenAccountIdempotentInstruction(
                config.walletPublicKey,
                destAta,
                owner,
                config.rewardTokenMint,
                rewardProgramId
              )
            );
          }
          instructions.push(
            createTransferInstruction(sourceAta, destAta, config.walletPublicKey, drop.amountRaw, [], rewardProgramId)
          );
        }

        const result = await sendTransactionWithRetry(instructions, [config.walletKeypair], 3);

        for (const drop of batch) {
          await pool.query(
            `UPDATE distribution_payments
             SET status = 'confirmed', tx_signature = $1, sent_at = NOW()
             WHERE distribution_id = $2 AND wallet = $3 AND status = 'pending'`,
            [result.signature, distributionId, drop.wallet]
          );
          if (withCreate) {
            await pool.query(
              'INSERT INTO ata_rent_paid (wallet, mint) VALUES ($1, $2) ON CONFLICT (wallet) DO NOTHING',
              [drop.wallet, config.rewardTokenMint.toBase58()]
            );
          }
          successCount++;
          totalDropped += drop.amountRaw;
        }

        await logEvent('payment_sent', `Airdrop batch ${batchIdx + 1}/${sendQueues.length} sent: ${batch.length} wallets${withCreate ? ' (new ATAs funded)' : ''}`, {
          distributionId,
          batchIndex: batchIdx,
          txSignature: result.signature,
          paymentCount: batch.length,
          withCreate,
        });
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : (typeof err === 'object' ? JSON.stringify(err) : String(err));
        logger.error(`Airdrop batch ${batchIdx + 1} failed`, { error: errorMessage });

        for (const drop of batch) {
          await pool.query(
            `UPDATE distribution_payments
             SET status = 'failed', error_message = $1
             WHERE distribution_id = $2 AND wallet = $3 AND status = 'pending'`,
            [errorMessage, distributionId, drop.wallet]
          );
          failCount++;
        }

        await logEvent('payment_failed', `Airdrop batch ${batchIdx + 1} failed: ${errorMessage}`, {
          distributionId,
          batchIndex: batchIdx,
          error: errorMessage,
        });
      }
    }

    const status = failCount === 0 ? 'completed' : successCount === 0 ? 'failed' : 'partial';
    await pool.query(
      `UPDATE distributions SET status = $1, completed_at = NOW(), total_amount_usdc = $2 WHERE id = $3`,
      [status, formatRewardAmount(totalDropped), distributionId]
    );

    const result: DistributionResult = {
      distributionId,
      totalDistributed: formatRewardAmount(totalDropped),
      successCount,
      failCount,
      status,
    };

    await logEvent('distribution_completed', `Distribution #${distributionId} ${status}: ${result.totalDistributed} reward tokens airdropped`, {
      distributionId,
      spentSol: spendSol,
      totalDistributed: result.totalDistributed,
      successCount,
      failCount,
      status,
    });

    logger.info('Reward-token distribution complete', {
      distributionId,
      spentSol: spendSol,
      totalDistributed: result.totalDistributed,
      successCount,
      failCount,
      status,
    });
    return result;
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    await pool.query(
      `UPDATE distributions SET status = 'failed', completed_at = NOW() WHERE id = $1`,
      [distributionId]
    );
    await logEvent('distribution_failed', `Distribution #${distributionId} failed: ${errorMessage}`, {
      distributionId,
      error: errorMessage,
    });
    throw err;
  }
}

function formatRewardAmount(rawAmount: bigint): string {
  const divisor = BigInt(10 ** config.rewardTokenDecimals);
  const whole = rawAmount / divisor;
  const fraction = rawAmount % divisor;
  const fractionStr = fraction.toString().padStart(config.rewardTokenDecimals, '0');
  return `${whole}.${fractionStr}`;
}

function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

function parseSolToRaw(amount: string): bigint {
  const parts = amount.split('.');
  const whole = BigInt(parts[0]) * BigInt(1_000_000_000);
  const fraction = parts[1] ? BigInt(parts[1].padEnd(9, '0').slice(0, 9)) : BigInt(0);
  return whole + fraction;
}

function formatSolAmount(rawAmount: bigint): string {
  const whole = rawAmount / BigInt(1_000_000_000);
  const fraction = rawAmount % BigInt(1_000_000_000);
  const fractionStr = fraction.toString().padStart(9, '0');
  return `${whole}.${fractionStr}`;
}
