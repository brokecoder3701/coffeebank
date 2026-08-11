import {
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
  SystemProgram,
} from '@solana/web3.js';
import {
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountIdempotentInstruction,
  createCloseAccountInstruction,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
} from '@solana/spl-token';
import { config } from '../config';
import { pool } from '../db/pool';
import { logger } from '../utils/logger';
import { getConnection } from '../utils/solana';

export interface ClaimResult {
  claimed: boolean;
  amountSol: string;
  txSignature: string;
  claimRoundId: number;
}

// Creator vault PDA — per-creator account that collects SOL (via WSOL) fees
// Seeds: ["creator-vault", creator_pubkey]
const [CREATOR_VAULT] = PublicKey.findProgramAddressSync(
  [Buffer.from('creator-vault'), config.walletPublicKey.toBuffer()],
  config.pumpswapProgram
);

// CollectCreatorFeeV2 discriminator
const COLLECT_CREATOR_FEE_V2_DISC = Buffer.from('cf118af204221338', 'hex');

// Event authority PDA
const [EVENT_AUTHORITY] = PublicKey.findProgramAddressSync(
  [Buffer.from('__event_authority')],
  config.pumpswapProgram
);

// ── Post-bonding: creator fees accrue on the PumpSwap AMM ──────────────────
// collect_coin_creator_fee discriminator
const COLLECT_COIN_CREATOR_FEE_DISC = Buffer.from('a039592ab58b2b42', 'hex');

// Creator vault authority PDA — seeds: ["creator_vault", creator_pubkey]
const [AMM_CREATOR_VAULT_AUTH] = PublicKey.findProgramAddressSync(
  [Buffer.from('creator_vault'), config.walletPublicKey.toBuffer()],
  config.pumpAmm
);

const [AMM_EVENT_AUTHORITY] = PublicKey.findProgramAddressSync(
  [Buffer.from('__event_authority')],
  config.pumpAmm
);

async function logEvent(type: string, message: string, data?: Record<string, unknown>): Promise<void> {
  await pool.query(
    'INSERT INTO events (type, message, data) VALUES ($1, $2, $3)',
    [type, message, data ? JSON.stringify(data) : null]
  );
}

function buildCollectCreatorFeeSOL(): TransactionInstruction {
  const creatorWsolAta = getAssociatedTokenAddressSync(config.wsolMint, config.walletPublicKey);
  const creatorVaultWsolAta = getAssociatedTokenAddressSync(config.wsolMint, CREATOR_VAULT, true);

  return new TransactionInstruction({
    programId: config.pumpswapProgram,
    keys: [
      { pubkey: config.walletPublicKey, isSigner: true, isWritable: true },          // [0] creator
      { pubkey: creatorWsolAta, isSigner: false, isWritable: true },                 // [1] creator WSOL ATA
      { pubkey: CREATOR_VAULT, isSigner: false, isWritable: true },                  // [2] creator vault PDA
      { pubkey: creatorVaultWsolAta, isSigner: false, isWritable: true },            // [3] creator vault WSOL ATA
      { pubkey: config.wsolMint, isSigner: false, isWritable: false },               // [4] WSOL mint
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },              // [5] Token Program
      { pubkey: ASSOCIATED_TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },   // [6] Associated Token Program
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },       // [7] System Program
      { pubkey: EVENT_AUTHORITY, isSigner: false, isWritable: false },               // [8] Event Authority PDA
      { pubkey: config.pumpswapProgram, isSigner: false, isWritable: false },        // [9] PumpSwap Program
    ],
    data: COLLECT_CREATOR_FEE_V2_DISC,
  });
}

/** Post-bonding claim: collects creator fees accrued on the PumpSwap AMM into the creator's WSOL ATA. */
function buildCollectAmmCreatorFee(): TransactionInstruction {
  const creatorWsolAta = getAssociatedTokenAddressSync(config.wsolMint, config.walletPublicKey);
  const vaultWsolAta = getAssociatedTokenAddressSync(config.wsolMint, AMM_CREATOR_VAULT_AUTH, true);

  return new TransactionInstruction({
    programId: config.pumpAmm,
    keys: [
      { pubkey: config.wsolMint, isSigner: false, isWritable: false },              // [0] quote mint (WSOL)
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },             // [1] quote token program
      { pubkey: config.walletPublicKey, isSigner: true, isWritable: true },         // [2] coin creator
      { pubkey: AMM_CREATOR_VAULT_AUTH, isSigner: false, isWritable: false },       // [3] creator vault authority PDA
      { pubkey: vaultWsolAta, isSigner: false, isWritable: true },                  // [4] creator vault WSOL ATA
      { pubkey: creatorWsolAta, isSigner: false, isWritable: true },                // [5] creator WSOL ATA (destination)
      { pubkey: AMM_EVENT_AUTHORITY, isSigner: false, isWritable: false },          // [6] event authority PDA
      { pubkey: config.pumpAmm, isSigner: false, isWritable: false },               // [7] PumpSwap AMM program
    ],
    data: COLLECT_COIN_CREATOR_FEE_DISC,
  });
}

/**
 * Reads how much is actually claimable from each fee source, so the skip
 * decision is based on balances — not on program log strings, which the empty
 * bonding-curve vault emits forever after bonding.
 */
async function getClaimableLamports(): Promise<{ bonding: bigint; amm: bigint }> {
  const connection = getConnection();
  let bonding = BigInt(0);
  let amm = BigInt(0);

  // Bonding-curve creator vault: WSOL ATA balance + native lamports above rent
  try {
    const vaultWsolAta = getAssociatedTokenAddressSync(config.wsolMint, CREATOR_VAULT, true);
    const bal = await connection.getTokenAccountBalance(vaultWsolAta);
    bonding += BigInt(bal.value.amount);
  } catch { /* ATA doesn't exist */ }
  try {
    const RENT_EXEMPT_0_BYTES = BigInt(890_880);
    const lamports = BigInt(await connection.getBalance(CREATOR_VAULT));
    if (lamports > RENT_EXEMPT_0_BYTES) bonding += lamports - RENT_EXEMPT_0_BYTES;
  } catch { /* no account */ }

  // PumpSwap AMM creator vault WSOL ATA (post-bonding fees accrue here)
  try {
    const ammVaultWsolAta = getAssociatedTokenAddressSync(config.wsolMint, AMM_CREATOR_VAULT_AUTH, true);
    const bal = await connection.getTokenAccountBalance(ammVaultWsolAta);
    amm += BigInt(bal.value.amount);
  } catch { /* ATA doesn't exist */ }

  return { bonding, amm };
}

export async function claimCreatorFees(): Promise<ClaimResult | null> {
  const connection = getConnection();

  await logEvent('claim_started', 'Starting fee claim cycle');
  logger.info('Starting fee claim...');

  try {
    const creatorWsolAta = getAssociatedTokenAddressSync(config.wsolMint, config.walletPublicKey);

    // Check claimable balances first — only include collect instructions that
    // have something to collect, and skip entirely below the claim threshold.
    const claimable = await getClaimableLamports();
    const totalClaimable = claimable.bonding + claimable.amm;
    const minClaimLamports = BigInt(Math.floor(config.minClaimSol * 1_000_000_000));
    logger.info('Claimable creator fees', {
      bondingCurve: formatSolAmount(claimable.bonding),
      pumpswapAmm: formatSolAmount(claimable.amm),
    });

    if (totalClaimable < minClaimLamports) {
      logger.info('No creator fees to collect (vaults below threshold)');
      await logEvent('claim_completed', 'No fees available to claim', { reason: 'vaults_below_threshold' });
      return null;
    }

    // Get native SOL balance BEFORE claim
    const balanceBefore = BigInt(await connection.getBalance(config.walletPublicKey, 'confirmed'));
    logger.info('SOL balance before claim', { balance: balanceBefore.toString() });

    // [1] Create WSOL ATA if needed (idempotent)
    const createAtaIx = createAssociatedTokenAccountIdempotentInstruction(
      config.walletPublicKey,
      creatorWsolAta,
      config.walletPublicKey,
      config.wsolMint
    );

    const instructions: TransactionInstruction[] = [createAtaIx];

    // [2] Collect from the bonding curve only if it holds anything (pre-bonding residue)
    if (claimable.bonding > BigInt(0)) instructions.push(buildCollectCreatorFeeSOL());

    // [3] Collect from the PumpSwap AMM (where fees accrue after bonding)
    if (claimable.amm > BigInt(0)) instructions.push(buildCollectAmmCreatorFee());

    // [4] Close WSOL ATA — unwraps WSOL back to native SOL in creator wallet
    instructions.push(createCloseAccountInstruction(
      creatorWsolAta,           // account to close
      config.walletPublicKey,   // destination for native SOL
      config.walletPublicKey    // authority
    ));

    // Build versioned transaction
    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
    const messageV0 = new TransactionMessage({
      payerKey: config.walletPublicKey,
      recentBlockhash: blockhash,
      instructions,
    }).compileToV0Message();

    const tx = new VersionedTransaction(messageV0);
    tx.sign([config.walletKeypair]);

    // Simulate first to surface hard failures before sending
    const sim = await connection.simulateTransaction(tx);
    if (sim.value.err) {
      throw new Error(`Simulation failed: ${JSON.stringify(sim.value.err)}`);
    }

    // Send for real
    const txSignature = await connection.sendTransaction(tx, {
      skipPreflight: true,
      maxRetries: 3,
    });
    logger.info('Claim transaction sent', { signature: txSignature });

    // Confirm
    await connection.confirmTransaction({
      signature: txSignature,
      blockhash,
      lastValidBlockHeight,
    }, 'confirmed');
    logger.info('Claim transaction confirmed', { signature: txSignature });

    // Get native SOL balance AFTER claim
    // Small delay to ensure balance is updated
    await new Promise(resolve => setTimeout(resolve, 2000));
    const balanceAfter = BigInt(await connection.getBalance(config.walletPublicKey, 'confirmed'));
    logger.info('SOL balance after claim', { balance: balanceAfter.toString() });

    // Calculate delta in lamports (SOL has 9 decimals)
    // Note: delta is net of tx fee; WSOL rent is returned by CloseAccount so it cancels out
    const deltaRaw = balanceAfter - balanceBefore;
    if (deltaRaw <= BigInt(0)) {
      logger.info('No fees to claim (delta = 0)');
      await logEvent('claim_completed', 'No fees available to claim', {
        txSignature,
        delta: '0',
      });
      return null;
    }

    // Convert raw lamports to human-readable (9 decimals)
    const amountSol = formatSolAmount(deltaRaw);
    logger.info('Fees claimed successfully', { amountSol, txSignature });

    // Record in database (amount_usdc column stores SOL values — schema unchanged)
    const insertResult = await pool.query<{ id: number }>(
      `INSERT INTO claim_rounds (tx_signature, amount_usdc, fee_account, status)
       VALUES ($1, $2, $3, 'completed') RETURNING id`,
      [txSignature, amountSol, CREATOR_VAULT.toBase58()]
    );

    const claimRoundId = insertResult.rows[0].id;

    await logEvent('claim_completed', `Claimed ${amountSol} SOL`, {
      txSignature,
      amountSol,
      claimRoundId,
    });

    return {
      claimed: true,
      amountSol,
      txSignature,
      claimRoundId,
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    logger.error('Fee claim failed', { error: errorMessage });
    await logEvent('claim_failed', `Fee claim failed: ${errorMessage}`, {
      error: errorMessage,
    });
    return null;
  }
}

function formatSolAmount(rawAmount: bigint): string {
  const whole = rawAmount / BigInt(1_000_000_000);
  const fraction = rawAmount % BigInt(1_000_000_000);
  const fractionStr = fraction.toString().padStart(9, '0');
  return `${whole}.${fractionStr}`;
}
