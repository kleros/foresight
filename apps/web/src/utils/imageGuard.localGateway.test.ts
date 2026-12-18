// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadCheckedImage, toGatewayUrl } from "./imageGuard";

vi.mock("@/config/ipfs", () => ({ IPFS_GATEWAY: "http://127.0.0.1:4747/ipfs" }));

const LOCAL = "http://127.0.0.1:4747";
const CID = "QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o";

const png512 = () => {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, 512);
  new DataView(b.buffer).setUint32(20, 512);
  b.set([8, 2, 0, 0, 0], 24);
  return b;
};

afterEach(() => vi.unstubAllGlobals());

describe("an http gateway configured for local development", () => {
  it("keeps gateway URLs on that gateway", () => {
    expect(toGatewayUrl(`${LOCAL}/ipfs/${CID}/icon.png`)).toBe(`${LOCAL}/ipfs/${CID}/icon.png`);
    expect(toGatewayUrl(`ipfs://${CID}`)).toBe(`${LOCAL}/ipfs/${CID}`);
  });

  it("refuses a gateway URL with a username or password", () => {
    expect(toGatewayUrl(`http://user@127.0.0.1:4747/ipfs/${CID}/icon.png`)).toBeNull();
    expect(toGatewayUrl(`http://:secret@127.0.0.1:4747/ipfs/${CID}/icon.png`)).toBeNull();
  });

  it("loads a checked image from the gateway", async () => {
    vi.stubGlobal("fetch", async () => new Response(png512()));
    const url = `${LOCAL}/ipfs/${CID}/icon.png`;
    await expect(loadCheckedImage(url)).resolves.toBe(url);
  });

  it("still refuses http on any other host", async () => {
    const fetch = vi.fn(async () => new Response(png512()));
    vi.stubGlobal("fetch", fetch);
    await expect(loadCheckedImage(`http://127.0.0.1:9999/ipfs/${CID}/icon.png`)).resolves.toBeNull();
    await expect(loadCheckedImage("http://other.example/icon.png")).resolves.toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});
