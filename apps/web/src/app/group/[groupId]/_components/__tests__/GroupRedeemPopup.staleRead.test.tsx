import type { ReactNode } from "react";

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
import { indexerBehindKey } from "@/features/sessions/api/indexerLagQuery";

import { GroupRedeemPopup, type GroupRedeemMember as PopupMember } from "../GroupRedeemPopup";

const OTHER = "0x0000000000000000000000000000000000000b0b";
let mockAccount: { address: string; chainId: number } = { address: OWNER, chainId: 100 };

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/config/chains", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/chains")>()),
  DEFAULT_CHAIN_ID: 100,
}));
vi.mock("wagmi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("wagmi")>()),
  useAccount: () => mockAccount,
}));
vi.mock("@/features/resolution/api/getGroupTradeWalletRedeem", () => ({ readGroupTradeWalletRedeem: vi.fn() }));

let live: GroupRedeemMember[] = [];
let failed: string[] = [];
const readOf = (): GroupRedeemRead => {
  const read = live.filter((each) => !failed.includes(each.sessionId));
  return {
    plan: planGroupTradeWalletRedeem({ chainId: CHAIN_ID, owner: OWNER, members: read }),
    scopes: {},
    failed: live.flatMap((each) => (failed.includes(each.sessionId) ? [each.sessionId] : [])),
  };
};

const popupMembers = (): PopupMember[] =>
  live.map((each, key) => ({
    id: each.sessionId,
    session: { sessionFactory: "0x5f00000000000000000000000000000000000000", sessionId: BigInt(20 + key) },
    title: ["Main competition", "Documentaries", "Debut features"][key],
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

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

function renderPopup(client: QueryClient, indexerBehind = false) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<GroupRedeemPopup members={popupMembers()} indexerBehind={indexerBehind} />, { wrapper });
}

beforeEach(() => {
  mockAccount = { address: OWNER, chainId: 100 };
  failed = [];
  vi.mocked(readGroupTradeWalletRedeem).mockImplementation(() => Promise.resolve(readOf()));
});
afterEach(() => vi.clearAllMocks());

describe("the group Redeem's read", () => {
  it("says the read failed and offers Read again when no member could be read", async () => {
    live = [member(twoWinners(0)), member(twoWinners(1)), member(openSession(2))];
    failed = live.map((each) => each.sessionId);
    renderPopup(newClient());

    expect(await screen.findByText("Could not read what your trade wallet can redeem.")).toBeInTheDocument();

    failed = [];
    await userEvent.click(screen.getByRole("button", { name: "Read again" }));
    expect(await screen.findByRole("button", { name: /^Redeem \d/ })).toBeInTheDocument();
    expect(screen.queryByText("Could not read what your trade wallet can redeem.")).toBeNull();
  });

  it("names a partial read failure beside the Redeem for the members that were read", async () => {
    live = [member(twoWinners(0)), member(twoWinners(1)), member(openSession(2))];
    failed = [live[1]!.sessionId];
    renderPopup(newClient());

    expect(
      await screen.findByText("Could not read what your trade wallet can redeem in some questions."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Redeem \d/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Read again" })).toBeInTheDocument();
  });

  it("reads again and offers Redeem when another member resolves after the first was redeemed", async () => {
    live = [
      member({ ...twoWinners(0), parentBalances: [], childBalances: {} }),
      member(openSession(1)),
      member(openSession(2)),
    ];
    const client = newClient();
    const view = renderPopup(client);
    await waitFor(() => expect(readGroupTradeWalletRedeem).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("button", { name: /^Redeem/ })).toBeNull();

    live[1] = member(twoWinners(1));
    view.rerender(<GroupRedeemPopup members={popupMembers()} indexerBehind={false} />);

    expect(await screen.findByRole("button", { name: /^Redeem \d/ })).toBeInTheDocument();
    expect(readGroupTradeWalletRedeem).toHaveBeenCalledTimes(2);
  });

  it("keeps the shown plan while a newly resolved member is read", async () => {
    live = [member(twoWinners(0)), member(openSession(1)), member(openSession(2))];
    const view = renderPopup(newClient());
    await userEvent.click(await screen.findByRole("button", { name: /^Redeem \d/ }));
    const dialog = screen.getByRole("dialog");

    let answer: (read: GroupRedeemRead) => void = () => undefined;
    vi.mocked(readGroupTradeWalletRedeem).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    live[1] = member(twoWinners(1));
    view.rerender(<GroupRedeemPopup members={popupMembers()} indexerBehind={false} />);

    await waitFor(() => expect(readGroupTradeWalletRedeem).toHaveBeenCalledTimes(2));
    expect(within(dialog).getByRole("list", { name: "Main competition" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Redeem" })).toBeDisabled();

    answer(readOf());
    expect(await within(dialog).findByRole("list", { name: "Documentaries" })).toBeInTheDocument();
  });
});

describe("the group Redeem after an account switch", () => {
  it("shows no Redeem from the last account's plan while the new account's is read", async () => {
    live = [member(twoWinners(0)), member(openSession(1)), member(openSession(2))];
    const view = renderPopup(newClient());
    expect(await screen.findByRole("button", { name: /^Redeem \d/ })).toBeInTheDocument();

    vi.mocked(readGroupTradeWalletRedeem).mockImplementation(() => new Promise(() => undefined));
    mockAccount = { address: OTHER, chainId: 100 };
    view.rerender(<GroupRedeemPopup members={popupMembers()} indexerBehind={false} />);

    await waitFor(() => expect(readGroupTradeWalletRedeem).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("button", { name: /^Redeem/ })).toBeNull();
  });
});

describe("the group Redeem's indexer check", () => {
  it("says the check failed rather than that the market data is catching up", async () => {
    live = [member(twoWinners(0)), member(openSession(1)), member(openSession(2))];
    const client = newClient();
    await client.prefetchQuery({ queryKey: indexerBehindKey, queryFn: () => Promise.reject(new Error("down")) });
    renderPopup(client, true);
    await userEvent.click(await screen.findByRole("button", { name: /^Redeem \d/ }));
    const dialog = screen.getByRole("dialog");

    expect(within(dialog).getByRole("button", { name: "Redeem" })).toBeDisabled();
    expect(within(dialog).queryByText(/catch up with the chain/)).toBeNull();
    expect(within(dialog).getByText(/Could not check that the market data is current/)).toBeInTheDocument();
  });
});
