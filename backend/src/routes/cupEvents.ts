import { Router, Request, Response } from 'express';
import { pool } from '../db/pool';
import { config } from '../config';
import { getPotBalance, getCupEventsState } from '../services/cupEvents';

const router = Router();

/**
 * GET /api/cup-events
 * Recent randomized reward events plus the current pot balance.
 */
router.get('/cup-events', async (req: Request, res: Response) => {
  try {
    const limit = Math.min(parseInt((req.query.limit as string) || '20', 10), 100);

    const [events, pot] = await Promise.all([
      pool.query(
        `SELECT id, type, amount_sol AS "amountSol", winner_count AS "winnerCount",
                winners, tx_signatures AS "txSignatures", status,
                error_message AS "errorMessage", created_at AS "createdAt",
                completed_at AS "completedAt"
         FROM cup_events
         ORDER BY created_at DESC
         LIMIT $1`,
        [limit]
      ),
      getPotBalance(),
    ]);

    res.json({
      enabled: config.cupEventsEnabled,
      intervalMs: config.cupEventsIntervalMs,
      potSol: pot.toFixed(9),
      state: getCupEventsState(),
      events: events.rows,
    });
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: errorMessage });
  }
});

export default router;
