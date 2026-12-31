/**
 * How the API route reaches the home door of the running server. Under Next
 * the server and its routes are separate module graphs in one process, so the
 * door is left on `globalThis`.
 */

import type {
  HomeDoorDeviceAction,
  IHomeDoorStatus,
} from '@/lib/multiplayer/homeDoorStatus';

import type { IShelvedDesign } from './homeDoorDesigns';
import type { IDoorGame } from './homeDoorPolicy';

type Outcome = { ok: true } | { ok: false; error: string };

export interface IHomeDoor {
  addresses(): readonly { readonly name: string; readonly address: string }[];
  status(): IHomeDoorStatus;
  decide(matchId: string, action: HomeDoorDeviceAction): Promise<Outcome>;
  /** Open for one game. Shared designs stay shared. */
  open(
    input: IDoorGame &
      ({ readonly address: string } | { readonly resume: true }),
  ): Promise<Outcome>;
  /** Give a design a link; a closed door opens at `address` for it. */
  share(design: IShelvedDesign, address: string): Promise<Outcome>;
  /** End a design's link. A door with nothing left to offer closes. */
  unshare(unitId: string): Promise<void>;
  close(): Promise<void>;
}

const KEY = Symbol.for('mekstation.homeDoor');
const TURNED_OFF = Symbol.for('mekstation.homeDoor.turnedOff');
type Holder = { [KEY]?: IHomeDoor; [TURNED_OFF]?: number };

/** The answer to an opening that the host turned off before it was done. */
export const TURNED_OFF_MEANWHILE = {
  ok: false,
  error: 'The home connection was turned off while it was opening.',
} as const;

const timesTurnedOff = (): number => (globalThis as Holder)[TURNED_OFF] ?? 0;

/** Every opening under way sees this, wherever it waits. */
export function noteTurnedOff(): void {
  (globalThis as Holder)[TURNED_OFF] = timesTurnedOff() + 1;
}

/** Call it when an opening begins; the result says if it was turned off since. */
export function watchTurnedOff(): () => boolean {
  const before = timesTurnedOff();
  return () => timesTurnedOff() !== before;
}

export function setHomeDoor(door: IHomeDoor | undefined): void {
  (globalThis as Holder)[KEY] = door;
}

export function getHomeDoor(): IHomeDoor | undefined {
  return (globalThis as Holder)[KEY];
}
