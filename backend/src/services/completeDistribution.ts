/**
 * Completes a distribution that was interrupted mid-send (container replaced):
 * re-sends every payment still 'pending' using the reward tokens already in the
 * treasury ATA, applying the same ATA-rent policy as the live distributor.
 * Triggered at boot via COMPLETE_DIST_ID env var.
 */
import { PublicKey, TransactionInstruction } from '@solana/web3.js';
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import { config } from '../config';
import { pool } from '../db/pool';
import { logger } from '../utils/logger';
import { getConnection, sendTransactionWithRetry } from '../utils/solana';
import { getMintProgramId } from './buyback';

function chunkArray<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

interface PendingDrop {
  wallet: string;
  amountRaw: bigint;
  valueSol: number;
}

export async function completeDistribution(distributionId: number): Promise<void> {

  
  const dist = await pool.query<{ total_amount_sol: string; status: string }>(
    'SELECT total_amount_usdc AS total_amount_sol, status FROM distributions WHERE id = $1',
    [distributionId]
  );
  if (dist.rows.length === 0) throw new Error(`Distribution ${distributionId} not found`);
  logger.info('Completing distribution', { distributionId, status: dist.rows[0].status });

  const totalSol = parseFloat(dist.rows[0].total_amount_sol);

  const res = await pool.query<{ wallet: string; amount_usdc: string; percentage: string }>(
    `SELECT wallet, amount_usdc, percentage FROM distribution_payments
     WHERE distribution_id = $1 AND status = 'pending'`,
    [distributionId]
  );
  if (res.rows.length === 0) {
    logger.info('No pending payments — just finalizing status');
  }

  const drops: PendingDrop[] = res.rows.map((r) => ({
    wallet: r.wallet,
    amountRaw: BigInt(Math.floor(parseFloat(r.amount_usdc) * 10 ** config.rewardTokenDecimals)),
    valueSol: totalSol * (parseFloat(r.percentage) / 100),
  })).filter((d) => d.amountRaw > BigInt(0));

  logger.info(`Pending payments to send: ${drops.length}`);

  const rewardProgramId = await getMintProgramId(config.rewardTokenMint);
  const sourceAta = getAssociatedTokenAddressSync(config.rewardTokenMint, config.walletPublicKey, false, rewardProgramId);
  const connection = getConnection();

  // Sanity: treasury must hold enough reward tokens for the pending total
  const owed = drops.reduce((a, d) => a + d.amountRaw, BigInt(0));
  const balInfo = await connection.getTokenAccountBalance(sourceAta).catch(() => null);
  const treasuryRaw = balInfo ? BigInt(balInfo.value.amount) : BigInt(0);
  logger.info('Treasury reward balance check', {
    owedRaw: owed.toString(),
    treasuryRaw: treasuryRaw.toString(),
  });
  if (treasuryRaw < owed) {
    throw new Error(`Treasury holds ${treasuryRaw} raw but ${owed} raw is owed — aborting`);
  }

  // Same ATA-rent policy as the distributor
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
    const led = await pool.query<{ wallet: string }>(
      'SELECT wallet FROM ata_rent_paid WHERE mint = $1 AND wallet = ANY($2)',
      [config.rewardTokenMint.toBase58(), missingWallets]
    );
    for (const row of led.rows) rentLedger.add(row.wallet);
  }

  const transferDrops: PendingDrop[] = [];
  const createDrops: PendingDrop[] = [];
  let skipped = 0;

  for (let i = 0; i < drops.length; i++) {
    const drop = drops[i];
    if (ataExists[i]) {
      transferDrops.push(drop);
    } else if (rentLedger.has(drop.wallet)) {
      await pool.query(
        `UPDATE distribution_payments SET status = 'skipped', error_message = 'ATA closed after the treasury already funded it — recreate it to resume receiving'
         WHERE distribution_id = $1 AND wallet = $2 AND status = 'pending'`,
        [distributionId, drop.wallet]
      );
      skipped++;
    } else if (drop.valueSol < config.ataRentThresholdSol) {
      await pool.query(
        `UPDATE distribution_payments SET status = 'skipped', error_message = 'Drop below ATA rent threshold — create your own reward-token ATA to receive'
         WHERE distribution_id = $1 AND wallet = $2 AND status = 'pending'`,
        [distributionId, drop.wallet]
      );
      skipped++;
    } else {
      createDrops.push(drop);
    }
  }

  logger.info('ATA rent policy applied', {
    transfers: transferDrops.length,
    newAtasFunded: createDrops.length,
    skipped,
  });

  let successCount = 0;
  let failCount = 0;

  const sendQueues: Array<{ batch: PendingDrop[]; withCreate: boolean }> = [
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
              config.walletPublicKey, destAta, owner, config.rewardTokenMint, rewardProgramId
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
          `UPDATE distribution_payments SET status = 'confirmed', tx_signature = $1, sent_at = NOW()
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
      }
      logger.info(`Batch ${batchIdx + 1}/${sendQueues.length} confirmed`, { tx: result.signature, count: batch.length, withCreate });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(`Batch ${batchIdx + 1} failed`, { error: msg });
      for (const drop of batch) {
        await pool.query(
          `UPDATE distribution_payments SET status = 'failed', error_message = $1
           WHERE distribution_id = $2 AND wallet = $3 AND status = 'pending'`,
          [msg, distributionId, drop.wallet]
        );
        failCount++;
      }
    }
  }

  const status = failCount === 0 ? 'completed' : successCount === 0 ? 'failed' : 'partial';
  await pool.query('UPDATE distributions SET status = $1, completed_at = NOW() WHERE id = $2', [status, distributionId]);
  logger.info('Distribution finalized', { distributionId, status, successCount, failCount, skipped });

}
