/**
 * Deterministic FNV-1a over the original UTF-16 code units. Shared by
 * campaigns, stream keys, and matches with no separate random source.
 * @spec openspec/specs/game-session-management/spec.md
 */
export function identitySeed(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Match the uint32 state that SeededRandom initializes, including clock seeds. */
export function resolveBattleSeed(
  override?: number,
  now: () => number = Date.now,
): number {
  return (override ?? now()) >>> 0;
}
