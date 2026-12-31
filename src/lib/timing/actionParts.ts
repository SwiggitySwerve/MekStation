/** How the time of one action divides among its parts. Pure. */
import type { TimingPart } from '@/utils/timing';

/**
 * - `draw`: the browser works out style, layout and the picture
 * - `code`: program files load
 * - `press`: the finger or button is still down
 * - `screen`: our own work in the page, and whatever no other part explains.
 *   The browser reports frames of 50 ms and more: a shorter redraw during a
 *   pause or a wait for the server counts as that wait.
 */
export type ActionPart =
  | Exclude<TimingPart, 'update' | 'battle'>
  | 'draw'
  | 'code'
  | 'press'
  | 'screen';

export interface ISpan {
  readonly part: ActionPart;
  readonly start: number;
  readonly end: number;
}

/** Where parts overlap, the first one here gets the time. */
const ORDER: readonly ActionPart[] = [
  'computer',
  'rules',
  'draw',
  'screen',
  'pause',
  'server',
  'code',
  'press',
];

/** Milliseconds of each part between `start` and `end`; they add up to it. */
export function divide(
  start: number,
  end: number,
  spans: readonly ISpan[],
): Record<ActionPart, number> {
  const parts = Object.fromEntries(ORDER.map((part) => [part, 0])) as Record<
    ActionPart,
    number
  >;
  const inside = spans.filter((span) => span.end > start && span.start < end);
  const cuts = [
    ...new Set([
      start,
      end,
      ...inside.flatMap((span) => [span.start, span.end]),
    ]),
  ]
    .filter((cut) => cut >= start && cut <= end)
    .sort((a, b) => a - b);
  for (let index = 1; index < cuts.length; index++) {
    const from = cuts[index - 1];
    const covering = inside.filter(
      (span) => span.start <= from && span.end > from,
    );
    const part =
      ORDER.find((name) => covering.some((span) => span.part === name)) ??
      'screen';
    parts[part] += cuts[index] - from;
  }
  return parts;
}
