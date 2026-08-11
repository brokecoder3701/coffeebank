import dotenv from 'dotenv';
import { PublicKey, Keypair } from '@solana/web3.js';
import bs58 from 'bs58';

dotenv.config();

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`[FATAL] Missing required environment variable: ${name}`);
    process.exit(1);
  }
  return value;
}

function optionalEnv(name: string, defaultValue: string): string {
  return process.env[name] || defaultValue;
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface Config {
  walletPrivateKey: Uint8Array;
  walletKeypair: Keypair;
  walletPublicKey: PublicKey;
  tokenMint: PublicKey;
  databaseUrl: string;
  solanaRpcUrl: string;
  wsolMint: PublicKey;
  pumpswapProgram: PublicKey;
  pumpAmm: PublicKey;
  feeAccount: PublicKey;
  cycleMs: number;
  minHolding: number;
  batchSize: number;
  port: number;
  minClaimSol: number;
  tokenDecimals: number;
  // Reward airdrop — claimed SOL buys the reward token, which is airdropped to holders
  rewardTokenMint: PublicKey;
  rewardTokenDecimals: number;
  opsReservePercent: number;
  // The treasury only funds a recipient's reward-token ATA (~0.002 SOL rent) when
  // their drop is worth at least this many SOL, and at most once per wallet ever
  ataRentThresholdSol: number;
  // Safety net: after this many consecutive below-threshold skips, the treasury
  // funds the wallet's ATA anyway (0 disables). Keeps zero-volume stretches from
  // locking small holders out forever without opening the instant-funding attack
  // surface (mass wallet farming for ATA rent).
  ataSkipGraceCycles: number;
  // Wallets excluded from snapshots/airdrops (comma-separated env), e.g. LP/pool wallets
  excludedWallets: string[];
  // Anti-whale cap: holders at or above this % of total token supply get no rewards
  maxHoldingPercent: number;
  // Master kill switch: when false, the API stays up but NOTHING moves money —
  // no claims, no buys, no airdrops, no tung events
  schedulerEnabled: boolean;
  // Drop Events — randomized reward engine
  cupEventsEnabled: boolean;
  cupEventsIntervalMs: number;
  dropReservePercent: number;
  dropSpendPercent: number;
  dropMinPotSol: number;
  dropLuckyCount: number;
  dropLuckyWeighted: boolean;
  dropSmallSaversPercent: number;
  dropMinPaymentSol: number;
  dropEventWeights: Record<string, number>;
  buybackSlippageBps: number;
  jupiterApiUrl: string;
}

function parseWeights(raw: string): Record<string, number> {
  const weights: Record<string, number> = {};
  for (const pair of raw.split(',')) {
    const [name, value] = pair.split(':').map((s) => s.trim());
    const weight = parseFloat(value);
    if (name && !isNaN(weight) && weight > 0) weights[name] = weight;
  }
  return weights;
}

function loadConfig(): Config {
  const walletKeyStr = requireEnv('WALLET_PRIVATE_KEY');
  const walletPrivateKey = bs58.decode(walletKeyStr);
  const walletKeypair = Keypair.fromSecretKey(walletPrivateKey);

  return {
    walletPrivateKey,
    walletKeypair,
    walletPublicKey: walletKeypair.publicKey,
    tokenMint: new PublicKey(requireEnv('TOKEN_MINT')),
    databaseUrl: requireEnv('DATABASE_URL'),
    solanaRpcUrl: requireEnv('SOLANA_RPC_URL'),
    wsolMint: new PublicKey(optionalEnv('WSOL_MINT', 'So11111111111111111111111111111111111111112')),
    pumpswapProgram: new PublicKey(optionalEnv('PUMPSWAP_PROGRAM', '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P')),
    pumpAmm: new PublicKey(optionalEnv('PUMP_AMM', 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA')),
    feeAccount: new PublicKey(optionalEnv('FEE_ACCOUNT', 'wrYFA52opsGRt4m4GMgNFjxKNvFh1VGJ66inTdiH2Wq')),
    cycleMs: parseInt(optionalEnv('CYCLE_MS', '300000'), 10),
    minHolding: parseInt(optionalEnv('MIN_HOLDING', '200000'), 10),
    batchSize: parseInt(optionalEnv('BATCH_SIZE', '10'), 10),
    port: parseInt(optionalEnv('PORT', '4000'), 10),
    minClaimSol: parseFloat(optionalEnv('MIN_CLAIM_SOL', '0.0001')),
    tokenDecimals: parseInt(optionalEnv('TOKEN_DECIMALS', '6'), 10),
    // $COFFEE — reward token; set REWARD_TOKEN_MINT to the real $COFFEE mint at launch
    rewardTokenMint: new PublicKey(optionalEnv('REWARD_TOKEN_MINT', 'Ai66LHZG9MCzg1WKdawwqduVAXpNDUuV8M3uyq5ppump')),
    rewardTokenDecimals: parseInt(optionalEnv('REWARD_TOKEN_DECIMALS', '6'), 10),
    opsReservePercent: parseFloat(optionalEnv('OPS_RESERVE_PERCENT', '20')),
    ataRentThresholdSol: parseFloat(optionalEnv('ATA_RENT_THRESHOLD_SOL', '0.002')),
    ataSkipGraceCycles: parseInt(optionalEnv('ATA_SKIP_GRACE_CYCLES', '10'), 10),
    // Set to the PumpSwap LP wallet post-bonding so the pool never collects airdrops
    excludedWallets: optionalEnv('EXCLUDED_WALLETS', '')
      .split(',').map((w) => w.trim()).filter(Boolean),
    maxHoldingPercent: parseFloat(optionalEnv('MAX_HOLDING_PERCENT', '3.8')),
    schedulerEnabled: optionalEnv('SCHEDULER_ENABLED', 'true').toLowerCase() === 'true',
    cupEventsEnabled: optionalEnv('CUP_EVENTS_ENABLED', 'false').toLowerCase() === 'true',
    cupEventsIntervalMs: parseInt(optionalEnv('CUP_EVENTS_INTERVAL_MS', '900000'), 10),
    dropReservePercent: parseFloat(optionalEnv('CUP_RESERVE_PERCENT', '20')),
    dropSpendPercent: parseFloat(optionalEnv('CUP_SPEND_PERCENT', '100')),
    dropMinPotSol: parseFloat(optionalEnv('CUP_MIN_POT_SOL', '0.05')),
    dropLuckyCount: parseInt(optionalEnv('CUP_LUCKY_COUNT', '20'), 10),
    dropLuckyWeighted: optionalEnv('CUP_LUCKY_WEIGHTED', 'true').toLowerCase() === 'true',
    dropSmallSaversPercent: parseFloat(optionalEnv('CUP_SMALL_SAVERS_PERCENT', '30')),
    dropMinPaymentSol: parseFloat(optionalEnv('CUP_MIN_PAYMENT_SOL', '0.001')),
    dropEventWeights: parseWeights(optionalEnv(
      'CUP_EVENT_WEIGHTS',
      'buyback_airdrop:30,lucky_vault:25,golden_bat:15,small_savers:15,bank_holiday:15'
    )),
    buybackSlippageBps: parseInt(optionalEnv('BUYBACK_SLIPPAGE_BPS', '300'), 10),
    jupiterApiUrl: optionalEnv('JUPITER_API_URL', 'https://lite-api.jup.ag/swap/v1'),
  };
}

export const config = loadConfig();
