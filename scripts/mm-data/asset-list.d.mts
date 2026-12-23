export function expandPattern(pattern: string): string[];
export function getExpectedAssets(config: {
  patterns: Record<string, string[]>;
}): string[];
export function findMissingAssets(
  expectedAssets: string[],
  outputDir: string,
): string[];
export function readManifestVersion(outputDir: string): string | null;
export function versionMismatchWarning(
  configVersion: string,
  manifestVersion: string | null,
): string[];
