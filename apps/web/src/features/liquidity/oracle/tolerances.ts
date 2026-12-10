/** Hundredths of a percent a mint's or a withdrawal's token amounts may fall below what the popup showed. */
export const LIQUIDITY_SLIPPAGE_BPS = 100;

/** Seconds a mint or a withdrawal stays valid once signed. */
export const LIQUIDITY_DEADLINE_SECONDS = 30n * 60n;

/** Swapr's Algebra v1 tick spacing; read from the pool when it exists, assumed for one the run creates. */
export const NEW_POOL_TICK_SPACING = 60;

/** How far a seeded pool's price may end from the price the popup showed, in ticks. */
export const SEED_PRICE_TOLERANCE_TICKS = 1;

/** The least and most UP price a branch may be seeded at, in basis points of the parent outcome token. */
export const MIN_SEED_PRICE_BPS = 100n;
export const MAX_SEED_PRICE_BPS = 9_900n;

/** Rounding a branch may leave unused in the wallet, per token, in wei. */
export const DUST_WEI = 10n ** 6n;

/** Hundredths of a percent an xDAI split's minted sDAI may fall below `previewDeposit`: interest raises the rate between preview and split. */
export const MINT_RATE_MARGIN_BPS = 1n;

/** Native balance an xDAI split always leaves for gas: 0.01 xDAI. */
export const GAS_RESERVE_WEI = 10n ** 16n;

/**
 * Gas a wallet's atomic batch may spend, as one transaction under Gnosis's 17M block limit. A run planned above it
 * signs one transaction at a time instead.
 */
export const ATOMIC_BATCH_GAS = 16_000_000n;

/** Gas an Algebra pool's creation costs, measured at about 7M on a Gnosis fork. */
export const POOL_CREATE_GAS = 7_000_000n;

/** Gas any other call of a run is counted at: an approval, a split, a mint into a pool, a withdrawal. */
export const CALL_GAS = 250_000n;

/** Per-token scale of the throwaway position a self-realign trades against, in wei. */
export const REALIGN_DUST_WEI = 10n ** 12n;

/** Signatures, one at a time, a seed from the wallet may ask for before the popup suggests the trade wallet. */
export const TRADE_WALLET_SUGGESTED_ABOVE_SIGNATURES = 15;
