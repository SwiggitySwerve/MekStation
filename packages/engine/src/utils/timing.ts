/**
 * Timing points: the parts a player's action is made of. Off in normal play,
 * where each point is one check. When the player or a test switches the records
 * on, src/lib/timing/actionRecorder.ts listens and puts the parts together.
 *
 * A point names a part of the work and nothing else: no unit, player or count,
 * because a player can read the record of a battle with hidden information.
 */

/**
 * - `rules`: the rules engine carries out the player's order or ends a phase
 * - `computer`: the computer chooses and carries out its orders
 * - `pause`: the battle waits for an animation on purpose
 * - `server`: a request or an order waits for the server's answer
 * - `update`: a message from the server is taken in
 * - `battle`: the battle goes on by itself until the player has a choice
 */
export type TimingPart =
  | 'rules'
  | 'computer'
  | 'pause'
  | 'server'
  | 'update'
  | 'battle';

type TimingListener = (part: TimingPart) => () => void;

let listener: TimingListener | null = null;

/** One listener at a time; null switches the points off. */
export function listenToTiming(next: TimingListener | null): void {
  listener = next;
}

/** Runs `work` as one part. */
export function timed<T>(part: TimingPart, work: () => T): T {
  if (listener === null) return work();
  const end = listener(part);
  try {
    return work();
  } finally {
    end();
  }
}

/** Begins a part that ends later; call the result then. Undefined when off. */
export function beginTiming(part: TimingPart): (() => void) | undefined {
  return listener?.(part);
}
