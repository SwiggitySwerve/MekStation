const FALLBACK_APP_VERSION = '0.0.0';

function readEnv(name: string): string | undefined {
  const value = process.env[name];
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export const APP_VERSION =
  readEnv('NEXT_PUBLIC_APP_VERSION') ??
  readEnv('APP_VERSION') ??
  readEnv('npm_package_version') ??
  FALLBACK_APP_VERSION;

export const BUILD_VERSION =
  readEnv('NEXT_PUBLIC_BUILD_VERSION') ??
  readEnv('BUILD_VERSION') ??
  APP_VERSION;

export const APP_VERSION_LABEL = `v${BUILD_VERSION}`;

/**
 * Digest of the rules engine's sources in this build, or undefined where the
 * build was not given one, such as a test run. Two builds that agree on it
 * play a match the same. Written out in full, because a browser bundle holds
 * only the variables it names.
 */
export function rulesFingerprint(): string | undefined {
  return process.env.NEXT_PUBLIC_RULES_FINGERPRINT || undefined;
}

/** Digest of the unit and equipment catalog. Only a server knows it. */
export function catalogFingerprint(): string | undefined {
  return process.env.CATALOG_FINGERPRINT || undefined;
}
