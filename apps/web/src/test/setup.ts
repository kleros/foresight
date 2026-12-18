import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// The image guard reads the gateway from config, which parses env at import; a test file's own mock takes precedence.
vi.mock("@/config/ipfs", () => ({ IPFS_GATEWAY: "https://cdn.example.link/ipfs" }));

// Auto-cleanup only ships with `globals: true`; unmount between tests ourselves.
afterEach(cleanup);

// jsdom implements no ResizeObserver, and the Kleros components that measure
// themselves throw on mount without one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
