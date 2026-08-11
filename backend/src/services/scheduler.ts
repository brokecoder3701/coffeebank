import { config } from '../config';
import { logger } from '../utils/logger';
import { sleep } from '../utils/solana';
import { claimCreatorFees } from './claimer';
import { takeSnapshot } from './snapshot';
import { distributeRewardToken } from './distributor';
import { addToPot } from './cupEvents';

interface SchedulerState {
  running: boolean;
  lastCycleAt: string | null;
  cycleCount: number;
}

const state: SchedulerState = {
  running: false,
  lastCycleAt: null,
  cycleCount: 0,
};

export function getSchedulerState(): SchedulerState {
  return { ...state };
}

export function startScheduler(): void {
  if (state.running) {
    logger.warn('Scheduler already running');
    return;
  }

  state.running = true;
  logger.info('Scheduler started', { cycleMs: config.cycleMs });
  runLoop();
}

async function runLoop(): Promise<void> {
  while (state.running) {
    state.cycleCount++;
    state.lastCycleAt = new Date().toISOString();
    logger.info(`=== Cycle #${state.cycleCount} started ===`);

    try {
      // Step 1: Claim fees
      const claimResult = await claimCreatorFees();

      if (!claimResult || parseFloat(claimResult.amountSol) < config.minClaimSol) {
        logger.info('Nothing to distribute (below threshold or no claim)');
      } else {
        // Step 1b: Ops reserve — this slice of the claim stays in the treasury wallet
        const claimed = parseFloat(claimResult.amountSol);
        const opsReserve = claimed * (config.opsReservePercent / 100);
        let airdropSol = claimed - opsReserve;
        logger.info('Claim split', {
          claimed: claimed.toFixed(9),
          opsReserve: opsReserve.toFixed(9),
          airdropShare: airdropSol.toFixed(9),
        });

        // Step 1c: Optional cup-events pot slice comes out of the airdrop share
        if (config.cupEventsEnabled && config.dropReservePercent > 0) {
          const reserve = airdropSol * (config.dropReservePercent / 100);
          await addToPot(reserve);
          airdropSol -= reserve;
        }

        // Step 2: Take snapshot (only holders above MIN_HOLDING qualify)
        const snapshot = await takeSnapshot();

        if (snapshot.holderCount === 0) {
          logger.info('No qualified holders found, skipping distribution');
        } else {
          // Step 3: Buy the reward token with the airdrop share, airdrop it pro-rata
          const distResult = await distributeRewardToken(
            claimResult.claimRoundId,
            snapshot.snapshotId,
            snapshot.holders,
            airdropSol.toFixed(9),
            snapshot.totalSupply
          );
          logger.info(`Cycle #${state.cycleCount} complete`, {
            claimed: claimResult.amountSol,
            opsReserve: opsReserve.toFixed(9),
            airdropped: distResult.totalDistributed,
            holders: distResult.successCount,
            failed: distResult.failCount,
          });
        }
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      logger.error(`Cycle #${state.cycleCount} failed`, { error: errorMessage });
    }

    logger.info(`=== Cycle #${state.cycleCount} ended, waiting ${config.cycleMs}ms ===`);
    await sleep(config.cycleMs);
  }
}
