import type { ReactNode } from "react";

import type { FlowTx } from "@foresight/tx-orchestrator";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { readGroupTradeWalletRedeem, type GroupRedeemRead } from "@/features/resolution/api/getGroupTradeWalletRedeem";
import {
  CHAIN_ID,
  childMarketOf,
  member,
  openSession,
  OWNER,
  parentMarketOf,
  twoWinners,
} from "@/features/resolution/redeem/__tests__/support/group";
import { planGroupTradeWalletRedeem, type GroupRedeemMember } from "@/features/resolution/redeem/groupPlan";
import type { RedeemScope } from "@/features/resolution/redeem/tradeWalletBatchAllowed";

import { NOT_SENT_COPY, sendRedeemBatch } from "@/app/market/[parentMarket]/_components/useTradeWalletRedeem";

import { GroupRedeemPopup, type GroupRedeemMember as PopupMember } from "../GroupRedeemPopup";

/** Acceptance A4 of issue 2026-11-29-foresight-session-groups-7-one-market. */

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/config/chains", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/chains")>()),
  DEFAULT_CHAIN_ID: 100,
}));
vi.mock("wagmi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("wagmi")>()),
  useAccount: () => ({ address: OWNER, chainId: 100 }),
}));
vi.mock("@/features/resolution/api/getGroupTradeWalletRedeem", () => ({ readGroupTradeWalletRedeem: vi.fn() }));
vi.mock("@/app/market/[parentMarket]/_components/useTradeWalletRedeem", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/app/market/[parentMarket]/_components/useTradeWalletRedeem")>()),
  sendRedeemBatch: vi.fn(),
}));

const TITLES = ["Dramas", "Documentaries", "Shorts", "Animation"];

function scopeOf(each: GroupRedeemMember): RedeemScope {
  const children: RedeemScope["children"] = {};
  for (const [option, holdings] of Object.entries(each.childTokens)) {
    const child = each.resolution.children[Number(option)];
    if (child?.deployed && holdings) {
      children[Number(option)] = { market: child.market, tokens: holdings.map((holding) => holding.token) };
    }
  }
  return {
    collateral: each.collateral,
    parentMarket: each.parentMarket,
    parentTokens: each.parentTokens.map(({ token }) => token),
    children,
  };
}

/** The chain: a landed batch empties its member; `scopes` may be bent to depart from a member's own markets. */
const chain = {
  live: [] as GroupRedeemMember[],
  sent: [] as FlowTx[],
  scopeFor: (each: GroupRedeemMember): GroupRedeemMember => each,
};
const planOf = (members: readonly GroupRedeemMember[]) =>
  planGroupTradeWalletRedeem({ chainId: CHAIN_ID, owner: OWNER, members });
const readOf = (): GroupRedeemRead => ({
  plan: planOf(chain.live),
  scopes: Object.fromEntries(chain.live.map((each) => [each.sessionId, scopeOf(chain.scopeFor(each))])),
  failed: [],
});

const popupMembers = (): PopupMember[] =>
  chain.live.map((each, key) => ({
    id: each.sessionId,
    session: { sessionFactory: "0x5f00000000000000000000000000000000000000", sessionId: BigInt(each.sessionId) },
    title: TITLES[key]!,
    parentMarket: parentMarketOf(key),
    options: [0, 1, 2].map((outcomeIndex) => ({
      market: childMarketOf(key, outcomeIndex),
      outcomeIndex,
      name: `Film ${key}-${outcomeIndex}`,
    })),
    resolved: each.resolution.parent.resolved,
    unread: false,
    parentInvalid: false,
  }));

function renderPopup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<GroupRedeemPopup members={popupMembers()} indexerBehind={false} />, { wrapper });
}

beforeEach(() => {
  vi.clearAllMocks();
  chain.sent.length = 0;
  chain.scopeFor = (each) => each;
  vi.mocked(readGroupTradeWalletRedeem).mockImplementation(() => Promise.resolve(readOf()));
  vi.mocked(sendRedeemBatch).mockImplementation(async (tx, _owner, { onStage }) => {
    onStage("signing");
    chain.sent.push(tx);
    onStage("confirming");
    const landed = chain.live.findIndex((each) => planOf([each]).members[0]!.tx?.data === tx.data);
    chain.live[landed] = member({ ...twoWinners(landed), parentBalances: [], childBalances: {} });
    return {} as Awaited<ReturnType<typeof sendRedeemBatch>>;
  });
});

describe("the group page's Redeem (acceptance)", () => {
  it("A4 redeems each resolved member as its own batch, with the amounts planGroupTradeWalletRedeem plans, through the redeem guard", async () => {
    // members 0 and 2 resolved, 1 open; member 3 resolved but its batch departs from its own session's markets
    chain.live = [member(twoWinners(0)), member(openSession(1)), member(twoWinners(2)), member(twoWinners(3))];
    const bent = chain.live[3]!.sessionId;
    chain.scopeFor = (each) => (each.sessionId === bent ? chain.live[0]! : each);
    const planned = planOf(chain.live).members;
    renderPopup();

    await userEvent.click(await screen.findByRole("button", { name: /^Redeem \d/ }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("list", { name: TITLES[0] })).toBeInTheDocument();
    expect(within(dialog).getByRole("list", { name: TITLES[2] })).toBeInTheDocument();
    expect(within(dialog).queryByRole("list", { name: TITLES[1] })).toBeNull();

    await userEvent.click(within(dialog).getByRole("button", { name: "Redeem" }));
    await waitFor(() => expect(within(dialog).getByTestId(`redeem-send-${bent}`)).toHaveTextContent(NOT_SENT_COPY));

    // one batch per resolved member, each the batch the group plan built for it, in group order
    const byId = Object.fromEntries(planned.map((each) => [each.sessionId, each]));
    expect(chain.sent).toEqual([byId[chain.live[0]!.sessionId]!.tx, byId[chain.live[2]!.sessionId]!.tx]);
    expect(sendRedeemBatch).toHaveBeenCalledTimes(2);
    // the open member and the one the guard refused send nothing
    expect(chain.sent.some((tx) => tx.data === byId[bent]!.tx!.data)).toBe(false);
    expect(byId[chain.live[1]!.sessionId]?.tx ?? null).toBeNull();
    for (const id of [chain.live[0]!.sessionId, chain.live[2]!.sessionId]) {
      expect(within(dialog).getByTestId(`redeem-send-${id}`)).toHaveTextContent("redeemed to your trade wallet");
    }
  });
});
