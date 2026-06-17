import { verify } from "node:crypto";

export type DetectorPackManifest = {
  schemaVersion: 1;
  packId: string;
  displayName: string;
  version: string;
  minOnPathVersion: string;
  expiresAt?: string;
  detectors: Array<{
    id: string;
    displayName: string;
    entrypoint: string;
    kind: "detector";
  }>;
  signature?: DetectorPackSignature;
};

export type DetectorPackSignature = {
  algorithm: "ed25519";
  keyId: string;
  signature: string;
};

export type VerifyDetectorPackInput = {
  manifest: unknown;
  publicKeys: Record<string, string>;
  agentStallVersion: string;
  now?: string;
};

export type VerifyDetectorPackResult = {
  valid: boolean;
  status:
    | "valid"
    | "invalid-manifest"
    | "unsigned"
    | "unknown-key"
    | "invalid-signature"
    | "expired"
    | "incompatible";
  message: string;
  packId?: string;
};

export function verifyDetectorPackManifest(
  input: VerifyDetectorPackInput
): VerifyDetectorPackResult {
  if (!isDetectorPackManifest(input.manifest)) {
    return {
      valid: false,
      status: "invalid-manifest",
      message: "Detector pack manifest does not match the public schema."
    };
  }

  const manifest = input.manifest;
  if (compareSemver(input.agentStallVersion, manifest.minOnPathVersion) < 0) {
    return {
      valid: false,
      status: "incompatible",
      packId: manifest.packId,
      message: "Detector pack requires a newer OnPath version."
    };
  }

  if (
    manifest.expiresAt &&
    Date.parse(input.now ?? new Date().toISOString()) >
      Date.parse(manifest.expiresAt)
  ) {
    return {
      valid: false,
      status: "expired",
      packId: manifest.packId,
      message: "Detector pack signature has expired."
    };
  }

  if (!manifest.signature) {
    return {
      valid: false,
      status: "unsigned",
      packId: manifest.packId,
      message: "Detector pack is unsigned."
    };
  }

  const publicKey = input.publicKeys[manifest.signature.keyId];
  if (!publicKey) {
    return {
      valid: false,
      status: "unknown-key",
      packId: manifest.packId,
      message: "Detector pack signature key is unknown."
    };
  }

  const verified = verify(
    null,
    Buffer.from(canonicalManifestPayload(manifest)),
    publicKey,
    Buffer.from(manifest.signature.signature, "base64")
  );

  if (!verified) {
    return {
      valid: false,
      status: "invalid-signature",
      packId: manifest.packId,
      message: "Detector pack signature is invalid."
    };
  }

  return {
    valid: true,
    status: "valid",
    packId: manifest.packId,
    message: "Detector pack signature is valid."
  };
}

export function canonicalManifestPayload(
  manifest: DetectorPackManifest
): string {
  const unsigned: Partial<DetectorPackManifest> = { ...manifest };
  delete unsigned.signature;
  return stableStringify(unsigned);
}

export function isDetectorPackManifest(
  value: unknown
): value is DetectorPackManifest {
  if (!isRecord(value)) {
    return false;
  }
  return (
    value.schemaVersion === 1 &&
    isNonEmptyString(value.packId) &&
    isNonEmptyString(value.displayName) &&
    isNonEmptyString(value.version) &&
    isNonEmptyString(value.minOnPathVersion) &&
    (value.expiresAt === undefined ||
      (typeof value.expiresAt === "string" &&
        !Number.isNaN(Date.parse(value.expiresAt)))) &&
    Array.isArray(value.detectors) &&
    value.detectors.length > 0 &&
    value.detectors.every(isDetectorEntry) &&
    (value.signature === undefined || isSignature(value.signature))
  );
}

function isDetectorEntry(value: unknown): boolean {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.displayName) &&
    isNonEmptyString(value.entrypoint) &&
    value.kind === "detector"
  );
}

function isSignature(value: unknown): value is DetectorPackSignature {
  return (
    isRecord(value) &&
    value.algorithm === "ed25519" &&
    isNonEmptyString(value.keyId) &&
    isNonEmptyString(value.signature)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  if (isRecord(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function compareSemver(actual: string, required: string): number {
  const actualParts = parseSemver(actual);
  const requiredParts = parseSemver(required);
  for (let index = 0; index < 3; index += 1) {
    const difference = actualParts[index]! - requiredParts[index]!;
    if (difference !== 0) {
      return difference;
    }
  }
  return 0;
}

function parseSemver(version: string): [number, number, number] {
  const [major = "0", minor = "0", patch = "0"] = version.split(".");
  return [
    Number.parseInt(major, 10) || 0,
    Number.parseInt(minor, 10) || 0,
    Number.parseInt(patch, 10) || 0
  ];
}
