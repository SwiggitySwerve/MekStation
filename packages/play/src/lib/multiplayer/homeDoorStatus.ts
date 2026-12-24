/**
 * What the home door says about itself: sent by the server, shown on the
 * host's screen.
 */

export interface IHomeDoorGuestStatus {
  readonly displayName: string;
  readonly connected: boolean;
}

export type IHomeDoorStatus =
  | { readonly open: false; readonly closedBecause?: string }
  | {
      readonly open: true;
      readonly address: string;
      readonly port: number;
      readonly url: string;
      readonly code: string;
      readonly matchId: string;
      readonly roomCode: string;
      readonly guests: readonly IHomeDoorGuestStatus[];
    };
