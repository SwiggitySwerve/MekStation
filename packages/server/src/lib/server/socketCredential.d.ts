import type { IPlayerTokenScope } from '@/types/multiplayer/Player';

/** Shared signed bytes for TypeScript auth and the standalone socket listener. */
export function canonicalPayload(
  playerId: string,
  issuedAt: string,
  expiresAt: string,
  scope?: IPlayerTokenScope,
  homeSession?: string,
): string;
