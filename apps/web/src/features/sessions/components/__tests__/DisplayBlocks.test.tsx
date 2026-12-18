import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DisplayBlocks } from "../DisplayBlocks";

vi.mock("@/hooks/useCheckedImage", () => import("@/testing/checkedImage"));

describe("DisplayBlocks", () => {
  it("shows an image block once the image check passes", () => {
    render(
      <DisplayBlocks blocks={[{ type: "image", url: "https://gateway.example/ipfs/QmPoster", label: "The poster" }]} />,
    );

    expect(screen.getByRole("presentation", { hidden: true })).toHaveAttribute(
      "src",
      "https://gateway.example/ipfs/QmPoster",
    );
    expect(screen.getByText("The poster")).toBeInTheDocument();
  });

  it("drops an image block and its caption when the image fails to load", () => {
    render(
      <DisplayBlocks blocks={[{ type: "image", url: "https://gateway.example/ipfs/QmPoster", label: "The poster" }]} />,
    );

    fireEvent.error(screen.getByRole("presentation", { hidden: true }));

    expect(screen.queryByText("The poster")).toBeNull();
  });

  it("drops an image block and its caption when the image check refuses it", () => {
    const { container } = render(
      <DisplayBlocks
        blocks={[{ type: "image", url: "https://gateway.example/ipfs/unchecked", label: "The poster" }]}
      />,
    );

    expect(container.querySelector("img")).toBeNull();
    expect(screen.queryByText("The poster")).toBeNull();
  });
});
