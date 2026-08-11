/**
 * Centralised front-end configuration.
 * Every value is driven by a NEXT_PUBLIC_ environment variable so forks only
 * need to set their .env on Vercel — no code changes required.
 */
export const config = {
  tokenName: process.env.NEXT_PUBLIC_TOKEN_NAME || "$COFFEEBANK",
  tokenCA: process.env.NEXT_PUBLIC_TOKEN_CA || "",
  apiUrl: process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000",
  twitterUrl: process.env.NEXT_PUBLIC_TWITTER_URL || "",
  tokenDescription:
    process.env.NEXT_PUBLIC_TOKEN_DESCRIPTION ||
    "The most trusted bank on Solana. Jeets fund the vault, hodlers earn the interest. Hold 200k+ $COFFEEBANK, receive $COFFEE airdrops automatically. Built on trust. 🏦",
}
