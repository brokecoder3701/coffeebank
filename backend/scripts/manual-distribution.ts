/**
 * One-off distribution for SOL that was claimed manually (outside the scheduler),
 * e.g. via the pump.fun UI. Applies the standard tokenomics: OPS_RESERVE_PERCENT
 * stays in the treasury, the rest market-buys the reward token and airdrops it
 * to qualified holders. Records a claim round + distribution so the dashboard
 * stays consistent.
 *
 * Usage:
 *   MANUAL_CLAIM_SOL=1 MANUAL_CLAIM_TX=<signature> npx tsx scripts/manual-distribution.ts
 * plus the usual required env (WALLET_PRIVATE_KEY, TOKEN_MINT, DATABASE_URL, SOLANA_RPC_URL).
 */
import { config } from '../src/config';
import { pool } from '../src/db/pool';
import { runMigrations } from '../src/db/migrate';
import { takeSnapshot } from '../src/services/snapshot';
import { distributeRewardToken } from '../src/services/distributor';

async function main(): Promise<void> {
  const amountSol = parseFloat(process.env.MANUAL_CLAIM_SOL || '');
  if (!amountSol || amountSol <= 0) {
    throw new Error('Set MANUAL_CLAIM_SOL to the amount of SOL that was claimed manually');
  }
  const txSignature = process.env.MANUAL_CLAIM_TX || `manual-${Date.now()}`;

  await runMigrations();

  const opsReserve = amountSol * (config.opsReservePercent / 100);
  const airdropSol = amountSol - opsReserve;
  console.log(`Manual claim: ${amountSol} SOL → ops ${opsReserve.toFixed(9)} / airdrop ${airdropSol.toFixed(9)}`);

  const insert = await pool.query<{ id: number }>(
    `INSERT INTO claim_rounds (tx_signature, amount_usdc, fee_account, status)
     VALUES ($1, $2, 'manual-claim', 'completed') RETURNING id`,
    [txSignature, amountSol.toFixed(9)]
  );
  const claimRoundId = insert.rows[0].id;

  const snapshot = await takeSnapshot();
  if (snapshot.holderCount === 0) throw new Error('No qualified holders in snapshot');
  console.log(`Snapshot #${snapshot.snapshotId}: ${snapshot.holderCount} qualified holders`);

  const result = await distributeRewardToken(
    claimRoundId,
    snapshot.snapshotId,
    snapshot.holders,
    airdropSol.toFixed(9),
    snapshot.totalSupply
  );

  console.log('Distribution result:', result);
  await pool.end();
}

main().catch((err) => {
  console.error('Manual distribution failed:', err);
  process.exit(1);
});
