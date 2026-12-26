/**
 * What the home door says about itself: sent by the server, shown on the
 * host's screen.
 */
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

/** Time for the players to read the result and for a friend's copy to finish. */
export const HOME_DOOR_LINGER_MINUTES = 10;

export interface IHomeDoorGuestStatus {
  readonly displayName: string;
  readonly playerId: string;
  readonly connected: boolean;
}

export interface IHomeDoorAwayPlayer extends Pick<
  IHomeDoorGuestStatus,
  'playerId' | 'displayName'
> {
  /** Public lobby position when two away guests share a name. */
  readonly seat?: Pick<IMatchSeat, 'side' | 'seatNumber'>;
}

export interface ISharedDesign {
  readonly unitId: string;
  /** The saved version the link hands out. */
  readonly version: number;
  readonly name: string;
  readonly url: string;
}

export type HomeDoorDeviceAction =
  | {
      readonly action: 'allow';
      readonly requestId: string;
      readonly playerId?: string;
    }
  | { readonly action: 'decline'; readonly requestId: string }
  | { readonly action: 'forget'; readonly deviceId: string };

export interface IHomeDoorRequest {
  readonly requestId: string;
  readonly displayName: string;
  readonly word: string;
  readonly kind: 'browser' | 'mekstation';
}

export interface IHomeDoorDevice {
  readonly deviceId: string;
  readonly displayName: string;
  readonly kind: 'browser' | 'mekstation';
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
      readonly requests?: readonly IHomeDoorRequest[];
      /** Oldest approval first, including when a browser is allowed again. */
      readonly devices?: readonly IHomeDoorDevice[];
      readonly awayPlayers?: readonly IHomeDoorAwayPlayer[];
      readonly designs: readonly ISharedDesign[];
    };

/** Number only matching labels, in the order supplied by the host. */
export function duplicateNumbers(
  labels: readonly string[],
): readonly (number | undefined)[] {
  const counts = new Map<string, number>();
  const numbers = labels.map((label) => {
    const next = (counts.get(label) ?? 0) + 1;
    counts.set(label, next);
    return next;
  });
  return labels.map((label, i) =>
    counts.get(label) === 1 ? undefined : numbers[i],
  );
}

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
