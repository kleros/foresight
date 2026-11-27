import {
  createFlowRunStore,
  createMemoryStorage,
  type FlowRunStore,
  type FlowTx,
  type TxGateway,
} from "@foresight/tx-orchestrator";
import { decodeFunctionData, type Hash, type Log, type TransactionReceipt } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

import { gnosisRouterAbi, tradeExecutorAbi } from "@/config/contracts";

import {
  addresses,
  chainState,
  ctx,
  fakeQuoter,
  fakeReader,
  mintLog,
  option,
  poolQuoter,
  snapshot,
  WAD,
} from "../../flow/__tests__/support/fakes";
import { optionsPerBatch } from "../../flow/plan";
import { stepIdsUnder } from "../../flow/stepIds";
import type { PredictCtx, PredictReader, PredictSnapshot } from "../../flow/types";
import { CREDITS_SLIPPAGE_BPS, SLIPPAGE_BPS } from "../../oracle/tolerances";
import { previewTrades } from "../../utils/plan";
import { createPredictRun } from "../driver";
import type { PredictDriver } from "../types";

/** A sub-run's ids, as a grouped run gives each session. */
const IDS = stepIdsUnder("session-1/");

const drivers: PredictDriver[] = [];
afterEach(() => {
  for (const driver of drivers.splice(0)) driver.dispose();
});

/** Every send mines; the nth executor batch in `reverts` reverts, and the deposit's receipt carries `logs`. */
function chainOf(opts: { reverts?: number[]; depositLogs?: Log[] } = {}) {
  const sent: FlowTx[] = [];
  const reverted = new Set<Hash>();
  const logs = new Map<Hash, Log[]>();
  const receipt = (hash: Hash) =>
    ({
      transactionHash: hash,
      status: reverted.has(hash) ? "reverted" : "success",
      blockNumber: 2n,
      logs: logs.get(hash) ?? [],
    }) as unknown as TransactionReceipt;
  const gateway: TxGateway = {
    sendTransaction: (tx) => {
      sent.push(tx);
      const hash = `0x${sent.length.toString(16).padStart(64, "0")}` as Hash;
      if (tx.to === addresses.executor) {
        const nth = sent.filter((each) => each.to === addresses.executor).length;
        if (opts.reverts?.includes(nth)) reverted.add(hash);
      } else if (opts.depositLogs) logs.set(hash, opts.depositLogs);
      return Promise.resolve(hash);
    },
    waitForReceipt: ({ hash }) => Promise.resolve(receipt(hash)),
    getReceipt: (hash) => Promise.resolve(receipt(hash)),
    isKnown: () => Promise.resolve(true),
  };
  return { gateway, sent };
}

function driverOf(args: {
  gateway: TxGateway;
  reader?: PredictReader;
  request: PredictSnapshot;
  store?: FlowRunStore;
  quoter?: ReturnType<typeof fakeQuoter>;
  settings?: () => PredictSnapshot["slippage"];
}) {
  const driver = createPredictRun({
    gateway: args.gateway,
    reader: args.reader ?? fakeReader({ deployed: true }),
    quoter: args.quoter ?? fakeQuoter(),
    flowId: "group-run/run/session-1",
    ctx: () => ctx(),
    snapshot: () => ({ ...args.request, slippage: args.settings?.() ?? args.request.slippage }),
    ...(args.settings ? { slippage: args.settings } : {}),
    store: args.store ?? createFlowRunStore({ storage: createMemoryStorage() }),
    stepIds: IDS,
  });
  drivers.push(driver);
  return driver;
}

/** What batch `tx` splits at the parent. */
function parentSplit(tx: FlowTx): bigint {
  const batch = decodeFunctionData({ abi: tradeExecutorAbi, data: tx.data! });
  let sum = 0n;
  for (const call of batch.args[0] ?? []) {
    if (call.to !== addresses.router) continue;
    const inner = decodeFunctionData({ abi: gnosisRouterAbi, data: call.data });
    if (inner.functionName === "splitPosition" && inner.args[1] === addresses.parentMarket) sum += inner.args[2];
  }
  return sum;
}

describe("createPredictRun under a sub-run's step ids (A3)", () => {
  it("names its steps and counts its batches under the ids it was given", async () => {
    const { gateway } = chainOf();
    const driver = driverOf({ gateway, request: snapshot() });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(driver.getProgress().steps.map((row) => row.id)).toEqual([IDS.createExecutor, IDS.deposit, IDS.predict(1)]);
    expect(driver.getProgress()).toMatchObject({ batches: 1, batchesDone: 1 });
  });

  it("splits what an xDAI deposit minted, as its own receipt shows", async () => {
    const minted = (WAD * 8n) / 10n - 1_000n;
    const { gateway, sent } = chainOf({ depositLogs: [mintLog(minted)] });
    const request = snapshot({ depositNative: true, deposit: WAD, collateralIn: (WAD * 8n) / 10n });
    const driver = driverOf({ gateway, request });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(parentSplit(sent.find((tx) => tx.to === addresses.executor)!)).toBe(minted);
  });

  it("offers to rebuild a reverted batch from fresh quotes", async () => {
    const { gateway, sent } = chainOf({ reverts: [1] });
    const driver = driverOf({ gateway, request: snapshot() });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure).toEqual({ reason: "reverted", retryable: true }));
    driver.retry();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(sent.filter((tx) => tx.to === addresses.executor)).toHaveLength(2);
  });

  it("stops a recovered run whose deposit may have been signed with no hash kept", async () => {
    const store = createFlowRunStore({ storage: createMemoryStorage() });
    store.save<PredictSnapshot, PredictCtx>({
      flowId: "group-run/run/session-1",
      adapterId: "predict-flow",
      status: "running",
      ctx: ctx(),
      snapshot: snapshot(),
      steps: [
        { stepId: IDS.createExecutor, label: "Set up your trade wallet", outcome: { status: "skipped" } },
        { stepId: IDS.deposit, label: "Add money", outcome: { status: "awaiting-signature" } },
        { stepId: IDS.predict(1), label: "Making your prediction", outcome: { status: "pending" } },
      ],
    });
    const { gateway, sent } = chainOf();
    const driver = driverOf({ gateway, request: snapshot(), store });

    driver.recover();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("deposit-unconfirmed"));
    expect(sent).toEqual([]);
  });

  it("re-plans at new slippage only the batches still to land", async () => {
    const options = [option(1), option(2), option(3)];
    const state = chainState();
    const request = snapshot({
      options,
      deposit: WAD,
      collateralIn: WAD,
      slippage: { tradeBps: SLIPPAGE_BPS, creditsBps: CREDITS_SLIPPAGE_BPS },
    });
    let split = false;
    const { gateway, sent } = chainOf({ reverts: [2] });
    const watched: TxGateway = {
      ...gateway,
      sendTransaction: (tx) => {
        if (tx.to === addresses.executor) split = true;
        return gateway.sendTransaction(tx);
      },
    };
    const live = () => (split ? chainState({ underlying: WAD }) : state);
    let gas = 1_000_000n;
    while (optionsPerBatch(gas, false) !== 1) gas += 100_000n;
    let settings = request.slippage;
    const driver = driverOf({
      gateway: watched,
      reader: fakeReader({ deployed: true, state: live, blockGasLimit: gas }),
      quoter: poolQuoter(options, live),
      request,
      settings: () => settings,
    });
    const plan = previewTrades(
      { pools: state.pools, targetPriceWad: options[0]!.targetPriceWad, held: state.held, splitAmount: WAD },
      SLIPPAGE_BPS,
    )!;

    driver.start({ plans: Object.fromEntries(options.map((each) => [each.childMarket.toLowerCase(), plan])) });
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("reverted"));
    expect(driver.getProgress().batchesDone).toBe(1);
    const signed = sent.length;

    settings = { ...settings, tradeBps: 1_000 };
    driver.retry();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("moved"));

    expect(driver.getProgress().moved?.markets).toEqual([options[1]!.childMarket, options[2]!.childMarket]);
    expect(sent).toHaveLength(signed);
  });
});
