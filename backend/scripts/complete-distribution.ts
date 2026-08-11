/**
 * Local wrapper: completes an interrupted distribution.
 * Usage: DIST_ID=1 npx tsx scripts/complete-distribution.ts
 * (In production, set COMPLETE_DIST_ID on the service instead — runs at boot.)
 */
import { completeDistribution } from '../src/services/completeDistribution';
import { pool } from '../src/db/pool';
import { logger } from '../src/utils/logger';

completeDistribution(parseInt(process.env.DIST_ID || '1', 10))
  .catch((err) => {
    logger.error('complete-distribution failed', { error: err instanceof Error ? err.message : String(err) });
    process.exitCode = 1;
  })
  .finally(() => pool.end());
