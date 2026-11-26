import fc from "fast-check";
import { describe, it } from "vitest";

import { groupClaimOf, retryAt, sameSeat } from "../../src/utils/sessionGroups";

const SEAT = { chainId: 100, factory: "0xfac", collateralToken: "0xc011" };

describe("sameSeat", () => {
  it("seats a member on the group's chain, factory and collateral, and refuses one that differs in any", (t) => {
    t.expect(sameSeat(SEAT, { ...SEAT })).toBe(true);
    t.expect(sameSeat(SEAT, { ...SEAT, chainId: 31337 }), "chain").toBe(false);
    t.expect(sameSeat(SEAT, { ...SEAT, factory: "0xfad" }), "factory").toBe(false);
    t.expect(sameSeat(SEAT, { ...SEAT, collateralToken: "0xc022" }), "collateral").toBe(false);
  });

  it("refuses a session of unknown collateral, also as a group's first member", (t) => {
    t.expect(sameSeat(SEAT, { ...SEAT, collateralToken: undefined })).toBe(false);
    t.expect(sameSeat(undefined, { ...SEAT, collateralToken: undefined })).toBe(false);
    t.expect(sameSeat(undefined, SEAT)).toBe(true);
  });

  it("seats exactly the sessions equal to the group in all three fields", () => {
    const seat = fc.record({
      chainId: fc.constantFrom(1, 100, 31337),
      factory: fc.constantFrom("0xa", "0xb"),
      collateralToken: fc.constantFrom("0xc", "0xd"),
    });
    fc.assert(
      fc.property(seat, seat, (group, session) => {
        const equal =
          group.chainId === session.chainId &&
          group.factory === session.factory &&
          group.collateralToken === session.collateralToken;

        return sameSeat(group, session) === equal;
      }),
    );
  });
});

describe("groupClaimOf", () => {
  const DEPLOYER = "0x0000000000000000000000000000000000000de9";
  const OTHER = "0x0000000000000000000000000000000000000001";
  const curatedParent = "0x6D7B44C1904F261538D8BF36E27909C2AB420B2C";
  const metadataGroup = { key: "own", title: "Own", index: 0, count: 1 };
  const document = { schemaVersion: 1 as const, session: {} as never, children: [], group: metadataGroup };
  const claim = (parentMarket: string, metadata: typeof document | null) =>
    groupClaimOf({ deployer: DEPLOYER, parentMarket }, metadata);

  it("finds a curated parent whatever its address case, ahead of the document's group", (t) => {
    t.expect(claim(curatedParent, document)).toEqual({
      id: `${DEPLOYER}-c-devcon-8`,
      ref: { key: "devcon-8", title: "Devcon 8 events", index: 0, count: 3 },
    });
    t.expect(claim("0x2156d7c5ff280c87f0c9690c0f20a9a8f984a9e9", null)?.ref.index).toBe(2);
  });

  it("falls back to the document's group, and to none", (t) => {
    t.expect(claim(OTHER, document)).toEqual({ id: `${DEPLOYER}-m-own`, ref: metadataGroup });
    t.expect(claim(OTHER, null)).toBeUndefined();
  });

  it("never gives a document's group the id of a curated group, whatever its key", () => {
    const curatedId = claim(curatedParent, null)!.id;
    fc.assert(
      fc.property(fc.string(), (key) => {
        const forged = { ...document, group: { ...metadataGroup, key } };

        return claim(OTHER, forged)!.id !== curatedId;
      }),
    );
    fc.assert(
      fc.property(fc.constantFrom("devcon-8", "c-devcon-8", "-c-devcon-8"), (key) => {
        return claim(OTHER, { ...document, group: { ...metadataGroup, key } })!.id !== curatedId;
      }),
    );
  });
});

describe("retryAt", () => {
  it("waits 600 blocks after the first fetch, and doubles the wait per attempt up to 4800", (t) => {
    t.expect(retryAt(1_000n, 0)).toBe(1_600n);
    t.expect(retryAt(1_000n, 1)).toBe(2_200n);
    t.expect(retryAt(1_000n, 3)).toBe(5_800n);
    t.expect(retryAt(1_000n, 4)).toBe(5_800n);
    t.expect(retryAt(1_000n, 60)).toBe(5_800n);
  });

  it("is always later than the attempt, never sooner for a later attempt, and at most 4800 blocks away", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: 2n ** 40n }), fc.integer({ min: 0, max: 60 }), (block, attempt) => {
        const next = retryAt(block, attempt);

        return next > block && next - block <= 4_800n && retryAt(block, attempt + 1) >= next;
      }),
    );
  });
});
