/**
 * What the home door says about itself: sent by the server, shown on the
 * host's screen.
 */

/** Time for the players to read the result and for a friend's copy to finish. */
export const HOME_DOOR_LINGER_MINUTES = 10;

export interface IHomeDoorGuestStatus {
  readonly displayName: string;
  readonly playerId: string;
  readonly connected: boolean;
}

export interface ISharedDesign {
  readonly unitId: string;
  /** The saved version the link hands out. */
  readonly version: number;
  readonly name: string;
  readonly url: string;
}

export type IHomeDoorStatus =
  | { readonly open: false; readonly closedBecause?: string }
  | {
      readonly open: true;
      readonly address: string;
      readonly port: number;
      readonly url: string;
      /** These four are empty while only designs are shared. */
      readonly code: string;
      readonly matchId: string;
      readonly roomCode: string;
      readonly guests: readonly IHomeDoorGuestStatus[];
      readonly designs: readonly ISharedDesign[];
    };

/** The address to scan: the entry page with the code filled in. */
export function scanLink(url: string, code: string, matchId?: string): string {
  return `${url}/?code=${code}${matchId ? '&game=' + encodeURIComponent(matchId) : ''}`;
}

/** A return link names the guest's game even if the listener later changes. */
export function homeEntry(matchId?: string): string {
  return matchId ? '/?game=' + encodeURIComponent(matchId) : '/';
}

/** Older picture codes had no game. Never infer one from the guest's name. */
export function readHomeEntry(
  query: string,
): { code?: string; matchId?: string } | null {
  const scan = /^\?code=([A-Z0-9]{8})(?:&game=([\w-]+))?$/.exec(query);
  if (scan) return { code: scan[1], matchId: scan[2] };
  const matchId = /^\?game=([\w-]+)$/.exec(query)?.[1];
  return matchId ? { matchId } : null;
}
