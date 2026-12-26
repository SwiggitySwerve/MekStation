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
type Holder = { [KEY]?: IHomeDoor };

export function setHomeDoor(door: IHomeDoor | undefined): void {
  (globalThis as Holder)[KEY] = door;
}

export function getHomeDoor(): IHomeDoor | undefined {
  return (globalThis as Holder)[KEY];
}
