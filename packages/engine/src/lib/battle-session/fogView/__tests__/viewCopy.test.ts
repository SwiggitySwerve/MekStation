import { isDeepStrictEqual } from 'node:util';

import type { IGameCreatedPayload, IUnitGameState } from '@/types/gameplay';
import type { FogAudience } from '@/types/gameplay/FogView';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { applyEvent, createInitialGameState } from '@/utils/gameplay/gameState';
import { buildVisibilityState } from '@/utils/gameplay/visibility';

import { contactsOf, knowledgeAfter, NO_KNOWLEDGE } from '../knowledge';
import { buildFogView } from '../stateView';
import { ViewCopy, withoutUnknownUnits } from '../viewCopy';
import {
  AUDIENCES,
  fogBattle,
  GRID,
  recordedFold,
} from './fogBattle.test-helpers';

const events = fogBattle();

/** What a view of `value` is without anything to go on from. */
const wholeCopy = (value: unknown, unknown: ReadonlySet<string>): unknown =>
  withoutUnknownUnits(JSON.parse(JSON.stringify(value)), unknown);

describe.each(AUDIENCES)('the views of %s', (audience: FogAudience) => {
  it('are at every event what a whole new copy would be', () => {
    const opening = events[0]!.payload as IGameCreatedPayload;
    const { config, units } = opening;
    const copy = new ViewCopy();
    let currentState = createInitialGameState('battle');
    let knowledge = NO_KNOWLEDGE;
    for (const [index, event] of events.entries()) {
      currentState = applyEvent(currentState, event);
      const sight = buildVisibilityState(currentState, {
        grid: GRID,
        rosterUnits: units,
      });
      knowledge = knowledgeAfter(knowledge, event, sight);
      const source = {
        opening,
        session: {
          config,
          createdAt: events[0]!.timestamp,
          units,
          currentState,
          events: events.slice(0, index + 1),
        },
        audience,
        contacts: contactsOf(knowledge, audience),
        flightInSight: (unit: IUnitGameState) => unit,
      };
      expect(JSON.stringify(buildFogView(source, copy))).toBe(
        JSON.stringify(buildFogView(source)),
      );
    }
  });

  it('keep what an event left alone instead of copying it again', () => {
    const openings = new Set<unknown>();
    const units = new Set<unknown>();
    for (const view of recordedFold(audience).views) {
      const { opening, state } = view!;
      openings.add(opening);
      for (const unit of Object.values(state.units as object)) units.add(unit);
    }
    // All is copied again only when one of the four units is found.
    expect(openings.size).toBeLessThanOrEqual(5);
    expect(units.size).toBeLessThan(events.length);
  });
});

it('shows and hides by the units unknown now, not when it was copied', () => {
  const view = { list: ['red-1', 'red-2'], by: { 'red-1': { armor: 3 } } };
  const copy = new ViewCopy();
  const hidden = { list: ['red-2'], by: {} };
  expect(copy.of(view, new Set(['red-1']))).toEqual(hidden);
  expect(copy.of(view, new Set())).toEqual(view);
  expect(copy.of(view, new Set(['red-1']))).toEqual(hidden);
  expect(copy.of(view, new Set(['red-2']))).toEqual({
    ...view,
    list: ['red-1'],
  });
});

const KEYS = ['red-1', 'red-2', 'b', 'a', '2', '1', 'valueOf'];
const LEAVES = [
  undefined,
  null,
  NaN,
  Infinity,
  -0,
  0,
  1,
  '',
  'red-1',
  'red-2',
  true,
  new Date(0),
];

/** A small random tree with everything JSON treats in its own way. */
function randomTree(random: SeededRandom, depth: number): unknown {
  const pick = <T>(from: readonly T[]): T => from[random.nextInt(from.length)]!;
  const size = random.nextInt(5);
  if (depth === 0 || random.next() < 0.2) return pick(LEAVES);
  if (random.next() < 0.25)
    return Array.from({ length: size }, () => randomTree(random, depth - 1));
  return Object.fromEntries(
    Array.from({ length: size }, () => [
      pick(KEYS),
      randomTree(random, depth - 1),
    ]),
  );
}

/** `tree` with one part replaced and all others still the same objects. */
function changed(random: SeededRandom, tree: unknown, depth: number): unknown {
  const isRecord =
    typeof tree === 'object' &&
    tree !== null &&
    !Array.isArray(tree) &&
    !(tree instanceof Date);
  if (!isRecord || depth === 0 || random.next() < 0.15)
    return randomTree(random, depth);
  const entries = Object.entries(tree);
  const at = random.nextInt(entries.length + 1);
  const [key, held] = entries[at] ?? [KEYS[random.nextInt(KEYS.length)]!, {}];
  entries.splice(at, 1);
  // Put back last as often as not: the order of the keys is content too.
  const place = random.next() < 0.5 ? at : entries.length;
  if (random.next() < 0.85)
    entries.splice(place, 0, [key, changed(random, held, depth - 1)]);
  return Object.fromEntries(entries);
}

it('copies any change of any value as JSON would', () => {
  const random = new SeededRandom(46);
  for (let round = 0; round < 150; round++) {
    const copy = new ViewCopy();
    let view: unknown = { state: randomTree(random, 4) };
    let unknown = new Set<string>();
    for (let step = 0; step < 25; step++) {
      if (random.next() < 0.2)
        unknown = new Set(['red-1', 'red-2'].filter(() => random.next() < 0.5));
      const whole = wholeCopy(view, unknown);
      const made = copy.of(view, new Set(unknown));
      // JSON text alone would not tell -0 from 0.
      expect(isDeepStrictEqual(made, whole)).toBe(true);
      expect(JSON.stringify(made)).toBe(JSON.stringify(whole));
      view = { state: changed(random, (view as { state: unknown }).state, 4) };
    }
  }
});
