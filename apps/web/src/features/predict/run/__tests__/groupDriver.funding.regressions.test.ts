import { createFlowRunStore, createMemoryStorage, type TxGateway } from "@foresight/tx-orchestrator";
import { decodeFunctionData, parseAbi } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SwapQuoter } from "@/lib/swap/types";

import { groupChain, isBatch, isDeposit, namesAny, parentSplits, sessionsOf } from "./support/groupChain";
import { chainState, fakeCreditsQuoter, fakeQuoter, landedTx, WAD } from "../../flow/__tests__/support/fakes";
import { cash, groupRequest, members, parentOf } from "../../flow/__tests__/support/group";
import type { GroupMember, GroupRequest } from "../../flow/group";
import type { PredictReader } from "../../flow/types";
import { sqrtPriceX96FromPrice } from "../../utils/poolMath";
import { createGroupPredictRun, type GroupPredictDriver } from "../groupDriver";

const TRANSFER = parseAbi(["function transfer(address to, uint256 amount)"]);

const drivers: GroupPredictDriver[] = [];
afterEach(() => {
  for (const driver of drivers.splice(0)) driver.dispose();
});

function run(args: {
  chain: { gateway: TxGateway; reader: PredictReader };
  group: readonly GroupMember[];
  request: GroupRequest;
  quoter?: SwapQuoter;
}) {
  const driver = createGroupPredictRun({
    gateway: args.chain.gateway,
    reader: args.chain.reader,
    quoter: args.quoter ?? fakeQuoter(),
    creditsQuoter: fakeCreditsQuoter(),
    groupId: "group-run",
    store: createFlowRunStore({ storage: createMemoryStorage() }),
    members: () => args.group,
    request: () => args.request,
  });
  drivers.push(driver);
  return driver;
}

describe("createGroupPredictRun's funding after an idle payer", () => {
  it("deposits once when the payer becomes idle after only its deposit landed", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group);
    const reader: PredictReader = {
      ...chain.reader,
      latestBlock: () => Promise.resolve(1n + BigInt(chain.sent.length)),
      landedSince: ({ fromBlock }) =>
        Promise.resolve(
          chain.sent.flatMap((tx, index) => {
            if (BigInt(index) + 2n < fromBlock) return [];
            const received = isDeposit(tx) ? decodeFunctionData({ abi: TRANSFER, data: tx.data! }).args[1] : 0n;
            return [landedTx(tx, received)];
          }),
        ),
    };
    const quoter = fakeQuoter({
      refuse: (request) =>
        chain.sent.some(isDeposit) && namesAny([request.tokenIn, request.tokenOut], group[0]!.options),
    });
    const driver = run({
      chain: { gateway: chain.gateway, reader },
      group,
      quoter,
      request: groupRequest(cash(2n * WAD), [WAD, WAD]),
    });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(driver.getProgress().subRuns.map((each) => [each.sessionId, each.state, each.idle])).toEqual([
      ["session-0", "idle", "no-route"],
      ["session-1", "settled", undefined],
    ]);
    expect(chain.sent.filter(isDeposit)).toHaveLength(1);
    expect(chain.sent.filter(isBatch).map((tx) => sessionsOf(tx, group))).toEqual([["session-1"]]);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group))).toEqual([
      { market: group[1]!.ctx.parentMarket, amount: WAD },
    ]);
    expect(chain.balances.collateral).toBe(WAD);
  });

  it("pins the remaining group's wallet balance before a new payer sends", async () => {
    const group = members([1, 1, 1]);
    const base = chainState();
    const chain = groupChain(group, {
      collateral: (5n * WAD) / 2n,
      state: (each) =>
        each.childMarket === group[0]!.options[0]!.childMarket
          ? chainState({
              pools: {
                up: { ...base.pools.up, sqrtPriceX96: sqrtPriceX96FromPrice(each.targetPriceWad, true) },
                down: { ...base.pools.down, sqrtPriceX96: sqrtPriceX96FromPrice(WAD - each.targetPriceWad, true) },
              },
            })
          : base,
    });
    const driver = run({
      chain,
      group,
      request: groupRequest({ ...cash(3n * WAD), deposit: WAD / 2n, collateralBefore: (5n * WAD) / 2n }, [
        WAD,
        WAD,
        WAD,
      ]),
    });
    let drained = false;
    driver.subscribe(() => {
      if (!drained && driver.getProgress().subRuns[0]?.state === "idle") {
        drained = true;
        chain.balances.collateral = (6n * WAD) / 5n;
      }
    });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("balance"));

    expect(drained).toBe(true);
    expect(chain.sent).toEqual([]);
    expect(chain.balances.collateral).toBe((6n * WAD) / 5n);
  });
});

describe("createGroupPredictRun's frozen member anchors", () => {
  it("refuses a later member whose parent changes in place after the first member signs", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group, {
      onSend: (tx) => {
        if (sessionsOf(tx, group).includes("session-0")) group[1]!.ctx.parentMarket = parentOf(0xee);
      },
    });
    const driver = run({ chain, group, request: groupRequest(cash(2n * WAD), [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("sessions-changed"));

    expect(driver.getProgress().subRuns.map((each) => [each.sessionId, each.state])).toEqual([
      ["session-0", "settled"],
      ["session-1", "pending"],
    ]);
    expect(chain.sent.filter(isDeposit)).toHaveLength(1);
    expect(chain.sent.filter(isBatch).map((tx) => sessionsOf(tx, group))).toEqual([["session-0"]]);
    expect(chain.balances.collateral).toBe(WAD);
  });
});
