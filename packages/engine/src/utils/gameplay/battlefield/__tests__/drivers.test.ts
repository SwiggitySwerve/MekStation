/** Vehicles that start beside a settlement still drive away from it. */
import { SeededRandom } from '@/simulation/core/SeededRandom';

import { stepsOn } from '../crossing';
import { hexesOf, newDraft, range } from '../draft';
import { startsStayOpen } from '../settlement/drivers';
import { layFields } from '../settlement/fields';
import { type ISettlementWork, newWork, rowsOff } from '../settlement/site';
import { TRIAL_SITES } from '../trialSites';

const PLAIN = { ...TRIAL_SITES.plain!.none!, settlement: 'farmland' } as const;
const workOn = (seed = 1): ISettlementWork =>
  newWork(newDraft(PLAIN, 8, new SeededRandom(seed)), new SeededRandom(seed));

/** Water on all columns but these, so that one strip leads across. */
function strait(work: ISettlementWork, from: number, to: number): void {
  const { board, depth } = work.draft;
  for (const i of range(board.count))
    if (board.q[i]! < from || board.q[i]! > to) depth[i] = 2;
}

it('lets nobody close the last way out of a start hex', () => {
  const work = workOn();
  const { board } = work.draft;
  const ring = board.near[board.at(0, 5)]!;
  for (const by of ['trees', 'building'] as const) {
    const staysOpen = startsStayOpen(work);
    for (const i of ring.slice(1)) expect(staysOpen([i], by)).toBe(true);
    expect(staysOpen([ring[0]!], by)).toBe(false);
  }
  // Tracks go through light woods, so nothing but a building stops them all.
  const staysOpen = startsStayOpen(work);
  expect(staysOpen(ring.slice(2), 'building')).toBe(true);
  expect(staysOpen([ring[0]!], 'trees')).toBe(true);
  expect(staysOpen([ring[1]!], 'trees')).toBe(false);
});

it('plants no orchard across the only way from a start row', () => {
  let trees = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const work = workOn(seed);
    strait(work, -2, 2);
    layFields(work, {
      may: () => true,
      share: 0,
      fallow: 0,
      orchards: 1,
      wide: [4],
      long: [5],
    });
    trees += work.draft.built.size;
    const { board } = work.draft;
    const steps = stepsOn(hexesOf(work.draft), board.radius, 'wheeled');
    for (const i of range(board.count)) {
      if (rowsOff(work, i) > 0 || work.draft.depth[i]! > 0) continue;
      const seen = new Set([i]);
      for (const at of seen)
        for (let k = 0; k < 6; k++)
          if (steps[at * 6 + k]) seen.add(board.beside[at * 6 + k]!);
      expect(seen.size).toBeGreaterThan(30);
    }
  }
  expect(trees).toBeGreaterThan(20);
});

it('hides no trap behind a building', () => {
  const work = workOn();
  const { board, woods } = work.draft;
  const at = board.at(0, 5);
  for (const i of board.near[at]!) woods[i] = 2;
  const staysOpen = startsStayOpen(work);
  expect(staysOpen([board.near[at]![0]!], 'building')).toBe(false);
  expect(staysOpen([board.at(0, 0)], 'building')).toBe(true);
});
