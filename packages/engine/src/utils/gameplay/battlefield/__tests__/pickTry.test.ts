import type { IGuaranteeFault } from '@/types/battlefield/Battlefield';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import { newDraft } from '../draft';
import { type ITry, pickTry } from '../generate';
import { TRIAL_SITES } from './trialSites';

const FAULT: IGuaranteeFault = { guarantee: 'water', text: 'Made up.' };
const DRAFT = newDraft(
  TRIAL_SITES.valley!.river!,
  hexagonOf(5),
  new SeededRandom(1),
);

/** Tries written as `ok`, `bad`, `uneven` or `uneven bad`; the last repeats. */
function made(...kinds: readonly string[]) {
  const tries: (ITry & { faults: jest.Mock })[] = [];
  const makeTry = jest.fn((k: number): ITry => {
    const kind = kinds[Math.min(k, kinds.length - 1)]!;
    const faults = jest.fn(() => (kind.endsWith('bad') ? [FAULT] : []));
    const one = { draft: DRAFT, uneven: kind.startsWith('uneven'), faults };
    tries[k] = one;
    return one;
  });
  return { makeTry, tries };
}

describe('pickTry', () => {
  it('takes clear start rows over even ground, and keeps the best', () => {
    const kinds: readonly Pick<ITry, 'iced' | 'uneven'>[] = [
      { iced: true, uneven: false },
      { iced: false, uneven: true },
      { iced: true, uneven: false },
      { iced: false, uneven: true },
    ];
    const tries = Array.from(
      { length: 8 },
      (_, k): ITry => ({
        ...kinds[Math.min(k, 3)]!,
        draft: DRAFT,
        faults: () => [],
      }),
    );
    const picked = pickTry((k) => tries[k]!);
    expect(picked.found).toBe(tries[1]);
    expect(picked.tries).toBe(8);
  });

  it('takes an even try without a fault over an earlier uneven one', () => {
    const { makeTry, tries } = made('uneven', 'bad', 'ok');
    const picked = pickTry(makeTry);
    expect(picked.found).toBe(tries[2]);
    expect(picked.tries).toBe(3);
  });

  it('takes the first uneven try when all 8 are uneven', () => {
    const { makeTry, tries } = made('uneven bad', 'uneven', 'uneven');
    const picked = pickTry(makeTry);
    expect(picked.found).toBe(tries[1]);
    expect(picked.tries).toBe(8);
    expect(makeTry).toHaveBeenCalledTimes(8);
  });

  it('takes the first try that is not exposed, else the least exposed', () => {
    const of = (shares: readonly number[], uneven = false) => {
      const tries = shares.map(
        (share): ITry => ({
          draft: DRAFT,
          uneven,
          faults: () => [],
          exposed: () => share,
        }),
      );
      const { found, tries: made } = pickTry((k) => tries[k]!, tries.length);
      return [tries.indexOf(found!), made];
    };
    expect(of([0.8, 0.5, 0, 0])).toEqual([2, 3]);
    expect(of([0.8, 0.5, 0.6])).toEqual([1, 3]);
    expect(of([0.8, 0.5, 0, 0], true)).toEqual([2, 4]);
  });

  it('takes an even exposed try over an uneven one', () => {
    const tries = [true, false, true].map(
      (uneven): ITry => ({
        draft: DRAFT,
        uneven,
        faults: () => [],
        exposed: () => (uneven ? 0 : 0.9),
      }),
    );
    expect(pickTry((k) => tries[k]!, 3).found).toBe(tries[1]);
  });

  it('takes a try that favours no side over an earlier one that does', () => {
    const one = (uneven: boolean, lopsided: boolean): ITry => ({
      draft: DRAFT,
      uneven,
      faults: () => [],
      lopsided: () => lopsided,
    });
    const first = one(true, true);
    const better = one(false, true);
    const fair = one(false, false);
    const pick = (...tries: readonly ITry[]) =>
      pickTry((k) => tries[Math.min(k, tries.length - 1)]!);
    expect(pick(first, better, fair)).toMatchObject({ found: fair, tries: 3 });
    expect(pick(first, better).found).toBe(better);
    expect(pick(better, first).found).toBe(better);
    // One drawback each: the first stays.
    const bumpy = one(true, false);
    expect(pick(bumpy, better).found).toBe(bumpy);
  });

  it('makes the 8th try', () => {
    const { makeTry, tries } = made(...Array<string>(7).fill('bad'), 'ok');
    expect(pickTry(makeTry).found).toBe(tries[7]);
  });

  it('never makes a 9th, and gives the faults of the last', () => {
    const { makeTry } = made(...Array<string>(8).fill('bad'), 'ok');
    expect(pickTry(makeTry)).toEqual({ tries: 8, last: [FAULT] });
    expect(makeTry).toHaveBeenCalledTimes(8);
  });

  it('does not finish a further uneven try once one is kept', () => {
    const { makeTry, tries } = made('uneven', 'uneven', 'ok');
    pickTry(makeTry);
    expect(tries[0]!.faults).toHaveBeenCalledTimes(1);
    expect(tries[1]!.faults).not.toHaveBeenCalled();
  });
});
