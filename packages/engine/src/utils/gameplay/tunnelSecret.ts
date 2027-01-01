/**
 * What the others are told of a unit that goes into a tunnel: which unit, and
 * where, for they saw it. Where and when it comes up is its side's own until it
 * does, or until the battle is over.
 */
import { GameEventType } from '@/types/gameplay';

export const isGoingBelow = ({ type }: { readonly type?: unknown }): boolean =>
  type === GameEventType.UnitWentBelow;

// Copies keyed by the stored event, so every render shows the same object.
const copies = new WeakMap<object, object>();

/** The event without exit and turn. Any other event comes back as it is. */
export function withoutTunnelExit<
  T extends { readonly type: unknown; readonly payload: unknown },
>(event: T): T {
  if (!isGoingBelow(event)) return event;
  const held = copies.get(event) as T | undefined;
  if (held) return held;
  const {
    exit: _,
    due: __,
    ...told
  } = event.payload as Record<string, unknown>;
  const copy = { ...event, payload: told };
  copies.set(event, copy);
  return copy;
}
