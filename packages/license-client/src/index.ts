import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync
} from "node:fs";
import os from "node:os";
import path from "node:path";

import { hashString } from "@onpath/core";

export const LICENSE_TOKEN_REDACTION = "[REDACTED_LICENSE_TOKEN]";

export type LicenseStoreRecord = {
  version: 1;
  token: string;
  tokenHash: string;
  createdAt: string;
};

export type LicenseStatus = {
  state: "missing" | "present" | "invalid";
  tokenPath: string;
  tokenHash?: string;
  sourceBuild: true;
  offline: true;
  message: string;
};

export type LicenseTokenReadResult =
  | {
      ok: true;
      token: string;
      tokenPath: string;
      tokenHash: string;
    }
  | {
      ok: false;
      status: LicenseStatus;
    };

export type StoreLicenseTokenInput = {
  token: string;
  tokenPath?: string;
  now?: string;
};

export function defaultLicenseTokenPath(
  env: NodeJS.ProcessEnv = process.env
): string {
  if (env.ONPATH_TOKEN_FILE) {
    return path.resolve(env.ONPATH_TOKEN_FILE);
  }

  const configHome = env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config");
  return path.join(configHome, "onpath", "license.json");
}

export function isLikelyLicenseToken(token: string): boolean {
  return /^(ags_|onpath_dashboard_)[A-Za-z0-9._-]{16,}$/u.test(token.trim());
}

export function redactLicenseToken(text: string): string {
  return text.replace(
    /\b(?:ags_|onpath_dashboard_)[A-Za-z0-9._-]{16,}\b/gu,
    LICENSE_TOKEN_REDACTION
  );
}

export function hashLicenseToken(token: string): string {
  return hashString(token.trim()).slice(0, 16);
}

export function storeLicenseToken(
  input: StoreLicenseTokenInput
): LicenseStatus {
  const token = input.token.trim();
  const tokenPath = input.tokenPath
    ? path.resolve(input.tokenPath)
    : defaultLicenseTokenPath();

  if (!isLikelyLicenseToken(token)) {
    return {
      state: "invalid",
      tokenPath,
      sourceBuild: true,
      offline: true,
      message:
        "License token format is invalid. Expected a token starting with ags_ or onpath_dashboard_."
    };
  }

  const record: LicenseStoreRecord = {
    version: 1,
    token,
    tokenHash: hashLicenseToken(token),
    createdAt: input.now ?? new Date().toISOString()
  };

  mkdirSync(path.dirname(tokenPath), { recursive: true });
  writeFileSync(tokenPath, `${JSON.stringify(record, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600
  });
  chmodSync(tokenPath, 0o600);

  return {
    state: "present",
    tokenPath,
    tokenHash: record.tokenHash,
    sourceBuild: true,
    offline: true,
    message:
      "License token stored locally. Source builds do not contact a license service."
  };
}

export function readLicenseStatus(
  tokenPath = defaultLicenseTokenPath()
): LicenseStatus {
  const resolvedPath = path.resolve(tokenPath);
  if (!existsSync(resolvedPath)) {
    return {
      state: "missing",
      tokenPath: resolvedPath,
      sourceBuild: true,
      offline: true,
      message:
        "No local license token is stored. Source-build monitoring remains available."
    };
  }

  try {
    const record = JSON.parse(
      readFileSync(resolvedPath, "utf8")
    ) as Partial<LicenseStoreRecord>;
    if (
      record.version !== 1 ||
      typeof record.token !== "string" ||
      !isLikelyLicenseToken(record.token)
    ) {
      return invalidStatus(resolvedPath);
    }

    return {
      state: "present",
      tokenPath: resolvedPath,
      tokenHash: hashLicenseToken(record.token),
      sourceBuild: true,
      offline: true,
      message:
        "License token is stored locally. No entitlement service was contacted."
    };
  } catch {
    return invalidStatus(resolvedPath);
  }
}

export function readStoredLicenseToken(
  tokenPath = defaultLicenseTokenPath()
): LicenseTokenReadResult {
  const resolvedPath = path.resolve(tokenPath);
  const status = readLicenseStatus(resolvedPath);
  if (status.state !== "present") {
    return { ok: false, status };
  }

  try {
    const record = JSON.parse(
      readFileSync(resolvedPath, "utf8")
    ) as Partial<LicenseStoreRecord>;
    if (
      record.version !== 1 ||
      typeof record.token !== "string" ||
      !isLikelyLicenseToken(record.token)
    ) {
      return { ok: false, status: invalidStatus(resolvedPath) };
    }
    return {
      ok: true,
      token: record.token,
      tokenPath: resolvedPath,
      tokenHash: hashLicenseToken(record.token)
    };
  } catch {
    return { ok: false, status: invalidStatus(resolvedPath) };
  }
}

function invalidStatus(tokenPath: string): LicenseStatus {
  return {
    state: "invalid",
    tokenPath,
    sourceBuild: true,
    offline: true,
    message:
      "License token file exists but could not be parsed or validated. Source-build monitoring remains available."
  };
}
