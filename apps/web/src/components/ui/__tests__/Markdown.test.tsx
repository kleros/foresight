import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Markdown } from "../Markdown";

vi.mock("@/hooks/useCheckedImage", () => import("@/testing/checkedImage"));
vi.mock("@/config/ipfs", () => ({ IPFS_GATEWAY: "https://cdn.example.link/ipfs" }));

const CID = "QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o";

afterEach(() => vi.restoreAllMocks());

describe("Markdown", () => {
  it("renders emphasis and lists", () => {
    const { container } = render(<Markdown>{"Some **bold** text\n\n- one\n- two"}</Markdown>);

    expect(screen.getByText("bold").tagName).toBe("STRONG");
    expect(container.querySelectorAll("li")).toHaveLength(2);
  });

  it("keeps a single newline as a line break, the way the textarea showed it", () => {
    const { container } = render(<Markdown>{"one\ntwo"}</Markdown>);

    expect(container.querySelector("br")).not.toBeNull();
  });

  it("treats a literal \\n sequence, pasted from a JSON-escaped source, as the newline it stood for", () => {
    const { container } = render(<Markdown>{"**Pax:** 50\\n**Location:** The Game Palacio"}</Markdown>);

    expect(container.textContent).not.toContain("\\n");
    expect(container.querySelector("br")).not.toBeNull();
  });

  it("opens an IPFS link through the app's gateway in a new tab without an opener", () => {
    render(<Markdown>{`[file](ipfs://${CID})`}</Markdown>);

    const link = screen.getByRole("link", { name: "file" });
    expect(link).toHaveAttribute("href", `https://cdn.example.link/ipfs/${CID}`);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("opens an https link to another site only after the user confirms its host", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const { container } = render(<Markdown>{"[site](https://example.com/page)"}</Markdown>);

    expect(container.querySelector("a")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "site" }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("example.com"));
    expect(open).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    await userEvent.click(screen.getByRole("button", { name: "site" }));
    expect(open).toHaveBeenCalledWith("https://example.com/page", "_blank", "noopener,noreferrer");
  });

  it.each([
    ["a script scheme", "javascript:alert(1)"],
    ["plain http", "http://example.com"],
    ["a scheme-relative host", "//example.com"],
    ["a data url", "data:text/html,x"],
  ])("disarms %s, leaving the link text without a link", (_what, url) => {
    const { container } = render(<Markdown>{`[click](${url})`}</Markdown>);

    expect(container.querySelector("a")).toBeNull();
    expect(screen.getByText("click")).toBeInTheDocument();
  });

  it("shows an image that passes the image check", () => {
    render(<Markdown>{`![a chart](ipfs://${CID})`}</Markdown>);

    expect(screen.getByRole("img", { name: "a chart" })).toHaveAttribute("src", `https://cdn.example.link/ipfs/${CID}`);
  });

  it("puts an image the check refuses behind a confirmed link to its host", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { container } = render(<Markdown>{"![a chart](https://example.com/unchecked.png)"}</Markdown>);

    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText(/Image could not be shown/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /a chart, open on example\.com/ }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("example.com"));
  });

  it.each(["http://example.com/x.png", "javascript:alert(1)", "data:image/svg+xml;base64,PHN2Zy8+"])(
    "never shows %s, leaving its alt text",
    (src) => {
      const { container } = render(<Markdown>{`![a chart](${src})`}</Markdown>);

      expect(container.querySelector("img")).toBeNull();
      expect(screen.getByText("a chart")).toBeInTheDocument();
    },
  );

  it.each([
    ["a link", (url: string) => `[site](${url})`],
    ["a refused image", (url: string) => `![chart](${url}/unchecked.png)`],
  ])("never puts the full value of %s in an attribute", (_what, markdown) => {
    const url = `https://x.example/${"a".repeat(1500)}`;
    const { container } = render(<Markdown>{markdown(url)}</Markdown>);

    const attributes = [...container.querySelectorAll("*")].flatMap((el) => [...el.attributes]);
    expect(attributes.some((attr) => attr.value.includes("a".repeat(1500)))).toBe(false);
  });

  it.each([
    ["over 2048 characters", `https://example.com/${"a".repeat(2048)}`],
    ["with a username and password", "https://user:secret@example.com/page"],
    ["with a password only", "https://:secret@example.com/page"],
  ])("leaves an https link %s as plain text", (_what, url) => {
    const { container } = render(<Markdown>{`[site](${url})`}</Markdown>);

    expect(container.querySelector("a, button")).toBeNull();
    expect(screen.getByText("site")).toBeInTheDocument();
  });

  it("keeps an https link of 2048 characters behind the confirm step", () => {
    render(<Markdown>{`[site](https://example.com/${"a".repeat(2048 - 20)})`}</Markdown>);

    expect(screen.getByRole("button", { name: "site" })).toBeInTheDocument();
  });

  it.each([[1], [true], [{}], [[]]])("renders nothing for the stored value %j", (value) => {
    let container: HTMLElement | undefined;
    expect(() => ({ container } = render(<Markdown>{value as unknown as string}</Markdown>))).not.toThrow();
    expect(container?.textContent).toBe("");
  });

  it.each([
    ["a gateway image", `![logo](ipfs://${CID})`],
    ["an image from another host", "![logo](https://other.example/x.png)"],
  ])("bounds the size of %s whatever its file says", (_what, markdown) => {
    render(<Markdown>{markdown}</Markdown>);

    const img = screen.getByRole("img", { name: "logo" });
    expect(img).toHaveClass("max-w-full", "object-contain");
    expect(img.className).toMatch(/(^| )max-h-\[\d+(px|rem)\]( |$)/);
  });

  it("refuses an image URL with a username or password", () => {
    const { container } = render(<Markdown>{"![logo](https://user:secret@other.example/x.png)"}</Markdown>);

    expect(container.querySelector("img, button")).toBeNull();
    expect(screen.getByText("logo")).toBeInTheDocument();
  });

  it("never renders raw HTML", () => {
    const { container } = render(<Markdown>{'<script>window.x = 1</script><b onmouseover="x()">bold?</b>'}</Markdown>);

    expect(container.querySelector("script, b")).toBeNull();
  });
});
