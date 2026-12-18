import { describe, expect, it } from "vitest";

import { allowedOf, formatBytes, imageFileProblem, imageLimitCopy, imageSizeProblem } from "../uploads";

describe("allowedOf", () => {
  const restriction = (allowedMimeTypes: string[]) => ({ maxSize: 1, allowedMimeTypes });

  it("drops what a picker offers but the role refuses", () => {
    const offered = ["image/png", "image/jpeg", "image/svg+xml"];

    expect(allowedOf(offered, restriction(["image/png", "image/jpeg"]))).toEqual(["image/png", "image/jpeg"]);
  });

  it("reads a wildcard by prefix, the way Atlas does", () => {
    expect(allowedOf(["image/png", "image/svg+xml"], restriction(["image/*"]))).toEqual(["image/png", "image/svg+xml"]);
  });

  it("offers everything when the role's limits are not known yet", () => {
    expect(allowedOf(["image/png"], undefined)).toEqual(["image/png"]);
  });
});

describe("formatBytes", () => {
  it("counts in MiB, which is what Atlas compares against", () => {
    expect(formatBytes(2_097_152)).toBe("2.0 MB");
  });
});

/** A PNG signature and IHDR chunk declaring `width` x `height`. */
const png = (name: string, width: number, height: number) => {
  const bytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 0, 0, 0, 0, 0, 8, 2,
    0, 0, 0, 0, 0, 0, 0,
  ]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return new File([bytes], name, { type: "image/png" });
};

describe("imageLimitCopy", () => {
  it("states the Atlas size limit and the image check's side limit", () => {
    expect(imageLimitCopy({ maxSize: 2_097_152, allowedMimeTypes: [] })).toBe(
      "PNG or JPG, up to 2.0 MB, at most 8192 px a side",
    );
  });

  it("leaves the size out while the role's limits are not known", () => {
    expect(imageLimitCopy(undefined)).toBe("PNG or JPG, at most 8192 px a side");
  });
});

describe("imageFileProblem", () => {
  const restriction = { maxSize: 100, allowedMimeTypes: ["image/png"] };

  it("accepts an image within both limits", async () => {
    expect(await imageFileProblem(png("ok.png", 2, 2), restriction)).toBeNull();
  });

  it("refuses a file over the Atlas size first, the way the picker does", async () => {
    const big = new File([new Uint8Array(200)], "big.png", { type: "image/png" });

    expect(imageSizeProblem(big, restriction)).toBe("big.png is 0.0 MB. The limit is 0.0 MB.");
    expect(await imageFileProblem(big, restriction)).toBe("big.png is 0.0 MB. The limit is 0.0 MB.");
  });

  it.each([
    ["more than 8192 px a side", png("wide.png", 9000, 10)],
    ["an SVG", new File(["<svg xmlns='http://www.w3.org/2000/svg'/>"], "wide.png", { type: "image/svg+xml" })],
    ["bytes that are not an image", new File([new Uint8Array([1, 2, 3])], "wide.png", { type: "image/png" })],
  ])("refuses %s, naming the file and the rule", async (_what, file) => {
    expect(await imageFileProblem(file)).toBe(
      "wide.png could not be used. Images must be PNG or JPG, at most 8192 px a side.",
    );
  });
});
