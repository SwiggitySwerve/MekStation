export function nativeBindingCacheKey(
  moduleDir: string,
  buildSources: readonly string[],
  electronVersion: string,
  toolchain?: object,
): string;
export function restoreNativeBinding(
  cacheDir: string,
  key: string,
  binding: string,
): boolean;
export function saveNativeBinding(
  cacheDir: string,
  key: string,
  binding: string,
): void;
