import type { ReactNode } from "react";

import type { FlowTx } from "@foresight/tx-orchestrator";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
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

/** A4 on the page: the group's Redeem lists each resolved question and sends one batch per question. */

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

function renderPopup(indexerBehind = false, members = popupMembers()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<GroupRedeemPopup members={members} indexerBehind={indexerBehind} />, { wrapper });
}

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

describe("the group page's Redeem", () => {
  it("lists each resolved question's parts, says the open one keeps trading, and redeems one batch per question", async () => {
    const shown = readOf().plan;
    renderPopup();
    await userEvent.click(await screen.findByRole("button", { name: /^Redeem \d/ }));
    const dialog = screen.getByRole("dialog");

    expect(within(dialog).getByRole("list", { name: "Main competition" })).toBeInTheDocument();
    expect(within(dialog).getByRole("list", { name: "Documentaries" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("list", { name: "Debut features" })).toBeNull();
    expect(within(dialog).getByText("Debut features has no result yet and keeps trading.")).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "Redeem" }));

    await waitFor(() => expect(within(dialog).getByRole("heading", { name: "Redeemed" })).toBeInTheDocument());
    expect(sent).toEqual([shown.members[0]!.tx, shown.members[1]!.tx]);
    expect(vi.mocked(sendRedeemBatch)).toHaveBeenCalledTimes(2);
    expect(within(dialog).getByTestId("redeem-send-20")).toHaveTextContent("redeemed to your trade wallet");
    expect(within(dialog).getByTestId("redeem-send-21")).toHaveTextContent("redeemed to your trade wallet");
  });

  it("greys out the popup's Redeem while the indexer trails the chain", async () => {
    renderPopup(true);
    await userEvent.click(await screen.findByRole("button", { name: /^Redeem \d/ }));
    const dialog = screen.getByRole("dialog");

    expect(within(dialog).getByRole("button", { name: "Redeem" })).toBeDisabled();
    expect(within(dialog).getByText(/catch up with the chain/)).toBeInTheDocument();
  });

  it("offers Try again for the question that stopped, after redeeming the other", async () => {
    const shown = readOf().plan;
    const send = vi.mocked(sendRedeemBatch).getMockImplementation()!;
    vi.mocked(sendRedeemBatch).mockImplementation(async (tx, owner, options) => {
      if (tx.data === shown.members[0]!.tx!.data) {
        options.onStage("signing");
        options.onStage("confirming");
        throw new Error("Transaction reverted.");
      }
      return send(tx, owner, options);
    });
    renderPopup();
    await userEvent.click(await screen.findByRole("button", { name: /^Redeem \d/ }));
    const dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Redeem" }));

    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Try again" })).toBeEnabled());
    expect(sent).toEqual([shown.members[1]!.tx]);
    expect(within(dialog).getByTestId("redeem-send-21")).toHaveTextContent("redeemed to your trade wallet");
    expect(within(dialog).getByTestId("redeem-send-20")).not.toHaveTextContent("redeemed");
  });

  it("redeems the rest where one question's session could not be read, and names it", async () => {
    const members = popupMembers().map((each) =>
      each.id === "21" ? { ...each, session: undefined, unread: true } : each,
    );
    vi.mocked(readGroupTradeWalletRedeem).mockImplementation((_client, { members: asked }) => {
      live = live.filter((each) => asked.some(({ id }) => id === each.sessionId));
      return Promise.resolve(readOf());
    });
    renderPopup(false, members);
    await userEvent.click(await screen.findByRole("button", { name: /^Redeem \d/ }));
    const dialog = screen.getByRole("dialog");

    expect(within(dialog).getByText("Could not read Documentaries. Redeem leaves it out.")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Redeem" }));
    await waitFor(() => expect(within(dialog).getByRole("heading", { name: "Redeemed" })).toBeInTheDocument());
    expect(sent).toHaveLength(1);
  });

  it("renders nothing while every question is open", () => {
    live = [0, 1, 2].map((key) => member(openSession(key)));
    const { container } = renderPopup();

    expect(container).toBeEmptyDOMElement();
    expect(readGroupTradeWalletRedeem).not.toHaveBeenCalled();
  });
});
