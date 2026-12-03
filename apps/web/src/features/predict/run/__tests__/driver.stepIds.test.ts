import {
  createFlowRunStore,
  createMemoryStorage,
  type FlowRunStore,
  type FlowTx,
  type TxGateway,
} from "@foresight/tx-orchestrator";
import { decodeFunctionData, UserRejectedRequestError, type Hash, type Log, type TransactionReceipt } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

import { depositNativeTx } from "@/lib/trade-executor/funding";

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

  it("counts setting up the trade wallet as no money moved", async () => {
    const { gateway } = chainOf();
    const declining: TxGateway = {
      ...gateway,
      sendTransaction: (tx) =>
        tx.to === addresses.factory
          ? gateway.sendTransaction(tx)
          : Promise.reject(new UserRejectedRequestError(new Error("rejected"))),
    };
    const driver = driverOf({ gateway: declining, reader: fakeReader({ deployed: false }), request: snapshot() });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("rejected"));

    expect(driver.getProgress().steps[0]).toMatchObject({ id: IDS.createExecutor, state: "success" });
    expect(driver.getProgress().moneyMoved).toBeUndefined();
  });

  it("counts a trade wallet set-up whose send errored as no money moved", async () => {
    const { gateway } = chainOf();
    const erroring: TxGateway = {
      ...gateway,
      sendTransaction: () => Promise.reject(Object.assign(new Error("node busy"), { code: -32_000 })),
    };
    const driver = driverOf({ gateway: erroring, reader: fakeReader({ deployed: false }), request: snapshot() });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("held"));

    expect(driver.getProgress().moneyMoved).toBeUndefined();
  });

  it("splits what an xDAI deposit found landed minted, once the read of its mint answers", async () => {
    const minted = (WAD * 8n) / 10n - 1_000n;
    const { gateway, sent } = chainOf();
    const deposit = depositNativeTx({ executor: addresses.executor, sDaiAdapter: addresses.sDaiAdapter, amount: WAD });
    let reads = 0;
    const reader: PredictReader = {
      ...fakeReader({ deployed: true }),
      landedSince: () => {
        reads += 1;
        // the second read, the mint's after the skip, hits a rate limit
        if (reads === 2) return Promise.reject(new Error("HTTP request failed. Status: 429"));
        return Promise.resolve([
          { to: deposit.to, value: deposit.value ?? 0n, input: deposit.data ?? "0x", collateralReceived: minted },
        ]);
      },
    };
    const request = snapshot({ depositNative: true, deposit: WAD, collateralIn: (WAD * 8n) / 10n });
    const driver = driverOf({ gateway, reader, request });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("rpc"));
    driver.retry();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(parentSplit(sent.find((tx) => tx.to === addresses.executor)!)).toBe(minted);
  });
});
