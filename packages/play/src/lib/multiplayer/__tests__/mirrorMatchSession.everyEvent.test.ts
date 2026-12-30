/**
 * Whole battles between computer sides, from several seeds. At every event the
 * mirror a page goes on with is the one a full rebuild from the opening gives,
 * for the whole log and for what each side may know of it.
 */
import type { IGameEvent } from '@/types/gameplay';

import {
  fogBattle,
  hostedFogBattle,
} from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { filterSealedChoices } from '@/lib/battle-session/sealedChoices';

import { buildMirrorSessionGated } from '../mirrorMatchSession';

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** `log` as the page shows it and as one that has just arrived would. */
function shows(log: readonly IGameEvent[]) {
  const built = buildMirrorSessionGated(log);
  // Text compares the order of the keys too. The copies share no object.
  expect(JSON.stringify(built)).toBe(
    JSON.stringify(buildMirrorSessionGated(copyOf(log))),
  );
  if (built.kind !== 'session') throw new Error(`mirror is ${built.kind}`);
  return built;
}

it.each([22, 5, 81])('rebuilds battle %i exactly at every event', (seed) => {
  const events = hostedFogBattle(`every-${seed}`, fogBattle(seed));
  const early = shows(events.slice(0, 10));
  const earlyText = JSON.stringify(early);
  let toldLate = 0;
  const seen: Record<string, readonly IGameEvent[]> = {};
  for (let end = 1; end <= events.length; end++) {
    const { events: whole } = shows(events.slice(0, end));
    for (const own of ['blue-1', 'red-1']) {
      const visible = filterSealedChoices({ events: whole }, new Set([own]));
      const { events: told } = shows(visible);
      expect(told.map(({ id }) => id)).toEqual(visible.map(({ id }) => id));
      if (seen[own]?.some((event, index) => event !== visible[index]))
        toldLate++;
      seen[own] = visible;
    }
  }
  expect(toldLate).toBeGreaterThan(0);
  // A snapshot taken early is what it was, however much was folded since.
  expect(JSON.stringify(early)).toBe(earlyText);
});
