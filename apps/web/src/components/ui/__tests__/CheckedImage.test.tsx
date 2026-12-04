import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CheckedImage } from "../CheckedImage";

const loadCheckedImage = vi.hoisted(() => vi.fn<(url: string | null) => Promise<string | null>>());
vi.mock("@/utils/imageGuard", () => ({ loadCheckedImage }));

afterEach(() => {
  vi.unstubAllGlobals();
  loadCheckedImage.mockReset();
});

describe("CheckedImage", () => {
  it("starts the check only once its placeholder is near the screen", async () => {
    let notify: (entries: Partial<IntersectionObserverEntry>[]) => void = () => {};
    const observe = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      vi.fn(function (this: unknown, callback: typeof notify) {
        notify = callback;
        return { observe, disconnect: vi.fn() };
      }),
    );
    loadCheckedImage.mockResolvedValue("https://cdn.example.link/ipfs/QmIcon");

    render(<CheckedImage uri="https://cdn.example.link/ipfs/QmIcon" alt="icon" />);
    expect(observe).toHaveBeenCalled();
    expect(loadCheckedImage).not.toHaveBeenCalled();

    act(() => notify([{ isIntersecting: true }]));
    await waitFor(() =>
      expect(screen.getByRole("img", { name: "icon" })).toHaveAttribute("src", "https://cdn.example.link/ipfs/QmIcon"),
    );
  });

  it("shows the fallback when the check refuses the image", async () => {
    loadCheckedImage.mockResolvedValue(null);

    render(<CheckedImage uri="https://other.example/x.png" alt="icon" fallback={<span>no icon</span>} />);

    expect(await screen.findByText("no icon")).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("shows the fallback when the checked image fails to decode", async () => {
    loadCheckedImage.mockResolvedValue("blob:checked");

    render(<CheckedImage uri="https://other.example/x.png" alt="icon" fallback={<span>no icon</span>} />);
    fireEvent.error(await screen.findByRole("img", { name: "icon" }));

    expect(screen.getByText("no icon")).toBeInTheDocument();
  });

  it("shows a bundled asset as is, without a check", () => {
    render(<CheckedImage uri="/legacy/movie-icon.png" alt="icon" />);

    expect(screen.getByRole("img", { name: "icon" })).toHaveAttribute("src", "/legacy/movie-icon.png");
    expect(loadCheckedImage).not.toHaveBeenCalled();
  });

  it.each(["//evil.example/x.png", "http://evil.example/x.png"])("does not show %s", async (uri) => {
    loadCheckedImage.mockResolvedValue(null);

    render(<CheckedImage uri={uri} alt="icon" fallback={<span>no icon</span>} />);

    expect(await screen.findByText("no icon")).toBeInTheDocument();
  });
});
