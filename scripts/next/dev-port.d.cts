export function resolveDevPort(value?: string): number;
export function assertDevPortAvailable(
  port: number,
  options: { findOwner: (port: number) => number | string },
): Promise<void>;
export function devServerArguments(
  nextOnly: boolean,
  port: number,
  repoRoot: string,
): string[];
