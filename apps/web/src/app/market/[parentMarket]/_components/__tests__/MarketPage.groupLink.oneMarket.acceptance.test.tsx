import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { draftAssessment } from "@/features/session-create/__tests__/support/drafts";
import { DeployStep } from "@/features/session-create/components/DeployStep";
import { CTX, freshWorld, groupParts, groupTab } from "@/features/session-create/deploy/__tests__/support/groupChain";
import type { SessionDeployDriver, SessionDeployProgress } from "@/features/session-create/deploy/types";
import { batchCount, deployMode } from "@/features/session-create/flow/params";
import { createFakeIndexer } from "@/features/sessions/api/__tests__/support/fakeIndexer";
import { baseTables, indexerAnswers } from "@/features/sessions/api/__tests__/support/tradeHistoryFixtures";
import { useGroupOf } from "@/features/sessions/api/getSessionGroup";

import { fetchGraphql } from "@/lib/graphql/batcher";

import { paths } from "@/config/paths";

import { addresses } from "@/testing/fixtures";

import { MarketPage } from "../MarketPage";

/** Acceptance A5 of issue 2026-11-29-foresight-session-groups-7-one-market. */

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/features/sessions/api/verifySession", () => ({
  verifySession: async (_client: unknown, _chain: number, row: unknown) => row,
}));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("@/config/ipfs", () => ({ IPFS_GATEWAY: "https://cdn.example.link/ipfs" }));
vi.mock("@/features/trade-executor/components/TradeWallet/TradeWallet", () => ({ TradeWallet: () => null }));
vi.mock("../useOptionPositions", () => ({ useOptionPositions: () => ({}) }));
vi.mock("@/components/wallet/EnsureChain", () => ({ default: ({ children }: { children: ReactNode }) => children }));
vi.mock("wagmi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("wagmi")>()),
  useAccount: () => ({ address: undefined }),
}));
vi.mock("@/features/sessions/api/getSessionGroup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/sessions/api/getSessionGroup")>()),
  useGroupOf: vi.fn(),
}));

const GROUP_ID = `${addresses.deployer.toLowerCase()}-harbour fest 2027`;
const GROUP_TITLE = "Harbour Film Festival 2027";
const SETTLE = { timeout: 10_000 };

const idle: SessionDeployProgress = {
  stage: "idle",
  mode: deployMode(2),
  batch: 1,
  batches: batchCount(2),
  parent: { state: "pending" },
  children: [],
  batchSteps: [],
};
const stubDriver = (): SessionDeployDriver => ({
  start: vi.fn(),
  recover: vi.fn(),
  continueRecovered: vi.fn(),
  retry: vi.fn(),
  reset: vi.fn(),
  dispose: vi.fn(),
  getProgress: () => idle,
  subscribe: () => () => {},
});

describe("a member session and its group (acceptance)", () => {
  it("A5 links each member session page to its group, and /create lands on the group page after a split deploy", async () => {
    vi.mocked(useGroupOf).mockImplementation(
      (parentMarket) =>
        ({
          data:
            parentMarket?.toLowerCase() === addresses.parentMarket.toLowerCase()
              ? { id: GROUP_ID, title: GROUP_TITLE }
              : null,
          isPending: false,
          isError: false,
        }) as never,
    );
    vi.mocked(fetchGraphql).mockImplementation(indexerAnswers(createFakeIndexer(baseTables())) as typeof fetchGraphql);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const page = render(
      <QueryClientProvider client={client}>
        <MarketPage parentMarket={addresses.parentMarket} />
      </QueryClientProvider>,
    );

    // the member session page names and links its group
    const link = await screen.findByRole("link", { name: GROUP_TITLE });
    expect(link).toHaveAttribute("href", paths.group.getHref(GROUP_ID));
    expect(vi.mocked(useGroupOf).mock.calls.some(([market]) => market?.toLowerCase() === addresses.parentMarket.toLowerCase())).toBe(true);
    page.unmount();

    // a split deploy that completes offers the group page as where to go next
    const world = freshWorld({ plan: () => "ok" });
    const group = groupTab({ ...world, ctx: () => CTX, parts: () => groupParts("key-a") });
    group.start();
    await vi.waitFor(() => expect(group.getProgress().stage).toBe("complete"), SETTLE);
    const create = render(
      <DeployStep
        assessment={draftAssessment()}
        active
        walletConnected
        walletSlot={null}
        signedIn
        signInSlot={null}
        progress={idle}
        driver={stubDriver()}
        gateway="https://gateway.test/ipfs"
        group={{ progress: group.getProgress(), driver: group }}
        onDeployGroup={vi.fn()}
      />,
    );
    const toGroup = within(create.container)
      .getAllByRole("link")
      .filter((each) => each.getAttribute("href") === paths.group.getHref(`${CTX.deployer.toLowerCase()}-key-a`));
    expect(toGroup.length).toBeGreaterThan(0);
  });
});
