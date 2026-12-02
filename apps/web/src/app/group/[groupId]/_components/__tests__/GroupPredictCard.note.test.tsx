import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAddress, type Address } from "viem";
import { gnosis } from "viem/chains";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAccount } from "wagmi";

import { useEstimateStore } from "@/features/predict/stores/estimateStore";
import { useIndexerBehind } from "@/features/sessions/api/getIndexerLag";
import { indexerBehindKey } from "@/features/sessions/api/indexerLagQuery";
import type { SessionDetail } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import type { GroupPlaced } from "../groupPredict";
import { GroupPredictCard } from "../GroupPredictCard";
import type { MemberRead } from "../MemberEvents";

vi.mock("@/config/chains", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/chains")>()),
  DEFAULT_CHAIN: gnosis,
  DEFAULT_CHAIN_ID: 100,
}));
vi.mock("wagmi", () => ({ useAccount: vi.fn() }));
vi.mock("@kleros/kleros-app", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@kleros/kleros-app")>()),
  useAtlasProvider: () => ({ userExists: false, isVerified: false, isSigningIn: false, authoriseUser: vi.fn() }),
}));
vi.mock("@/features/sessions/api/getIndexerLag", () => ({ useIndexerBehind: vi.fn(() => false) }));
vi.mock("@/features/predict/run/ownership", () => ({
  tabOwnership: () => ({
    heldElsewhere: () => Promise.resolve(false),
    heldHere: () => false,
    claim: () => Promise.resolve(() => {}),
  }),
}));
vi.mock("@/components/wallet/EnsureChain", () => ({ default: ({ children }: { children: ReactNode }) => children }));
const landed = vi.hoisted(() => ({ placed: undefined as unknown }));
vi.mock("../GroupPredictRunner", () => ({
  GroupPredictRunner: ({ onPlaced }: { onPlaced: (placed: unknown) => void }) => (
    <button type="button" onClick={() => onPlaced(landed.placed)}>
      Land the group prediction
    </button>
  ),
}));

const OWNER = "0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1" as Address;
const SDAI = getAddress("0xaf204776c7245bf4147c2612bf6e5972ee483701");
const WAD = 10n ** 18n;

function detail(id: string): SessionDetail {
  const base = groupSession(id, 3);
  return {
    ...base,
    parentMarket: getAddress(`0x${id.padStart(40, "a")}`),
    deployer: OWNER,
    description: null,
    iconUri: null,
    heroUri: null,
    question: `Which events of ${id} rate highest?`,
    itemName: "event",
    itemNamePlural: "events",
    metadataResolved: true,
    deployedChildCount: 3,
    setupComplete: true,
    collateralToken: SDAI,
    collateralSymbol: "sDAI",
    collateralDecimals: 18,
    invalidToken: null,
    blocks: [],
  };
}

const read = (session: SessionDetail): MemberRead => ({
  detail: session,
  failed: false,
  status: "trading",
  chart: [],
  chartFailed: false,
  figures: undefined,
  marketEstimates: Object.fromEntries(session.options.map((option) => [option.market.toLowerCase(), 50])),
  marketUnknown: false,
  hasLiquidity: true,
  parentInvalid: false,
});

const [a, b] = [detail("6"), detail("7")];
const reads = [read(a), read(b)];
const estimate = (session: SessionDetail) => ({
  [session.parentMarket.toLowerCase()]: { [session.options[0]!.market.toLowerCase()]: 70 },
});

function mount(client?: QueryClient) {
  const card = <GroupPredictCard groupId="g" reads={reads} readsById={{ "6": reads[0], "7": reads[1] }} />;
  return render(client ? <QueryClientProvider client={client}>{card}</QueryClientProvider> : card);
}

async function land(placed: GroupPlaced) {
  landed.placed = placed;
  await userEvent.click(await screen.findByRole("button", { name: "Predict 2 estimates" }));
  await userEvent.click(await screen.findByRole("button", { name: "Land the group prediction" }));
}

const sdai = { symbol: "sDAI", decimals: 18 };

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(useAccount).mockImplementation(() => ({ address: OWNER, chainId: 100 }) as never);
  vi.mocked(useIndexerBehind).mockReturnValue(false);
  useEstimateStore.setState({ estimates: { ...estimate(a), ...estimate(b) } });
});

describe("the group card after a run", () => {
  it("says nothing was placed and why when every session idled, and not that a share is in the trade wallet (F27)", async () => {
    mount();
    await land({ sessions: 0, idle: 2, idleReason: "no-route", fundsLanded: false, estimates: 0, collateral: sdai });

    const note = await screen.findByRole("status");
    expect(note).toHaveTextContent("Nothing was placed. No trade found for these estimates. Try a larger amount.");
    expect(note).not.toHaveTextContent(/trade wallet/);
    await expect(screen.findByRole("dialog", { name: "Prediction successful" }, { timeout: 500 })).rejects.toThrow();
  });

  it("says a run placed only in part, with no success popup to count what it traded (F30)", async () => {
    mount();
    await land({ sessions: 1, partial: 1, idle: 0, estimates: 0, amount: 5n * WAD, collateral: sdai });

    expect(await screen.findByRole("status")).toHaveTextContent("Placed in 1 question, 1 of them in part.");
    await expect(screen.findByRole("dialog", { name: "Prediction successful" }, { timeout: 500 })).rejects.toThrow();
  });

  it("keeps the unplaced share's note beside a blocker, and names the left-out estimates in the success popup (F26)", async () => {
    mount();
    await land({
      sessions: 1,
      idle: 1,
      estimates: 1,
      leftOut: [b.options[0]!.name],
      amount: 5n * WAD,
      collateral: sdai,
    });

    const popup = await screen.findByRole("dialog", { name: "Prediction successful" });
    expect(within(popup).getByText(`Could not be traded: ${b.options[0]!.name}.`)).toBeInTheDocument();
    expect(within(popup).getByText(/1 of 2 estimates/)).toBeInTheDocument();

    await userEvent.click(within(popup).getByRole("button", { name: "Close" }));
    act(() => useEstimateStore.setState({ estimates: {} }));
    expect(screen.getByText("Set an estimate above or below the market to predict.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Placed in 1 question. Nothing to trade in 1; its share is in your trade wallet.",
    );
  });
});

describe("the group card while the indexer lag is unread (F14)", () => {
  it("says the check failed rather than that the data is catching up, and keeps Predict off", async () => {
    vi.mocked(useIndexerBehind).mockReturnValue(true);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await client.prefetchQuery({ queryKey: indexerBehindKey, queryFn: () => Promise.reject(new Error("503")) });
    mount(client);

    expect(
      await screen.findByText("Could not check that the market data is current. Trying again…"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Waiting for the market data to catch up with the chain.")).toBeNull();
    expect(screen.getByRole("button", { name: "Predict 2 estimates" })).toBeDisabled();
  });

  it("says the data is catching up when the lag was read", () => {
    vi.mocked(useIndexerBehind).mockReturnValue(true);
    mount(new QueryClient());

    expect(screen.getByText("Waiting for the market data to catch up with the chain.")).toBeInTheDocument();
  });
});
