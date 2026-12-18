import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useSessionImage } from "./useSessionImage";

const loadCheckedImage = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@/utils/imageGuard", () => ({ loadCheckedImage }));

describe("useSessionImage", () => {
  it.each([[1], [true], [{}], [[]]])("fails at once for the stored value %j without checking it", (value) => {
    const { result } = renderHook(() => useSessionImage(value as unknown as string));
    expect(result.current.status).toBe("failed");
    expect(loadCheckedImage).not.toHaveBeenCalled();
  });
});
