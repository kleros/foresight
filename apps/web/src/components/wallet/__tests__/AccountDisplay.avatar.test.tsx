import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { IdenticonOrAvatar } from "../AccountDisplay";

const ensName = vi.hoisted(() => ({ data: undefined as string | undefined }));
const useCheckedImage = vi.hoisted(() => vi.fn());

vi.mock("wagmi", () => ({
  useAccount: () => ({ address: "0x1111111111111111111111111111111111111111" }),
  useEnsName: () => ensName,
}));
vi.mock("react-jdenticon", () => ({ default: () => <svg data-testid="identicon" /> }));
vi.mock("@/hooks/useCheckedImage", () => ({ useCheckedImage }));

const ref = () => {};

beforeEach(() => {
  ensName.data = undefined;
  useCheckedImage.mockReset();
});

describe("IdenticonOrAvatar", () => {
  it("checks the avatar from the ENS metadata service and shows the checked copy", () => {
    ensName.data = "vitalik.eth";
    useCheckedImage.mockReturnValue({ status: "ready", src: "blob:avatar", ref });

    render(<IdenticonOrAvatar size={24} />);

    expect(useCheckedImage).toHaveBeenCalledWith("https://metadata.ens.domains/mainnet/avatar/vitalik.eth");
    expect(screen.getByRole("img", { name: "avatar" })).toHaveAttribute("src", "blob:avatar");
  });

  it("shows the identicon when there is no ENS name", () => {
    useCheckedImage.mockReturnValue({ status: "failed", ref });

    render(<IdenticonOrAvatar size={24} />);

    expect(useCheckedImage).toHaveBeenCalledWith(null);
    expect(screen.getByTestId("identicon")).toBeInTheDocument();
  });

  it("shows the identicon when the check refuses the avatar", () => {
    ensName.data = "vitalik.eth";
    useCheckedImage.mockReturnValue({ status: "failed", ref });

    render(<IdenticonOrAvatar size={24} />);

    expect(screen.queryByRole("img", { name: "avatar" })).toBeNull();
    expect(screen.getByTestId("identicon")).toBeInTheDocument();
  });

  it("falls back to the identicon when the checked avatar fails to decode", () => {
    ensName.data = "vitalik.eth";
    useCheckedImage.mockReturnValue({ status: "ready", src: "blob:avatar", ref });

    render(<IdenticonOrAvatar size={24} />);
    fireEvent.error(screen.getByRole("img", { name: "avatar" }));

    expect(screen.getByTestId("identicon")).toBeInTheDocument();
  });
});
