import { generateKeyPairSync, sign } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  type DetectorPackManifest,
  canonicalManifestPayload,
  verifyDetectorPackManifest
} from "./index.js";

function baseManifest(): DetectorPackManifest {
  return {
    schemaVersion: 1,
    packId: "pack.public-smoke",
    displayName: "Public Smoke Pack",
    version: "1.0.0",
    minOnPathVersion: "0.0.0",
    expiresAt: "2027-01-01T00:00:00.000Z",
    detectors: [
      {
        id: "detector.smoke",
        displayName: "Smoke Detector",
        entrypoint: "./detectors/smoke.js",
        kind: "detector"
      }
    ]
  };
}

describe("detector pack verification", () => {
  it("verifies a signed detector pack manifest", () => {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const manifest = baseManifest();
    manifest.signature = {
      algorithm: "ed25519",
      keyId: "test-key",
      signature: sign(
        null,
        Buffer.from(canonicalManifestPayload(manifest)),
        privateKey
      ).toString("base64")
    };

    const result = verifyDetectorPackManifest({
      manifest,
      publicKeys: {
        "test-key": publicKey.export({ format: "pem", type: "spki" }).toString()
      },
      agentStallVersion: "0.0.0",
      now: "2026-06-05T00:00:00.000Z"
    });

    expect(result.valid).toBe(true);
    expect(result.status).toBe("valid");
  });

  it("fails closed for unsigned, expired, incompatible, and tampered packs", () => {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const signedManifest = baseManifest();
    signedManifest.signature = {
      algorithm: "ed25519",
      keyId: "test-key",
      signature: sign(
        null,
        Buffer.from(canonicalManifestPayload(signedManifest)),
        privateKey
      ).toString("base64")
    };
    const publicKeys = {
      "test-key": publicKey.export({ format: "pem", type: "spki" }).toString()
    };

    expect(
      verifyDetectorPackManifest({
        manifest: baseManifest(),
        publicKeys: {},
        agentStallVersion: "0.0.0"
      }).status
    ).toBe("unsigned");

    expect(
      verifyDetectorPackManifest({
        manifest: { ...baseManifest(), expiresAt: "2020-01-01T00:00:00.000Z" },
        publicKeys: {},
        agentStallVersion: "0.0.0",
        now: "2026-06-05T00:00:00.000Z"
      }).status
    ).toBe("expired");

    expect(
      verifyDetectorPackManifest({
        manifest: { ...baseManifest(), minOnPathVersion: "9.0.0" },
        publicKeys: {},
        agentStallVersion: "0.0.0"
      }).status
    ).toBe("incompatible");

    expect(
      verifyDetectorPackManifest({
        manifest: {
          ...signedManifest,
          detectors: [
            {
              id: "detector.tampered",
              displayName: "Tampered Detector",
              entrypoint: "./detectors/tampered.js",
              kind: "detector"
            }
          ]
        },
        publicKeys,
        agentStallVersion: "0.0.0",
        now: "2026-06-05T00:00:00.000Z"
      }).status
    ).toBe("invalid-signature");

    expect(
      verifyDetectorPackManifest({
        manifest: {
          ...signedManifest,
          signature: { ...signedManifest.signature, keyId: "unknown-key" }
        },
        publicKeys,
        agentStallVersion: "0.0.0",
        now: "2026-06-05T00:00:00.000Z"
      }).status
    ).toBe("unknown-key");
  });
});
