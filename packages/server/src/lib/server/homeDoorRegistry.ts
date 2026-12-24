/**
 * How the API route reaches the home door of the running server. Under Next
 * the server and its routes are separate module graphs in one process, so the
 * door is left on `globalThis`.
 */

import type { IHomeDoorStatus } from '@/lib/multiplayer/homeDoorStatus';

import type { IDoorGame } from './homeDoorPolicy';

export interface IHomeDoor {
  addresses(): readonly { readonly name: string; readonly address: string }[];
  status(): IHomeDoorStatus;
  open(
    input: IDoorGame & { readonly address: string },
  ): Promise<{ ok: true } | { ok: false; error: string }>;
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
