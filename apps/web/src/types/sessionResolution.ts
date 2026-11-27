import type { Address } from "viem";

export interface Payouts {
  payoutNumerators: bigint[];
  payoutDenominator: bigint;
}

/** `payoutNumerators` holds the parent's options, then INVALID. */
export type ParentResolution =
  | { resolved: false }
  | ({ resolved: true; invalid: boolean; winningOutcomes: number[] } & Payouts);

/** `payoutNumerators` is [DOWN, UP, INVALID]. */
export type ChildResolution =
  | { deployed: false }
  | ({ deployed: true; market: Address } & (
      | { resolved: false }
      | ({ resolved: true; invalid: boolean; finalValue: number | null } & Payouts)
    ));

/** `children` is keyed by parent outcome index and holds exactly the requested indexes. */
export interface SessionResolution {
  parent: ParentResolution;
  children: Partial<Record<number, ChildResolution>>;
}
