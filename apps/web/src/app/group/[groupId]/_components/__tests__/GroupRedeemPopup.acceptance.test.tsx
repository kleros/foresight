import type { FlowTx } from "@foresight/tx-orchestrator";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

import { sendRedeemBatch } from "@/app/market/[parentMarket]/_components/useTradeWalletRedeem";

import { GroupRedeemPopup, type GroupRedeemMember as PopupMember } from "../GroupRedeemPopup";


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

let live: GroupRedeemMember[] = [];
const readOf = (): GroupRedeemRead => ({
  plan: planGroupTradeWalletRedeem({ chainId: CHAIN_ID, owner: OWNER, members: live }),
  scopes: Object.fromEntries(live.map((each) => [each.sessionId, scopeOf(each)])),
  failed: [],
});
const sent: FlowTx[] = [];

const popupMembers = (): PopupMember[] =>
  [0, 1, 2].map((key) => ({
    id: `${20 + key}`,
    session: { sessionFactory: "0x5f00000000000000000000000000000000000000", sessionId: BigInt(20 + key) },
    title: ["Main competition", "Documentaries", "Debut features"][key],
    parentMarket: parentMarketOf(key),
    options: [0, 1, 2].map((outcomeIndex) => ({
      market: childMarketOf(key, outcomeIndex),
      outcomeIndex,
      name: `Film ${key}-${outcomeIndex}`,
    })),
    resolved: live[key]!.resolution.parent.resolved,
    unread: false,
    parentInvalid: false,
  }));

beforeEach(() => {
  live = [member(twoWinners(0)), member(twoWinners(1)), member(openSession(2))];
  sent.length = 0;
  vi.mocked(readGroupTradeWalletRedeem).mockImplementation(() => Promise.resolve(readOf()));
  vi.mocked(sendRedeemBatch).mockImplementation(async (tx, _owner, { onStage }) => {
    onStage("signing");
    sent.push(tx);
    onStage("confirming");
    const position = live.findIndex(
      (each) =>
        planGroupTradeWalletRedeem({ chainId: CHAIN_ID, owner: OWNER, members: [each] }).members[0]!.tx?.data ===
        tx.data,
    );
    live[position] = member({ ...twoWinners(position), parentBalances: [], childBalances: {} });
    return {} as Awaited<ReturnType<typeof sendRedeemBatch>>;
  });
});
afterEach(() => vi.clearAllMocks());

describe("group redeem copy acceptance", () => {
  it("A6 a group redeem with nothing to redeem says Nothing left to redeem in this group.", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <GroupRedeemPopup members={popupMembers()} indexerBehind={false} />
      </QueryClientProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: /^Redeem \d/ }));
    const dialog = screen.getByRole("dialog");

    // the questions get redeemed elsewhere while the popup is open, and the read refreshes
    live = [
      member({ ...twoWinners(0), parentBalances: [], childBalances: {} }),
      member({ ...twoWinners(1), parentBalances: [], childBalances: {} }),
      member(openSession(2)),
    ];
    expect(readOf().plan.members.every((each) => !each.tx)).toBe(true);
    await act(() => client.refetchQueries());

    expect(await within(dialog).findByText("Nothing left to redeem in this group.")).toBeInTheDocument();
    expect(within(dialog).queryByText(/Nothing left to redeem in this session/)).toBeNull();
    expect(sendRedeemBatch).not.toHaveBeenCalled();
  });
});
