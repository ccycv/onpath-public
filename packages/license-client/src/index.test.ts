import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  hashLicenseToken,
  readLicenseStatus,
  redactLicenseToken,
  storeLicenseToken
} from "./index.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { force: true, recursive: true });
  }
});

describe("license client", () => {
  it("stores a local token without exposing it in status", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "onpath-license-"));
    tempDirs.push(dir);
    const tokenPath = path.join(dir, "license.json");
    const token = "ags_test_token_1234567890abcdef";

    const stored = storeLicenseToken({
      token,
      tokenPath,
      now: "2026-06-05T00:00:00.000Z"
    });
    const status = readLicenseStatus(tokenPath);
    const recordText = readFileSync(tokenPath, "utf8");

    expect(stored.state).toBe("present");
    expect(stored.tokenHash).toBe(hashLicenseToken(token));
    expect(status.state).toBe("present");
    expect(status.tokenHash).toBe(hashLicenseToken(token));
    expect(JSON.stringify(status)).not.toContain(token);
    expect(recordText).toContain(token);
    expect((statSync(tokenPath).mode & 0o777).toString(8)).toBe("600");
  });

  it("stores a hosted dashboard token without exposing it in status", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "onpath-license-"));
    tempDirs.push(dir);
    const tokenPath = path.join(dir, "license.json");
    const token = "onpath_dashboard_1234567890abcdef1234567890abcdef";

    const stored = storeLicenseToken({
      token,
      tokenPath,
      now: "2026-06-05T00:00:00.000Z"
    });
    const status = readLicenseStatus(tokenPath);
    const recordText = readFileSync(tokenPath, "utf8");

    expect(stored.state).toBe("present");
    expect(stored.tokenHash).toBe(hashLicenseToken(token));
    expect(status.state).toBe("present");
    expect(status.tokenHash).toBe(hashLicenseToken(token));
    expect(JSON.stringify(status)).not.toContain(token);
    expect(recordText).toContain(token);
    expect((statSync(tokenPath).mode & 0o777).toString(8)).toBe("600");
  });

  it("reports missing and invalid tokens without remote calls", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "onpath-license-"));
    tempDirs.push(dir);
    const tokenPath = path.join(dir, "license.json");

    expect(readLicenseStatus(tokenPath).state).toBe("missing");
    expect(storeLicenseToken({ token: "not-a-token", tokenPath }).state).toBe(
      "invalid"
    );
  });

  it("redacts license tokens from logs and snippets", () => {
    expect(
      redactLicenseToken("using ags_live_1234567890abcdef_SECRET")
    ).toContain("[REDACTED_LICENSE_TOKEN]");
    expect(
      redactLicenseToken(
        "using onpath_dashboard_1234567890abcdef1234567890abcdef"
      )
    ).toContain("[REDACTED_LICENSE_TOKEN]");
  });
});
