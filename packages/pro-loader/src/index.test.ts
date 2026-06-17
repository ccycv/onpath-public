import { describe, expect, it } from "vitest";

import { assertNoPrivateEngineBundled, checkProEngineStatus } from "./index.js";

describe("pro loader boundary", () => {
  it("keeps missing pro engine non-fatal for public source builds", () => {
    const status = checkProEngineStatus({
      agentStallVersion: "0.0.0"
    });

    expect(status.state).toBe("missing");
    expect(status.message).toContain("Public deterministic detectors");
  });

  it("reports available and incompatible pro engine manifests", () => {
    expect(
      checkProEngineStatus({
        agentStallVersion: "1.0.0",
        manifest: {
          apiVersion: 1,
          engineId: "pro.semantic",
          version: "1.0.0",
          minOnPathVersion: "1.0.0",
          capabilities: ["semantic-loop-detector"]
        }
      }).state
    ).toBe("available");

    expect(
      checkProEngineStatus({
        agentStallVersion: "0.0.0",
        manifest: {
          apiVersion: 1,
          engineId: "pro.semantic",
          version: "1.0.0",
          minOnPathVersion: "9.0.0",
          capabilities: ["semantic-loop-detector"]
        }
      }).state
    ).toBe("incompatible");
  });

  it("detects private implementation paths in package file lists", () => {
    expect(
      assertNoPrivateEngineBundled(["packages/pro-loader/src/index.ts"])
    ).toBe(true);
    expect(
      assertNoPrivateEngineBundled(["private/semantic-engine/index.js"])
    ).toBe(false);
  });
});
