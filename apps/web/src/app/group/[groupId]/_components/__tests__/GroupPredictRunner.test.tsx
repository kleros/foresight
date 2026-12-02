import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAddress, type Address } from "viem";
import { gnosis } from "viem/chains";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { useAccount } from "wagmi";

import type { GroupPredictDialogProps } from "@/features/predict/components/GroupPredictDialog";
import { option } from "@/features/predict/flow/__tests__/support/fakes";
import { groupRequest, members } from "@/features/predict/flow/__tests__/support/group";
import { GroupWalletError } from "@/features/predict/flow/group";
import type { GroupRequest } from "@/features/predict/flow/group";
import type { CreditsSwapPreview } from "@/features/predict/flow/types";
import type { GroupPredictRunInput } from "@/features/predict/hooks/useGroupPredictRun";
import type { GroupHeldTo, GroupPredictDriver, GroupPredictProgress } from "@/features/predict/run/groupDriver";
import { writeJournal } from "@/features/predict/run/groupJournal";
import { predictGroupFlowId, predictRunStore } from "@/features/predict/run/interrupted";
import type { SelectedEstimate } from "@/features/predict/types";
import type { Funding } from "@/features/predict/utils/funding";
import type { PreviewTrades } from "@/features/predict/utils/plan";
import { groupTradesKeyPrefix } from "@/features/sessions/api/getGroupTrades";
import { indexerBehindKey } from "@/features/sessions/api/indexerLagQuery";
import type { SessionDetail } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import { priceWadToEstimate } from "@/utils/optionPrice";

import { usePricePreview } from "@/app/market/[parentMarket]/_components/usePricePreview";

import type { GroupPick } from "../groupPredict";
import { GroupPredictRunner, type HeldRun } from "../GroupPredictRunner";
import type { MemberRead } from "../MemberEvents";

vi.mock("@/config/chains", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/chains")>()),
  DEFAULT_CHAIN: gnosis,
  DEFAULT_CHAIN_ID: 100,
}));
vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("@/lib/swap/lens", () => ({ createLensQuoter: () => ({}), createLensExactInputQuoter: () => ({}) }));
vi.mock("@/features/predict/run/reader", () => ({ createPredictReader: () => ({}) }));
vi.mock("wagmi", () => ({ useAccount: vi.fn() }));
vi.mock("@/config/contracts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/contracts")>()),
  gnosisRouterAddress: () => "0x0000000000000000000000000000000000000a11",
  tradeExecutorFactoryAddress: () => "0xfac7000000000000000000000000000000000002",
  creditsRoute: () => ({
    token: "0x0000000000000000000000000000000000000c01",
    manager: "0x0000000000000000000000000000000000000c02",
    wxdai: "0x0000000000000000000000000000000000000c03",
    swaprRouter: "0x0000000000000000000000000000000000000c04",
  }),
}));
vi.mock("@/features/trade-executor/api/getExecutor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/trade-executor/api/getExecutor")>()),
  useExecutor: () => ({ data: { predicted: "0x00000000000000000000000000000000000e0ec0", deployed: true } }),
}));
interface World {
  funding: Funding | null;
  input: GroupPredictRunInput | null;
  driver: FakeDriver | null;
  progress: GroupPredictProgress | null;
}
const world = vi.hoisted<World>(() => ({ funding: null, input: null, driver: null, progress: null }));
vi.mock("@/app/market/[parentMarket]/_components/usePredictFunding", () => ({
  usePredictFunding: () => ({ funding: world.funding, credits: { state: "none" } }),
}));
vi.mock("@/features/predict/hooks/useGroupPredictRun", () => ({
  useGroupPredictRun: (input: GroupPredictRunInput | null) => {
    if (input) world.input = input;
    return { driver: world.driver, progress: world.progress };
  },
}));
vi.mock("@/features/predict/flow/plan", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/predict/flow/plan")>()),
  previewCreditsSwap: vi.fn(),
}));
vi.mock("@/app/market/[parentMarket]/_components/usePricePreview", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/app/market/[parentMarket]/_components/usePricePreview")>()),
  usePricePreview: vi.fn(),
}));
vi.mock("@/features/sessions/api/getSessionStats", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/sessions/api/getSessionStats")>()),
  refreshSessionAfterTrade: vi.fn(() => Promise.resolve()),
}));
vi.mock("@/features/predict/components/GroupPredictDialog", () => ({
  GroupPredictDialog: (props: GroupPredictDialogProps) => {
    return (
      <div>
        {props.review?.splits?.map((split, index) => (
          <p key={index} data-testid="share-split">
            {String(split?.amount)}
          </p>
        ))}
        {props.details}
        <p data-testid="status">{props.status?.text}</p>
        <button type="button" disabled={props.action.isDisabled} onClick={props.action.onPress}>
          {props.action.text}
        </button>
        {props.secondary ? (
          <button type="button" disabled={props.secondary.isDisabled} onClick={props.secondary.onPress}>
            {props.secondary.text}
          </button>
        ) : null}
      </div>
    );
  },
}));

const { previewCreditsSwap } = await import("@/features/predict/flow/plan");

const WAD = 10n ** 18n;
const OWNER = "0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1" as Address;
const SDAI = getAddress("0xaf204776c7245bf4147c2612bf6e5972ee483701");

function detail(id: string): SessionDetail {
  const base = groupSession(id, 3);
  return {
    ...base,
    options: base.options.map((option) => ({ ...option, market: getAddress(option.market) })),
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

const pick = (session: SessionDetail): GroupPick => ({
  detail: session,
  status: "trading",
  selected: [{ scale: session.options[0]!, value: 70, marketEstimate: 50, direction: "higher" }],
});

const read = (session: SessionDetail, status: MemberRead["status"]): MemberRead => ({
  detail: session,
  failed: false,
  status,
  chart: [],
  chartFailed: false,
  figures: undefined,
  marketEstimates: {},
  marketUnknown: false,
  hasLiquidity: true,
  parentInvalid: false,
});

/** A plan that names the split it was priced at, so a test can tell which split priced it. */
const planAt = (split: bigint): PreviewTrades => ({
  split,
  sells: [],
  merge: 0n,
  buys: [],
  from: 0n,
  to: 0n,
  feeValue: 0n,
});

const quoteOf = (amount: bigint): CreditsSwapPreview => ({
  amount,
  creditsBps: 50,
  quoted: amount,
  vaultValue: amount,
  floor: amount,
  loss: 0n,
  minted: (amount * 4n) / 5n,
});

function funding(collateralIn: bigint, creditsIn: bigint): Funding {
  return {
    available: 100n * WAD,
    creditsAvailable: creditsIn,
    collateralIn,
    credits: creditsIn > 0n ? [{ kind: "foresight", fromTradeWallet: creditsIn, fromWallet: 0n }] : [],
    creditsIn,
    tradeWallet: collateralIn,
    fromTradeWallet: collateralIn - creditsIn,
    toAdd: 0n,
    deposit: 0n,
  };
}

type FakeDriver = GroupPredictDriver & { start: Mock<(held?: GroupHeldTo) => void> };

function fakeDriver(): FakeDriver {
  return {
    start: vi.fn<(held?: GroupHeldTo) => void>(),
    confirm: vi.fn(),
    recover: vi.fn(),
    resume: vi.fn(),
    retry: vi.fn(),
    reset: vi.fn(),
    dispose: vi.fn(),
    getProgress: () => world.progress ?? { stage: "idle", subRuns: [] },
    subscribe: () => () => {},
  } satisfies GroupPredictDriver;
}

const [a, b] = [detail("6"), detail("7")];
const picks = [pick(a), pick(b)];
const marketOf = (session: SessionDetail) => session.options[0]!.market.toLowerCase();

let client: QueryClient;
let heldRun: { current: HeldRun | undefined };
function mount(
  reads: Record<string, MemberRead | undefined> = { "6": read(a, "trading"), "7": read(b, "trading") },
  indexerBehind = false,
  shown: GroupPick[] = picks,
) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const onPlaced = vi.fn();
  const view = render(
    <GroupPredictRunner
      groupId="g"
      picks={shown}
      reads={reads}
      indexerBehind={indexerBehind}
      heldRun={heldRun}
      onClose={() => {}}
      onPlaced={onPlaced}
    />,
    { wrapper },
  );
  return { ...view, onPlaced };
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  heldRun = { current: undefined };
  world.driver = fakeDriver();
  world.progress = { stage: "idle", subRuns: [] } satisfies GroupPredictProgress;
  world.input = null;
  vi.mocked(useAccount).mockImplementation(() => ({ address: OWNER, chainId: 100 }) as never);
  vi.mocked(previewCreditsSwap).mockImplementation((_ctx, amount) => Promise.resolve(quoteOf(amount)));
  vi.mocked(usePricePreview).mockImplementation(({ session, collateralIn }) => ({
    moves: {},
    plans: collateralIn === undefined ? {} : { [marketOf(session)]: planAt(collateralIn) },
    held: {},
    ready: collateralIn !== undefined,
    failed: false,
    failedAgain: false,
    retrying: false,
    retry: () => {},
  }));
});
afterEach(() => {
  window.localStorage.clear();
});

const driver = () => world.driver!;
const pricedAt = (sessionId: string) =>
  vi
    .mocked(usePricePreview)
    .mock.calls.filter(([args]) => args.session.id === sessionId)
    .map(([args]) => args.collateralIn)
    .at(-1);
const shareSplits = () => screen.getAllByTestId("share-split").map((row) => row.textContent);
const mintRows = () => screen.getAllByTestId("trade-mint").map((row) => row.textContent);

describe("GroupPredictRunner's Predict", () => {
  it("holds each session's sub-run to the plans its Details showed (F16, F33)", async () => {
    world.funding = funding(10n * WAD, 0n);
    mount();

    await userEvent.click(screen.getByRole("button", { name: "Predict" }));

    expect(driver().start).toHaveBeenCalledTimes(1);
    expect(driver().start.mock.calls[0]![0]).toEqual({
      "6": { plans: { [marketOf(a)]: planAt(5n * WAD) } },
      "7": { plans: { [marketOf(b)]: planAt(5n * WAD) } },
    });
  });

  it("prices and holds each session at its own credits swap's mint, not at its share (F16, F17)", async () => {
    world.funding = funding(10n * WAD, 6n * WAD);
    mount();

    await waitFor(() => expect(pricedAt("7")).toBe(4n * WAD + (4n * WAD) / 5n));
    expect(pricedAt("6")).toBe(4n * WAD);
    expect(previewCreditsSwap).toHaveBeenCalledWith(expect.anything(), 5n * WAD, expect.any(Number), expect.anything());
    expect(previewCreditsSwap).toHaveBeenCalledWith(expect.anything(), WAD, expect.any(Number), expect.anything());
    const mints = screen.getAllByTestId("trade-mint").map((row) => row.textContent);
    expect(mints[0]).toMatch(/≈\s4\ssDAI/);
    expect(mints[1]).toMatch(/≈\s4\.8\ssDAI/);

    await userEvent.click(screen.getByRole("button", { name: "Predict" }));

    expect(driver().start.mock.calls[0]![0]).toEqual({
      "6": { plans: { [marketOf(a)]: planAt(4n * WAD) }, credits: quoteOf(5n * WAD) },
      "7": { plans: { [marketOf(b)]: planAt(4n * WAD + (4n * WAD) / 5n) }, credits: quoteOf(WAD) },
    });
  });

  it("quotes one swap for two sessions spending the same credits, and holds each to it", async () => {
    world.funding = funding(10n * WAD, 10n * WAD);
    mount();

    await waitFor(() => expect(pricedAt("7")).toBe(4n * WAD));
    expect(pricedAt("6")).toBe(4n * WAD);
    await userEvent.click(screen.getByRole("button", { name: "Predict" }));

    expect(driver().start.mock.calls[0]![0]).toEqual({
      "6": { plans: { [marketOf(a)]: planAt(4n * WAD) }, credits: quoteOf(5n * WAD) },
      "7": { plans: { [marketOf(b)]: planAt(4n * WAD) }, credits: quoteOf(5n * WAD) },
    });
  });

  it("says a credits swap with no quote stops Predict from spending credits", async () => {
    world.funding = funding(10n * WAD, 6n * WAD);
    vi.mocked(previewCreditsSwap).mockRejectedValue(new Error("no route"));
    mount();

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("Credits can't be spent now. Untick them"),
    );
  });

  it("says the indexer lag could not be read, rather than that it trails, while it keeps Predict off (F14)", async () => {
    world.funding = funding(10n * WAD, 0n);
    await client.prefetchQuery({ queryKey: indexerBehindKey, queryFn: () => Promise.reject(new Error("503")) });
    mount(undefined, true);

    expect(screen.getByTestId("status")).toHaveTextContent(
      "Could not check that the market data is current. Trying again…",
    );
    expect(screen.getByRole("button", { name: "Predict" })).toBeDisabled();
  });

  it("refuses a send once its own session stops trading, by session id (F7)", async () => {
    world.funding = funding(10n * WAD, 0n);
    mount({ "6": read(a, "trading"), "7": read(b, "closed") });
    const input = world.input!;

    await expect(input.maySend!("6")).resolves.toBe(true);
    await expect(input.maySend!("7")).resolves.toBe(false);
    await expect(input.maySend!("8")).resolves.toBe(false);
  });

  it("reads members as a wallet stop once the wallet disconnects (F13)", () => {
    world.funding = funding(10n * WAD, 0n);
    const view = mount();
    const input = world.input!;
    expect(input.members().map((member) => member.sessionId)).toEqual(["6", "7"]);

    vi.mocked(useAccount).mockImplementation(() => ({ address: undefined, chainId: undefined }) as never);
    view.rerender(
      <GroupPredictRunner
        groupId="g"
        picks={picks}
        reads={{}}
        indexerBehind={false}
        heldRun={heldRun}
        onClose={() => {}}
        onPlaced={() => {}}
      />,
    );

    expect(() => input.members()).toThrow(GroupWalletError);
  });
});

describe("GroupPredictRunner once a group run completes", () => {
  it("marks the group's trade history stale, again once each session's refresh window ends (F10)", async () => {
    world.funding = funding(10n * WAD, 0n);
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    const view = mount();
    const windows: (() => void)[] = [];
    const { refreshSessionAfterTrade } = await import("@/features/sessions/api/getSessionStats");
    vi.mocked(refreshSessionAfterTrade).mockImplementation(() => new Promise<void>((resolve) => windows.push(resolve)));
    const groupHistory = () =>
      invalidate.mock.calls.filter(([filters]) => filters?.queryKey?.[0] === groupTradesKeyPrefix[0]).length;

    world.progress = {
      stage: "complete",
      subRuns: [{ sessionId: "6", share: 5n * WAD, state: "settled", batches: 1, batchesDone: 1 }],
    } satisfies GroupPredictProgress;
    view.rerender(
      <GroupPredictRunner
        groupId="g"
        picks={picks}
        reads={{}}
        indexerBehind={false}
        heldRun={heldRun}
        onClose={() => {}}
        onPlaced={view.onPlaced}
      />,
    );

    await waitFor(() => expect(groupHistory()).toBe(1));
    expect(windows).toHaveLength(2);
    await act(async () => windows[0]!());
    expect(groupHistory()).toBe(1);
    await act(async () => windows[1]!());
    await waitFor(() => expect(groupHistory()).toBe(2));
    invalidate.mockRestore();
  });
});

/** The stored record a recovered run reads, its members named by the test's sessions. */
function storeRun(request: GroupRequest) {
  const [first, second] = members([1, 1]);
  writeJournal(predictRunStore(), predictGroupFlowId("g", OWNER), {
    request,
    members: [
      { ...first!, sessionId: "6" },
      { ...second!, sessionId: "7" },
    ],
    entries: { "6": { state: "pending" }, "7": { state: "pending" } },
  });
}

const sub = (sessionId: string, state: "pending" | "settled" | "halted" | "moved") => ({
  sessionId,
  share: 5n * WAD,
  state,
  batches: 1,
  batchesDone: state === "settled" ? 1 : 0,
});

const creditsFunding = (collateralIn: bigint, creditsToSpend: bigint) => ({
  deposit: collateralIn - creditsToSpend,
  depositNative: false,
  collateralIn: collateralIn - creditsToSpend,
  collateralBefore: 0n,
  creditsFromEoa: 0n,
  creditsToSpend,
});

describe("GroupPredictRunner's resume and retry", () => {
  it("resumes a run reopened on the same page held to what its Details showed", async () => {
    world.funding = funding(10n * WAD, 0n);
    const first = mount();
    await userEvent.click(screen.getByRole("button", { name: "Predict" }));
    const held = driver().start.mock.calls[0]![0];
    const request = world.input!.request();
    first.unmount();

    storeRun(request);
    world.driver = fakeDriver();
    world.progress = { stage: "review", subRuns: [sub("6", "settled"), sub("7", "pending")], recovered: request };
    mount();
    await userEvent.click(screen.getByRole("button", { name: "Resume" }));

    expect(driver().resume).toHaveBeenCalledWith(held);
  });

  it("retries a stop held to what its Details showed", async () => {
    world.funding = funding(10n * WAD, 0n);
    const view = mount();
    await userEvent.click(screen.getByRole("button", { name: "Predict" }));
    const held = driver().start.mock.calls[0]![0];
    storeRun(world.input!.request());

    world.progress = {
      stage: "halted",
      subRuns: [sub("6", "settled"), sub("7", "halted")],
      failure: { reason: "rejected", retryable: true },
      mayRetry: true,
    };
    view.rerender(
      <GroupPredictRunner
        groupId="g"
        picks={picks}
        reads={{ "6": read(a, "trading"), "7": read(b, "trading") }}
        indexerBehind={false}
        heldRun={heldRun}
        onClose={() => {}}
        onPlaced={view.onPlaced}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(driver().retry).toHaveBeenCalledWith(held);
  });

  it("shows a stored run's credits swaps as quoted now, keeps Resume off until they are, and holds the run to them", async () => {
    const request = groupRequest(creditsFunding(10n * WAD, 6n * WAD), [5n * WAD, 5n * WAD]);
    storeRun(request);
    world.progress = { stage: "review", subRuns: [sub("6", "pending"), sub("7", "pending")], recovered: request };
    const quotes: (() => void)[] = [];
    vi.mocked(previewCreditsSwap).mockImplementation(
      (_ctx, amount) => new Promise((resolve) => quotes.push(() => resolve(quoteOf(amount)))),
    );
    mount();

    expect(screen.getByRole("button", { name: "Resume" })).toBeDisabled();
    await waitFor(() => expect(quotes).toHaveLength(2));
    await act(async () => quotes.forEach((quote) => quote()));
    await waitFor(() => expect(screen.getByRole("button", { name: "Resume" })).toBeEnabled());
    expect(screen.getAllByTestId("credits-swap").map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^Credits swap5\scredits/),
      expect.stringMatching(/^Credits swap1\scredit/),
    ]);
    await userEvent.click(screen.getByRole("button", { name: "Resume" }));

    expect(driver().resume).toHaveBeenCalledWith({
      "6": { credits: quoteOf(5n * WAD) },
      "7": { credits: quoteOf(WAD) },
    });
  });

  it("says a stored run's credits have no price, and keeps Resume off", async () => {
    const request = groupRequest(creditsFunding(10n * WAD, 6n * WAD), [5n * WAD, 5n * WAD]);
    storeRun(request);
    world.progress = { stage: "review", subRuns: [sub("6", "pending"), sub("7", "pending")], recovered: request };
    vi.mocked(previewCreditsSwap).mockRejectedValue(new Error("no route"));
    mount();

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("Could not get a price for your credits."),
    );
    expect(screen.getByRole("button", { name: "Resume" })).toBeDisabled();
  });

  it("lets Resume read a stored send whose outcome is unread, though the credits have no price", async () => {
    const request = groupRequest(creditsFunding(10n * WAD, 6n * WAD), [5n * WAD, 5n * WAD]);
    storeRun(request);
    world.progress = {
      stage: "review",
      subRuns: [{ ...sub("6", "pending"), state: "running" }, sub("7", "pending")],
      recovered: request,
      checksSend: true,
    };
    vi.mocked(previewCreditsSwap).mockRejectedValue(new Error("no route"));
    mount();

    await waitFor(() =>
      expect(
        client
          .getQueryCache()
          .findAll({ queryKey: ["credits-swap-preview"] })
          .map((query) => query.state.status),
      ).toEqual(["error", "error"]),
    );
    expect(screen.getByTestId("status")).not.toHaveTextContent("Could not get a price for your credits.");
    await userEvent.click(screen.getByRole("button", { name: "Resume" }));

    expect(driver().resume).toHaveBeenCalledTimes(1);
  });

  it("does not hold a stored run to an earlier run's hold on the same page", async () => {
    const request = groupRequest(creditsFunding(10n * WAD, 6n * WAD), [5n * WAD, 5n * WAD]);
    heldRun.current = {
      flowId: predictGroupFlowId("g", OWNER),
      startedAt: request.startedAt - 3600,
      held: { "6": { credits: quoteOf(9n * WAD) }, "7": { credits: quoteOf(9n * WAD) } },
    };
    storeRun(request);
    world.progress = { stage: "review", subRuns: [sub("6", "pending"), sub("7", "pending")], recovered: request };
    mount();
    await waitFor(() => expect(screen.getByRole("button", { name: "Resume" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "Resume" }));

    expect(driver().resume).toHaveBeenCalledWith({
      "6": { credits: quoteOf(5n * WAD) },
      "7": { credits: quoteOf(WAD) },
    });
  });
});

describe("GroupPredictRunner at a moved stop", () => {
  const movedQuote: CreditsSwapPreview = { ...quoteOf(WAD), quoted: WAD / 2n, floor: WAD / 2n, minted: WAD / 4n };

  async function stopAtMoved({
    movedCredits = true,
    shown = picks,
    batchesDone = 0,
    batches = batchesDone + 1,
    unsettled,
  }: {
    movedCredits?: boolean;
    shown?: GroupPick[];
    batchesDone?: number;
    batches?: number;
    unsettled?: string[];
  } = {}) {
    world.funding = funding(10n * WAD, 6n * WAD);
    const view = mount(undefined, false, shown);
    await waitFor(() => expect(pricedAt("7")).toBe(4n * WAD + (4n * WAD) / 5n));
    await userEvent.click(screen.getByRole("button", { name: "Predict" }));
    const held = driver().start.mock.calls[0]![0]!;
    world.progress = {
      stage: "moved",
      subRuns: [
        sub("6", "settled"),
        {
          ...sub("7", "moved"),
          batches,
          batchesDone,
          ...(unsettled ? { unsettled } : {}),
          moved: {
            markets: [b.options[0]!.market],
            plans: { [marketOf(b)]: planAt(3n * WAD) },
            ...(movedCredits ? { credits: movedQuote } : {}),
          },
          held: held["7"]!,
        },
      ],
    };
    const again = (progress: GroupPredictProgress) => {
      world.progress = progress;
      view.rerender(
        <GroupPredictRunner
          groupId="g"
          picks={shown}
          reads={{ "6": read(a, "trading"), "7": read(b, "trading") }}
          indexerBehind={false}
          heldRun={heldRun}
          onClose={() => {}}
          onPlaced={view.onPlaced}
        />,
      );
    };
    again(world.progress);
    return { view, again };
  }

  it("shows the moved session's moved plans and credits swap, which Confirm signs, against what it showed", async () => {
    await stopAtMoved();

    const mints = screen.getAllByTestId("trade-mint").map((row) => row.textContent);
    expect(mints[1]).toMatch(/≈\s4\.25\ssDAI/);
    expect(screen.getByTestId("credits-was")).toHaveTextContent(/Before: ≈\s1\sxDAI/);
    expect(screen.getAllByTestId("credits-swap")[1]).toHaveTextContent(/≈\s0\.5\sxDAI/);
    expect(screen.getByTestId("market-was")).toBeInTheDocument();
    expect(screen.getAllByRole("list", { name: /^Trades for/, hidden: true }).at(-1)).toHaveTextContent(
      /Split3\stokens/,
    );
  });

  it("opens the moved question's Details and scrolls to its first changed figure", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const changed = "[data-testid=market-was], [data-testid=credits-was]";
    const expanded = () =>
      screen
        .getAllByTestId("predict-summary")
        .map((each) => each.querySelector("button")!.getAttribute("aria-expanded"));
    const { again } = await stopAtMoved();
    const stop = world.progress!;

    expect(expanded()).toEqual(["false", "true"]);
    await waitFor(() => expect(scroll.mock.contexts[0]).toBe(document.querySelector(changed)));

    again({ stage: "signing", subRuns: [sub("6", "settled"), { ...sub("7", "pending"), state: "running" }] });
    scroll.mockClear();
    again(stop);

    expect(expanded()).toEqual(["false", "true"]);
    expect(screen.getByTestId("credits-was").closest("[aria-hidden]")).toBeNull();
    expect(screen.getByTestId("market-was").closest("[aria-hidden]")).toBeNull();
    await waitFor(() => expect(scroll.mock.contexts[0]).toBe(document.querySelector(changed)));
  });

  it("prices the moved session's share at the credits swap the driver quoted at the stop", async () => {
    await stopAtMoved();

    expect(screen.getAllByTestId("share-split").map((row) => row.textContent)).toEqual([
      String(4n * WAD),
      String(4n * WAD + WAD / 4n),
    ]);
  });

  it("prices a stop where only the pools moved at the credits swap the run was held to", async () => {
    await stopAtMoved({ movedCredits: false });

    expect(screen.getAllByTestId("share-split").map((row) => row.textContent)).toEqual([
      String(4n * WAD),
      String(4n * WAD + (4n * WAD) / 5n),
    ]);
    expect(screen.getAllByTestId("trade-mint")[1]).toHaveTextContent(/≈\s4\.8\ssDAI/);
    expect(screen.queryByTestId("credits-was")).toBeNull();
  });

  it("keeps every row and Details at the slices shown at Predict after the funds are read again", async () => {
    const { again } = await stopAtMoved();
    const before = { splits: shareSplits(), mints: mintRows() };

    world.funding = funding(10n * WAD, WAD);
    again(world.progress!);
    await act(async () => {});

    expect({ splits: shareSplits(), mints: mintRows() }).toEqual(before);
  });

  it("shows only what Confirm trades at a moved stop after earlier batches of that session settled", async () => {
    const twoOptions: GroupPick = {
      ...pick(b),
      selected: [...pick(b).selected, { scale: b.options[1]!, value: 60, marketEstimate: 50, direction: "higher" }],
    };
    await stopAtMoved({ shown: [pick(a), twoOptions], batchesDone: 1 });

    const moved = screen.getAllByTestId("predict-summary")[1]!;
    expect(within(moved).getAllByTestId("market-move")).toHaveLength(1);
    expect(within(moved).getByRole("list", { name: "Markets", hidden: true })).toHaveTextContent(b.options[0]!.name);
    expect(within(moved).queryByTestId("trade-mint")).toBeNull();
    expect(within(moved).queryByTestId("credits-swap")).toBeNull();
    expect(screen.getAllByTestId("trade-mint")).toHaveLength(1);
  });

  it("also shows the batches Confirm sends after a middle batch's moved stop", async () => {
    const threeOptions: GroupPick = {
      ...pick(b),
      selected: [
        ...pick(b).selected,
        { scale: b.options[1]!, value: 60, marketEstimate: 50, direction: "higher" },
        { scale: b.options[2]!, value: 40, marketEstimate: 50, direction: "lower" },
      ],
    };
    await stopAtMoved({
      shown: [pick(a), threeOptions],
      batchesDone: 1,
      batches: 3,
      unsettled: [b.options[0]!.market.toLowerCase(), b.options[1]!.market.toLowerCase()],
    });

    const moved = within(screen.getAllByTestId("predict-summary")[1]!);
    const markets = moved.getByRole("list", { name: "Markets", hidden: true });
    expect(markets).toHaveTextContent(b.options[0]!.name);
    expect(markets).toHaveTextContent(b.options[1]!.name);
    expect(markets).not.toHaveTextContent(b.options[2]!.name);
    expect(moved.queryByTestId("trade-mint")).toBeNull();
    expect(moved.queryByTestId("credits-swap")).toBeNull();
  });

  it("keeps the changed figures it scrolls to clear of the popup's 40px bottom fade", async () => {
    await stopAtMoved();

    expect(screen.getByTestId("credits-was")).toHaveClass("scroll-mb-10");
    expect(screen.getByTestId("market-was")).toHaveClass("scroll-mb-10");
  });

  it("says what the confirmed split placed once the run completes", async () => {
    const { view, again } = await stopAtMoved();
    await userEvent.click(screen.getByRole("button", { name: "Confirm new prices" }));
    expect(driver().confirm).toHaveBeenCalledTimes(1);

    again({ stage: "complete", subRuns: [sub("6", "settled"), sub("7", "settled")] });

    await waitFor(() => expect(view.onPlaced).toHaveBeenCalled());
    expect(view.onPlaced.mock.calls[0]![0].amount).toBe(4n * WAD + 4n * WAD + WAD / 4n);
  });
});

describe("GroupPredictRunner at a recovered run's moved stop", () => {
  it("shows the moved credits swap against the one Resume held it to", () => {
    const request = groupRequest(creditsFunding(10n * WAD, 6n * WAD), [5n * WAD, 5n * WAD]);
    storeRun(request);
    const movedQuote: CreditsSwapPreview = { ...quoteOf(WAD), quoted: WAD / 2n, floor: WAD / 2n, minted: WAD / 4n };
    world.progress = {
      stage: "moved",
      recovered: request,
      subRuns: [
        sub("6", "settled"),
        {
          ...sub("7", "moved"),
          moved: { markets: [], plans: {}, credits: movedQuote },
          held: { credits: quoteOf(WAD) },
        },
      ],
    };
    mount();

    expect(screen.getAllByTestId("trade-mint").map((row) => row.textContent)).toEqual([
      expect.stringMatching(/≈\s4\.25\ssDAI/),
    ]);
    expect(screen.getByTestId("credits-was")).toHaveTextContent(/Before: ≈\s1\sxDAI/);
  });

  it.each<[string, SelectedEstimate[]]>([
    ["changed", [{ scale: b.options[0]!, value: 20, marketEstimate: 50, direction: "lower" }]],
    ["cleared", []],
  ])("prices the stored run's estimates, not the page's %s ones", (_, selected) => {
    const request = groupRequest(creditsFunding(10n * WAD, 6n * WAD), [5n * WAD, 5n * WAD]);
    const [first, second] = members([1, 1]);
    const storedTarget = (WAD * 7n) / 10n;
    writeJournal(predictRunStore(), predictGroupFlowId("g", OWNER), {
      request,
      members: [
        { ...first!, sessionId: "6" },
        {
          ...second!,
          sessionId: "7",
          options: [{ ...option(31), childMarket: b.options[0]!.market, targetPriceWad: storedTarget }],
        },
      ],
      entries: { "6": { state: "pending" }, "7": { state: "pending" } },
    });
    vi.mocked(usePricePreview).mockImplementation(({ selected: priced, collateralIn }) => ({
      moves: Object.fromEntries(
        priced.map((each) => [
          each.scale.market.toLowerCase(),
          { from: 50, to: each.value, plan: { ...planAt(collateralIn ?? 0n), held: 0n } },
        ]),
      ),
      plans: {},
      held: {},
      ready: true,
      failed: false,
      failedAgain: false,
      retrying: false,
      retry: () => {},
    }));
    const movedQuote: CreditsSwapPreview = { ...quoteOf(WAD), quoted: WAD / 2n, floor: WAD / 2n, minted: WAD / 4n };
    world.progress = {
      stage: "moved",
      recovered: request,
      subRuns: [
        sub("6", "settled"),
        {
          ...sub("7", "moved"),
          moved: { markets: [], plans: {}, credits: movedQuote },
          held: { credits: quoteOf(WAD) },
        },
      ],
    };
    render(
      <QueryClientProvider client={client}>
        <GroupPredictRunner
          groupId="g"
          picks={[pick(a), { ...pick(b), selected }]}
          reads={{ "6": read(a, "trading"), "7": read(b, "trading") }}
          indexerBehind={false}
          heldRun={heldRun}
          onClose={() => {}}
          onPlaced={() => {}}
        />
      </QueryClientProvider>,
    );

    const priced = vi
      .mocked(usePricePreview)
      .mock.calls.filter(([args]) => args.session.id === "7")
      .at(-1)![0].selected;
    expect(priced.map((each) => each.scale.market)).toEqual([b.options[0]!.market]);
    expect(priced[0]!.value).toBeCloseTo(priceWadToEstimate(storedTarget, b.options[0]!));
    expect(screen.getAllByTestId("market-move")).toHaveLength(1);
  });
});

describe("GroupPredictRunner's retry after a confirm", () => {
  it("holds the stopped session to the hold its sub-run has now, not the one first shown", async () => {
    world.funding = funding(10n * WAD, 0n);
    const view = mount();
    await userEvent.click(screen.getByRole("button", { name: "Predict" }));
    const held = driver().start.mock.calls[0]![0]!;
    storeRun(world.input!.request());
    const confirmed = { plans: { [marketOf(b)]: planAt(3n * WAD) } };

    world.progress = {
      stage: "halted",
      subRuns: [sub("6", "settled"), { ...sub("7", "halted"), held: confirmed }],
      failure: { reason: "rejected", retryable: true },
      mayRetry: true,
    };
    view.rerender(
      <GroupPredictRunner
        groupId="g"
        picks={picks}
        reads={{ "6": read(a, "trading"), "7": read(b, "trading") }}
        indexerBehind={false}
        heldRun={heldRun}
        onClose={() => {}}
        onPlaced={view.onPlaced}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(driver().retry).toHaveBeenCalledWith({ "6": held["6"], "7": confirmed });
  });
});

describe("GroupPredictRunner at a halted stop", () => {
  it("keeps every row and Details at the slices shown at Predict after the funds are read again", async () => {
    world.funding = funding(10n * WAD, 6n * WAD);
    const view = mount();
    await waitFor(() => expect(pricedAt("7")).toBe(4n * WAD + (4n * WAD) / 5n));
    await waitFor(() => expect(mintRows()).toHaveLength(2));
    await userEvent.click(screen.getByRole("button", { name: "Predict" }));
    storeRun(world.input!.request());
    const before = { splits: shareSplits(), mints: mintRows() };
    const again = () =>
      view.rerender(
        <GroupPredictRunner
          groupId="g"
          picks={picks}
          reads={{ "6": read(a, "trading"), "7": read(b, "trading") }}
          indexerBehind={false}
          heldRun={heldRun}
          onClose={() => {}}
          onPlaced={view.onPlaced}
        />,
      );

    world.progress = {
      stage: "halted",
      subRuns: [sub("6", "settled"), sub("7", "halted")],
      failure: { reason: "rejected", retryable: true },
      mayRetry: true,
    };
    again();
    world.funding = funding(10n * WAD, WAD);
    again();
    await act(async () => {});

    expect({ splits: shareSplits(), mints: mintRows() }).toEqual(before);
  });
});

describe("GroupPredictRunner's retry after a stored halt", () => {
  it("keeps every row at the slices shown at Predict while the retry signs and confirms", async () => {
    world.funding = funding(10n * WAD, 6n * WAD);
    const view = mount();
    await waitFor(() => expect(pricedAt("7")).toBe(4n * WAD + (4n * WAD) / 5n));
    await userEvent.click(screen.getByRole("button", { name: "Predict" }));
    storeRun(world.input!.request());
    const before = shareSplits();
    const again = (progress: GroupPredictProgress) => {
      world.progress = progress;
      view.rerender(
        <GroupPredictRunner
          groupId="g"
          picks={picks}
          reads={{ "6": read(a, "trading"), "7": read(b, "trading") }}
          indexerBehind={false}
          heldRun={heldRun}
          onClose={() => {}}
          onPlaced={view.onPlaced}
        />,
      );
    };
    const running = (stage: "signing" | "confirming") => ({
      stage,
      subRuns: [sub("6", "settled"), { ...sub("7", "pending"), state: "running" as const }],
    });

    again({
      stage: "halted",
      subRuns: [sub("6", "settled"), sub("7", "halted")],
      failure: { reason: "rejected", retryable: true },
      mayRetry: true,
    });
    world.funding = funding(10n * WAD, WAD);
    again(world.progress!);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    again(running("signing"));
    await act(async () => {});
    const signing = shareSplits();
    again(running("confirming"));
    await act(async () => {});

    expect({ signing, confirming: shareSplits() }).toEqual({ signing: before, confirming: before });
  });
});

describe("GroupPredictRunner after a halt with no stored record", () => {
  it("prices and holds a new Predict at the amount entered since", async () => {
    world.funding = funding(10n * WAD, 0n);
    const view = mount();
    await waitFor(() => expect(pricedAt("7")).toBe(5n * WAD));
    await userEvent.click(screen.getByRole("button", { name: "Predict" }));
    const again = () =>
      view.rerender(
        <GroupPredictRunner
          groupId="g"
          picks={picks}
          reads={{ "6": read(a, "trading"), "7": read(b, "trading") }}
          indexerBehind={false}
          heldRun={heldRun}
          onClose={() => {}}
          onPlaced={view.onPlaced}
        />,
      );

    world.progress = {
      stage: "halted",
      subRuns: [sub("6", "pending"), sub("7", "pending")],
      failure: { reason: "rejected", retryable: true },
    };
    again();
    world.funding = funding(8n * WAD, 0n);
    again();
    await waitFor(() => expect(pricedAt("7")).toBe(4n * WAD));
    await userEvent.click(screen.getByRole("button", { name: "Predict" }));
    again();

    expect(shareSplits()).toEqual([String(4n * WAD), String(4n * WAD)]);
    expect(driver().start.mock.calls[1]![0]!["7"]!.plans).toEqual({ [marketOf(b)]: planAt(4n * WAD) });
  });
});

describe("GroupPredictRunner's price read", () => {
  it("says a question's pools could not be read", async () => {
    world.funding = funding(10n * WAD, 0n);
    vi.mocked(usePricePreview).mockImplementation(() => ({
      moves: {},
      plans: {},
      held: {},
      ready: false,
      failed: true,
      failedAgain: false,
      retrying: false,
      retry: () => {},
    }));
    mount();

    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("Prices could not be read."));
  });
});
