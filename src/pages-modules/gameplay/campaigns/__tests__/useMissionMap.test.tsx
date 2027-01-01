/** The map of the battle on the launch page: which answer counts, and when. */
import { act, renderHook } from '@testing-library/react';

import type { IContractBattle } from '@/types/campaign/ContractBattle';

import { galateaSite } from '@/lib/campaign/encounter/__tests__/contractSite.test-helpers';
import {
  type IMissionBoard,
  mapQuestion,
  missionBoard,
} from '@/lib/campaign/encounter/missionBoard';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';

import { useMissionMap } from '../useMissionMap';

jest.mock('@/lib/campaign/encounter/missionBoard', () => ({
  ...jest.requireActual<typeof import('@/lib/campaign/encounter/missionBoard')>(
    '@/lib/campaign/encounter/missionBoard',
  ),
  missionBoard: jest.fn(),
}));
const { missionBoard: real } = jest.requireActual<
  typeof import('@/lib/campaign/encounter/missionBoard')
>('@/lib/campaign/encounter/missionBoard');
const ask = jest.mocked(missionBoard);

let battle: IContractBattle;
beforeAll(async () => {
  battle = {
    id: 'scn-1',
    forceId: 'lance-1',
    role: CombatRole.PATROL,
    enemy: 'Kurita',
    scenarioType: 'probe',
    conditions: { weather: 'sandstorm' },
    strengthPercent: 100,
    offeredOn: '3025-01-03',
    dueOn: '3025-01-10',
    site: await galateaSite(),
  };
});

/** Answers the test gives by hand, in the order they were asked for. */
let waiting: {
  units: number;
  answer: () => Promise<void>;
  fail: () => Promise<void>;
}[];
beforeEach(() => {
  jest.useFakeTimers();
  waiting = [];
  ask.mockReset().mockImplementation(
    (...asked) =>
      new Promise((resolve, reject) => {
        waiting.push({
          units: asked[1],
          answer: async () => {
            const made = await real(...asked);
            await act(async () => resolve(made));
          },
          fail: () => act(async () => reject(new Error('broken'))),
        });
      }),
  );
});
afterEach(() => jest.useRealTimers());

const paint = () => act(() => jest.advanceTimersByTimeAsync(100));
const open = (units = 4, hidden = false) =>
  renderHook(
    (asked: { battle?: IContractBattle; units: number; hidden: boolean }) =>
      useMissionMap(asked.battle, asked.units, asked.hidden),
    { initialProps: { battle, units, hidden } as never },
  );
const radiusOf = ({ made }: ReturnType<typeof useMissionMap>) =>
  (made?.answer as IMissionBoard | undefined)?.board.radius;

it('makes nothing and waits for nothing without a site', async () => {
  const { result } = renderHook(() => useMissionMap(undefined, 4, false));
  await paint();
  expect(ask).not.toHaveBeenCalled();
  expect(result.current).toMatchObject({ drawing: false, made: undefined });
});

it('counts the last of three quick changes, whatever order the answers come in', async () => {
  const { result, rerender } = open(4);
  await paint();
  rerender({ battle, units: 12, hidden: false });
  await paint();
  rerender({ battle, units: 20, hidden: false });
  await paint();
  expect(waiting.map(({ units }) => units)).toEqual([4, 12, 20]);
  expect(result.current.drawing).toBe(true);
  expect(result.current.made).toBeUndefined();
  await waiting[2]!.answer();
  expect(radiusOf(result.current)).toBe(17);
  await waiting[0]!.answer();
  await waiting[1]!.answer();
  expect(result.current.drawing).toBe(false);
  expect(radiusOf(result.current)).toBe(17);
  expect(result.current.made?.question).toBe(mapQuestion(battle, 20, false));
  // What is shown is what is handed on.
  expect(result.current.shown).toBe(result.current.made?.answer);
});

it('makes no second map for a unit that changes no size', async () => {
  const { result, rerender } = open(4);
  await paint();
  await waiting[0]!.answer();
  const { made } = result.current;
  rerender({ battle: { ...battle }, units: 5, hidden: false });
  await paint();
  expect(result.current).toMatchObject({ drawing: false, change: undefined });
  expect(result.current.made).toBe(made);
  expect(ask).toHaveBeenCalledTimes(1);
});

describe('a changed picture', () => {
  const changed = async (next: {
    battle?: IContractBattle;
    units?: number;
    hidden?: boolean;
  }) => {
    const view = open(4);
    await paint();
    await waiting[0]!.answer();
    expect(view.result.current.change).toBeUndefined();
    view.rerender({ battle, units: 4, hidden: false, ...next });
    await paint();
    // The old map stays, dimmed, and is not handed to a launch.
    expect(view.result.current).toMatchObject({ drawing: true });
    expect(view.result.current.made).toBeUndefined();
    await waiting[1]!.answer();
    return view;
  };

  it('says why, the last reason only', async () => {
    const { result, rerender } = await changed({ units: 14 });
    expect(result.current.change).toBe(
      'The map is larger now: 14 units need more room.',
    );
    rerender({ battle, units: 14, hidden: true });
    await paint();
    await waiting[2]!.answer();
    expect(result.current.change).toBe(
      'The sides start farther apart now, so the map is another one.',
    );
    rerender({ battle, units: 4, hidden: true });
    await paint();
    await waiting[3]!.answer();
    expect(result.current.change).toBe(
      'The map is smaller now: 4 units need less room.',
    );
  });

  it('names another climate', async () => {
    const site = battle.site!;
    const { result } = await changed({
      battle: {
        ...battle,
        site: { ...site, profile: { ...site.profile, climate: 'scorched' } },
      },
    });
    expect(result.current.change).toBe('The climate is Scorched now.');
  });

  it('says nothing of the sort for another battle', async () => {
    const { result } = await changed({
      battle: { ...battle, site: { ...battle.site!, seed: 5 } },
      units: 14,
    });
    expect(result.current.change).toBeUndefined();
  });

  it('says it of a newer generator at once', async () => {
    const { result } = renderHook(() =>
      useMissionMap(
        { ...battle, site: { ...battle.site!, generatorVersion: 99 } },
        4,
        false,
      ),
    );
    await paint();
    await waiting[0]!.answer();
    expect(result.current.change).toMatch(/makes maps differently/);
  });
});

describe('a map that cannot be drawn', () => {
  it('hands the launch the usual ground and can be tried again', async () => {
    const { result } = open(4);
    await paint();
    await waiting[0]!.fail();
    expect(result.current).toMatchObject({
      drawing: false,
      broke: true,
      shown: undefined,
      made: {
        question: mapQuestion(battle, 4, false),
        answer: {
          failed:
            'The map of this site could not be drawn. The battle is on Rough ground instead.',
        },
      },
    });
    act(() => result.current.retry());
    expect(result.current.drawing).toBe(true);
    await paint();
    await waiting[1]!.answer();
    expect(result.current).toMatchObject({ drawing: false, broke: false });
    expect(radiusOf(result.current)).toBe(8);
  });

  it('is given up when no answer comes', async () => {
    const { result } = open(4);
    await act(() => jest.advanceTimersByTimeAsync(60_000));
    expect(result.current).toMatchObject({ drawing: false, broke: true });
  });
});
