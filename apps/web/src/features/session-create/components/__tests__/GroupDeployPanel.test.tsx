import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { paths } from "@/config/paths";

import { CTX, freshWorld, groupParts, groupTab, type SendPlan } from "../../deploy/__tests__/support/groupChain";
import type { GroupDeployDriver } from "../../deploy/groupDeploy";
import { GroupDeployPanel } from "../GroupDeployPanel";

const SETTLE = { timeout: 10_000 };

async function haltedDriver(plan: (ask: { fn: string; parentN: number }) => SendPlan, ctx = () => CTX) {
  const world = freshWorld({ plan });
  const driver = groupTab({ ...world, ctx: () => ctx(), parts: () => groupParts("key-a") });
  driver.start();
  await vi.waitFor(() => expect(driver.getProgress().stage).toBe("halted"), SETTLE);
  return driver;
}

const renderPanel = (driver: GroupDeployDriver) =>
  render(<GroupDeployPanel progress={driver.getProgress()} driver={driver} />);

describe("The group deploy panel's Start over note", () => {
  it("names what is on chain once a decision market confirmed and its first batch was declined", async () => {
    const driver = await haltedDriver((ask) => (ask.fn === "deploySessionChildBatch" ? "decline" : "ok"));
    renderPanel(driver);

    expect(screen.queryByText(/Nothing of this group is on chain/)).toBeNull();
    expect(screen.getByText(/1 of 3 sessions of this group are on chain/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start over" })).toBeInTheDocument();
  });

  it("says nothing is on chain when the first prompt was declined", async () => {
    const driver = await haltedDriver(() => "decline");
    renderPanel(driver);

    expect(screen.getByText("Nothing of this group is on chain yet.")).toBeInTheDocument();
  });
});

describe("The group deploy panel", () => {
  it("says a wallet switch once", async () => {
    let parents = 0;
    let wallet = CTX;
    const driver = await haltedDriver(
      (ask) => {
        if (ask.fn === "openPhasedSession" && ++parents === 2) wallet = { ...CTX, deployer: `0x${"de".repeat(20)}` };
        return "ok";
      },
      () => wallet,
    );
    renderPanel(driver);

    expect(screen.getAllByText(/Switch back to that wallet/)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("offers Continue for a held member, which asks the driver to check before signing", async () => {
    const driver = await haltedDriver((ask) =>
      ask.fn === "openPhasedSession" && ask.parentN === 2
        ? { lose: Object.assign(new Error("Internal JSON-RPC error."), { code: -32603 }) }
        : "ok",
    );
    const retry = vi.spyOn(driver, "retry");
    renderPanel(driver);

    expect(screen.getByText(/may already be on chain/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("links a deployed group to its page, by the id the indexer gives it", async () => {
    const world = freshWorld({ plan: () => "ok" });
    const driver = groupTab({ ...world, ctx: () => CTX, parts: () => groupParts("key-a") });
    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"), SETTLE);
    renderPanel(driver);

    expect(screen.getByRole("link", { name: "Open the group page" })).toHaveAttribute(
      "href",
      paths.group.getHref(`${CTX.deployer.toLowerCase()}-key-a`),
    );
  });

  it("has no group page to link before the group is done", async () => {
    renderPanel(await haltedDriver(() => "decline"));

    expect(screen.queryByRole("link", { name: "Open the group page" })).toBeNull();
  });
});
