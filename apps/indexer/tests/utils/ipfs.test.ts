import { EXAMPLE_METADATA, EXAMPLE_METADATA_CID as CID } from "@foresight/session-metadata";
import type { EffectContext } from "envio";
import { afterEach, describe, it, vi } from "vitest";

import { ipfsPath } from "../../src/utils";
import { tryFetchIpfsFile } from "../../src/utils/ipfs";
import { GROUP_KEY_MAX_BYTES, parseSessionMetadata } from "../../src/utils/ipfs/fetchSessionMetadata";

const FIRST_CHILD = EXAMPLE_METADATA.children[0]!;

describe("ipfsPath", () => {
  it("strips every accepted prefix, and leaves a bare CID alone", (t) => {
    t.expect(ipfsPath(`ipfs://${CID}`)).toBe(CID);
    t.expect(ipfsPath(`ipfs:/${CID}`)).toBe(CID);
    t.expect(ipfsPath(`ipfs::/${CID}`)).toBe(CID);
    t.expect(ipfsPath(`/ipfs/${CID}`)).toBe(CID);
    t.expect(ipfsPath(`ipfs/${CID}`)).toBe(CID);
    t.expect(ipfsPath(`/${CID}`)).toBe(CID);
    t.expect(ipfsPath(CID)).toBe(CID);
  });

  it("keeps the path after the CID, since the document may not be at the root", (t) => {
    t.expect(ipfsPath(`ipfs://${CID}/session.json`)).toBe(`${CID}/session.json`);
  });

  it("extracts only - deciding what is safe to request is the fetcher's job", (t) => {
    t.expect(ipfsPath("ipfs://../../admin")).toBe("../../admin");
    t.expect(ipfsPath("https://example.com/metadata.json")).toBe("https://example.com/metadata.json");
  });
});

const silentContext = { log: { info: () => {}, warn: () => {}, error: () => {} } } as unknown as EffectContext;
const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

describe("tryFetchIpfsFile", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("refuses a path outright, before any request is made", async (t) => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);

    const refused: [string, RegExp][] = [
      ["../../admin/purge", /escapes the gateway root/],
      [`${CID}/../../admin`, /escapes the gateway root/],
      ["data:application/json,{}", /uri of its own/],
      ["file:///etc/passwd", /uri of its own/],
      ["javascript:alert(1)", /uri of its own/],
      ["https://evil/x", /uri of its own/],
    ];

    for (const [uri, message] of refused) {
      await t.expect(tryFetchIpfsFile(uri, silentContext), uri).rejects.toThrow(message);
    }
    t.expect(request).not.toHaveBeenCalled();
  });

  it("treats `..` inside a segment as an ordinary filename", async (t) => {
    const request = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal("fetch", request);

    await tryFetchIpfsFile(`${CID}/a..b.json`, silentContext);

    t.expect(request).toHaveBeenCalledTimes(1);
  });

  it("falls through to the next gateway, and gives up with null when none has it", async (t) => {
    const request = vi.fn().mockResolvedValue(new Response("nope", { status: 404 }));
    vi.stubGlobal("fetch", request);

    t.expect(await tryFetchIpfsFile(CID, silentContext)).toBeNull();
    // one attempt per configured gateway, none of them silently skipped
    t.expect(request.mock.calls.length).toBeGreaterThan(1);
  });
});

describe("parseSessionMetadata", () => {
  const valid = (overrides: Record<string, unknown> = {}) => ({ ...EXAMPLE_METADATA, ...overrides });

  it("reads a complete document, and drops the keys it does not know", (t) => {
    // doubles as the round-trip drift guard for the shared example: parses clean, nothing dropped
    t.expect(parseSessionMetadata({ ...EXAMPLE_METADATA, chainId: 100 })).toEqual(EXAMPLE_METADATA);
  });

  it("treats icon as the one optional display field, per its documented fallback", (t) => {
    const { icon, ...withoutIcon } = EXAMPLE_METADATA.session;

    t.expect(parseSessionMetadata(valid({ session: withoutIcon })).session.icon).toBeUndefined();
  });

  it("rejects a document missing any other display field, since the card cannot render it", (t) => {
    for (const field of ["title", "description", "heroImage", "itemName", "itemNamePlural", "blocks"]) {
      const { [field]: _dropped, ...session } = EXAMPLE_METADATA.session as Record<string, unknown>;

      t.expect(() => parseSessionMetadata(valid({ session })), `missing ${field}`).toThrow();
    }

    for (const field of ["displayName", "color", "blocks"]) {
      const { [field]: _dropped, ...child } = FIRST_CHILD as Record<string, unknown>;

      t.expect(() => parseSessionMetadata(valid({ children: [child] })), `missing child ${field}`).toThrow();
    }
  });

  it("rejects a schemaVersion this reader was not written for", (t) => {
    t.expect(() => parseSessionMetadata(valid({ schemaVersion: 2 }))).toThrow();
    t.expect(() => parseSessionMetadata({ session: EXAMPLE_METADATA.session, children: [] })).toThrow();
  });

  it("takes markdown and image blocks, and nothing else yet", (t) => {
    const withBlocks = (...blocks: unknown[]) => valid({ session: { ...EXAMPLE_METADATA.session, blocks } });

    t.expect(parseSessionMetadata(withBlocks({ type: "markdown", body: "ok" })).session.blocks).toHaveLength(1);
    t.expect(
      parseSessionMetadata(withBlocks({ type: "image", label: "The poster", url: "ipfs://QmPoster" })).session.blocks,
    ).toEqual([{ type: "image", label: "The poster", url: "ipfs://QmPoster" }]);
    t.expect(() => parseSessionMetadata(withBlocks({ type: "link", label: "a", url: "u" }))).toThrow();
    // blocks are validated through the array, not just counted
    t.expect(() => parseSessionMetadata(withBlocks({ type: "markdown", label: "no body" }))).toThrow();
  });

  it("rejects an image block missing its label or url, which markdown may omit but an image may not", (t) => {
    const withBlocks = (...blocks: unknown[]) => valid({ session: { ...EXAMPLE_METADATA.session, blocks } });

    t.expect(() => parseSessionMetadata(withBlocks({ type: "image", url: "ipfs://QmPoster" }))).toThrow();
    t.expect(() => parseSessionMetadata(withBlocks({ type: "image", label: "The poster" }))).toThrow();
  });

  it("rejects a group key over GROUP_KEY_MAX_BYTES of UTF-8, since the key is part of indexed ids", (t) => {
    const withKey = (key: string) => valid({ group: { key, title: "Bounded", index: 0, count: 1 } });

    t.expect(GROUP_KEY_MAX_BYTES, "the bound SessionGroupRef.key documents").toBe(64);
    t.expect(parseSessionMetadata(withKey("k".repeat(GROUP_KEY_MAX_BYTES))).group?.key).toHaveLength(
      GROUP_KEY_MAX_BYTES,
    );
    t.expect(() => parseSessionMetadata(withKey("k".repeat(GROUP_KEY_MAX_BYTES + 1)))).toThrow();
    // "€" is one code unit and three bytes, so this key is under the bound in length and over it in bytes
    t.expect(() => parseSessionMetadata(withKey("€".repeat(Math.ceil((GROUP_KEY_MAX_BYTES + 1) / 3))))).toThrow();
    t.expect(() => parseSessionMetadata(withKey("k".repeat(8_192)))).toThrow();
  });
});
