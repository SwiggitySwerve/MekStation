/**
 * What the home door says about itself: sent by the server, shown on the
 * host's screen.
 */

export interface IHomeDoorGuestStatus {
  readonly displayName: string;
  readonly playerId: string;
  readonly connected: boolean;
  /** Came in from a MekStation of their own, not from a browser alone. */
  readonly ownMekStation: boolean;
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
export function scanLink(url: string, code: string): string {
  return `${url}/?code=${code}`;
}

/** The code in the query of a `scanLink`, or null for any other query. */
export function scannedCode(query: string): string | null {
  return /^\?code=([A-Z0-9]{8})$/.exec(query)?.[1] ?? null;
}
