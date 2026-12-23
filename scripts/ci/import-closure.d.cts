export function importClosure(
  root: string,
  entries: readonly string[],
): Set<string>;
export function resolveBase(root: string, base: string): string | null;
export function toRel(root: string, abs: string): string;
