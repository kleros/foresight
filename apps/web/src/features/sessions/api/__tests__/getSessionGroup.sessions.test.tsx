import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchGraphql } from "@/lib/graphql/batcher";

import { useSessionGroup } from "../getSessionGroup";

vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));

const groupId = "deployer-devcon-8";
const members = [
  {
    id: "13",
    parentMarket: `0x${"13".padStart(40, "0")}`,
    title: "First session",
    marketName: "First",
    outcomeCount: "27",
  },
  {
    id: "14",
    parentMarket: `0x${"14".padStart(40, "0")}`,
    title: "",
    marketName: "Second session",
    outcomeCount: "24",
  },
  {
    id: "15",
    parentMarket: `0x${"15".padStart(40, "0")}`,
    title: "Third session",
    marketName: "Third",
    outcomeCount: "24",
  },
];

function readGroup(id = groupId) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useSessionGroup(id), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

beforeEach(() => vi.mocked(fetchGraphql).mockReset());

describe("the indexed sessions of a group", () => {
  it("maps every indexed member in order, retaining its own identity and event count", async () => {
    vi.mocked(fetchGraphql).mockResolvedValue({
      SessionGroup: [{ id: groupId, title: "Devcon 8", sessions: members }],
    });
    const { result } = readGroup();

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({
      id: groupId,
      title: "Devcon 8",
      members: [
        { sessionId: "13", parentMarket: members[0]!.parentMarket, name: "First session", outcomeCount: 27 },
        { sessionId: "14", parentMarket: members[1]!.parentMarket, name: "Second session", outcomeCount: 24 },
        { sessionId: "15", parentMarket: members[2]!.parentMarket, name: "Third session", outcomeCount: 24 },
      ],
    });
    expect(fetchGraphql).toHaveBeenCalledWith(expect.anything(), { groupId });
  });

  it("distinguishes a missing group from a failed group read", async () => {
    vi.mocked(fetchGraphql).mockResolvedValueOnce({ SessionGroup: [] });
    const missing = readGroup();
    await waitFor(() => expect(missing.result.current.isSuccess).toBe(true));
    expect(missing.result.current.data).toBeNull();
    missing.unmount();

    vi.mocked(fetchGraphql).mockRejectedValueOnce(new Error("Indexer unavailable"));
    const failed = readGroup();
    await waitFor(() => expect(failed.result.current.isError).toBe(true));
    expect(failed.result.current.data).toBeUndefined();
  });
});
