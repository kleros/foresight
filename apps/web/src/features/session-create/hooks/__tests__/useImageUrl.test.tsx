import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setImageFile } from "../../stores/imageStore";
import { useImageUrl } from "../useImageUrl";

const created: string[] = [];
const revoked: string[] = [];

function Probe() {
  const url = useImageUrl("hero");
  return <div data-testid="url">{url ?? "none"}</div>;
}

/** A PNG signature and IHDR chunk: enough for the image check to read a 2x2 image. */
const PNG_HEAD = [
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0,
  0, 0, 0, 0, 0, 0,
];
const png = (name: string) => new File([new Uint8Array(PNG_HEAD)], name, { type: "image/png" });

beforeEach(() => {
  created.length = 0;
  revoked.length = 0;
  let n = 0;
  vi.stubGlobal("URL", {
    ...URL,
    createObjectURL: vi.fn(() => {
      const url = `blob:test/${++n}`;
      created.push(url);
      return url;
    }),
    revokeObjectURL: vi.fn((url: string) => void revoked.push(url)),
  });
  setImageFile("hero", null);
});

afterEach(() => {
  vi.unstubAllGlobals();
  setImageFile("hero", null);
});

describe("useImageUrl", () => {
  it("has nothing to show before a file is picked", () => {
    render(<Probe />);

    expect(screen.getByTestId("url")).toHaveTextContent("none");
  });

  it("produces a url once a file is picked, without a remount", async () => {
    render(<Probe />);

    act(() => setImageFile("hero", png("hero.png")));

    await waitFor(() => expect(screen.getByTestId("url")).toHaveTextContent("blob:test/1"));
  });

  it("revokes the old url when the file is replaced", async () => {
    render(<Probe />);

    act(() => setImageFile("hero", png("hero.png")));
    await waitFor(() => expect(created).toEqual(["blob:test/1"]));
    act(() => setImageFile("hero", png("hero.png"))); // same name, different File

    await waitFor(() => expect(screen.getByTestId("url")).toHaveTextContent("blob:test/2"));
    expect(created).toEqual(["blob:test/1", "blob:test/2"]);
    expect(revoked).toEqual(["blob:test/1"]);
  });

  it("revokes on unmount", async () => {
    const view = render(<Probe />);
    act(() => setImageFile("hero", png("hero.png")));
    await waitFor(() => expect(created).toEqual(["blob:test/1"]));

    view.unmount();

    expect(revoked).toEqual(["blob:test/1"]);
  });

  it.each([
    ["an SVG", new File(["<svg xmlns='http://www.w3.org/2000/svg'/>"], "icon.svg", { type: "image/svg+xml" })],
    ["bytes that are not an image", new File([new Uint8Array([1, 2, 3])], "fake.png", { type: "image/png" })],
  ])("shows nothing for %s", async (_what, file) => {
    render(<Probe />);

    act(() => setImageFile("hero", file));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(screen.getByTestId("url")).toHaveTextContent("none");
    expect(created).toEqual([]);
  });
});
