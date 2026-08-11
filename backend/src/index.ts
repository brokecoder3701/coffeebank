import express from 'express';
import cors from 'cors';
import { config } from './config';
import { logger } from './utils/logger';
import { runMigrations } from './db/migrate';
import { startScheduler } from './services/scheduler';
import { completeDistribution } from './services/completeDistribution';
import { startCupEvents } from './services/cupEvents';
import healthRouter from './routes/health';
import statsRouter from './routes/stats';
import distributionsRouter from './routes/distributions';
import holdersRouter from './routes/holders';
import eventsRouter from './routes/events';
import cupEventsRouter from './routes/cupEvents';

const app = express();

app.use(cors());
app.use(express.json());

// Routes
app.use('/api', healthRouter);
app.use('/api', statsRouter);
app.use('/api', distributionsRouter);
app.use('/api', holdersRouter);
app.use('/api', eventsRouter);
app.use('/api', cupEventsRouter);

async function main(): Promise<void> {
  logger.info('Starting PumpFun Revenue Share backend...');
  logger.info('Configuration loaded', {
    tokenMint: config.tokenMint.toBase58(),
    cycleMs: config.cycleMs,
    minHolding: config.minHolding,
    batchSize: config.batchSize,
    port: config.port,
  });

  // Run database migrations
  await runMigrations();

  // One-off recovery: finish a distribution that a deploy interrupted mid-send
  if (process.env.COMPLETE_DIST_ID) {
    const id = parseInt(process.env.COMPLETE_DIST_ID, 10);
    logger.warn(`COMPLETE_DIST_ID=${id} — completing interrupted distribution before normal boot`);
    try {
      await completeDistribution(id);
    } catch (err) {
      logger.error('completeDistribution failed', { error: err instanceof Error ? err.message : String(err) });
    }
  }

  // Start HTTP server
  app.listen(config.port, () => {
    logger.info(`HTTP server listening on port ${config.port}`);
  });

  // Master kill switch — with SCHEDULER_ENABLED=false the API keeps serving the
  // dashboard but no claims, buys or airdrops ever run
  if (!config.schedulerEnabled) {
    logger.warn('SCHEDULER_ENABLED=false — drop is PAUSED: API up, no claims/buys/airdrops will run');
    return;
  }

  // Start scheduler
  startScheduler();

  // Start randomized reward events (opt-in via CUP_EVENTS_ENABLED)
  if (config.cupEventsEnabled) {
    startCupEvents();
  }
}

main().catch((err) => {
  const errorMessage = err instanceof Error ? err.message : String(err);
  logger.error('Fatal startup error', { error: errorMessage });
  process.exit(1);
});
