export type ProEngineManifest = {
  apiVersion: 1;
  engineId: string;
  version: string;
  minOnPathVersion: string;
  capabilities: string[];
};

export type ProEngine = {
  manifest: ProEngineManifest;
  runSemanticDetector?: unknown;
};

export type ProEngineStatus = {
  state: "missing" | "available" | "incompatible";
  message: string;
  manifest?: ProEngineManifest;
};

export function checkProEngineStatus(input: {
  manifest?: ProEngineManifest;
  agentStallVersion: string;
}): ProEngineStatus {
  if (!input.manifest) {
    return {
      state: "missing",
      message:
        "No pro engine is installed. Public deterministic detectors remain available."
    };
  }

  if (
    compareSemver(input.agentStallVersion, input.manifest.minOnPathVersion) < 0
  ) {
    return {
      state: "incompatible",
      manifest: input.manifest,
      message: "Installed pro engine requires a newer OnPath version."
    };
  }

  return {
    state: "available",
    manifest: input.manifest,
    message: "Pro engine interface is available."
  };
}

export function assertNoPrivateEngineBundled(files: string[]): boolean {
  return files.every(
    (file) =>
      !/(^|\/)(private|pro-engine-private|semantic-engine)(\/|$)/u.test(file)
  );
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
