export const SOURCE_ROOTS: readonly string[];
export const SOURCE_ROOT_PATTERN: string;
export function aliasPaths(specifier: string): string[];
export function srcPath(file: string): string;
export function isIn(file: string, folder: string): boolean;
export function inEveryRoot(file: string): string[];
export function locate(repoRoot: string, file: string): string;
export function locateAll(repoRoot: string, file: string): string[];
