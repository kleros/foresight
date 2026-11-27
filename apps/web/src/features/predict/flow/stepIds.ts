export interface StepIds {
  createExecutor: string;
  addCredits: string;
  deposit: string;
  /** What every batch's id starts with. */
  batch: string;
  predict: (batch: number) => string;
}

/** The ids a predict run's steps carry, in storage and in the popup's timeline. */
export const STEP_ID = {
  createExecutor: "create-wallet",
  addCredits: "add-credits",
  deposit: "deposit",
  batch: "predict-",
  predict: (batch: number) => `predict-${batch}`,
} as const satisfies StepIds;

/** `STEP_ID` with every id under `prefix`. */
export const stepIdsUnder = (prefix: string): StepIds => ({
  createExecutor: `${prefix}${STEP_ID.createExecutor}`,
  addCredits: `${prefix}${STEP_ID.addCredits}`,
  deposit: `${prefix}${STEP_ID.deposit}`,
  batch: `${prefix}${STEP_ID.batch}`,
  predict: (batch) => `${prefix}${STEP_ID.predict(batch)}`,
});
