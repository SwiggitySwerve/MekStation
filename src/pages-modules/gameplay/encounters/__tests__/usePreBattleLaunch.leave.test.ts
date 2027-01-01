import { act, renderHook } from '@testing-library/react';

import '@/lib/p2p/localBattleHost';
/** Leaving a launch, or turning to another encounter, and coming back. */
import type { IGameSession } from '@/types/gameplay';

import { publishCombatOutcome } from '@/engine/combatOutcomeBus';
import { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';
import { EncounterSessionRefused } from '@/services/encounter/EncounterLifecycle';
import {
  completeEncounterSession,
  linkEncounterSession,
} from '@/services/encounter/encounterLifecycleClient';

import type { BattleMode } from '../preBattleLaunchCommit';

import { prepareEncounterBattle } from '../prepareEncounterBattle';
import {
  usePreBattleLaunch,
  type ILaunchRetry,
  type IPreBattleLaunchOptions,
} from '../usePreBattleLaunch';

let mockBuilt = 0;
/** Every battle that is built has its own id: "a#1", then "a#2" or "b#2". */
const mockBattle = ({ encounterId }: { encounterId: string }) =>
  ({
    id: `${encounterId}#${++mockBuilt}`,
    units: [],
    currentState: {},
  }) as unknown as IGameSession;

jest.mock('../prepareEncounterBattle', () => ({
  prepareEncounterBattle: jest.fn(),
}));
jest.mock('@/lib/encounters/playRunsInWorker', () => ({
  playBattleInWorker: async (
    { linkage }: { linkage: { encounterId: string } },
    left: AbortSignal,
  ) => (left.aborted ? undefined : mockBattle(linkage)),
}));
jest.mock('@/engine/createLiveBattleEngine', () => ({
  createLiveBattleEngine: () => ({
    createInteractiveSession: (
      _player: unknown,
      _opponent: unknown,
      _units: unknown,
      linkage: { encounterId: string },
    ) => {
      const session = mockBattle(linkage);
      return { getSession: () => session };
    },
  }),
}));
jest.mock('@/engine/InteractiveSession.persistence', () => ({
  persistInteractiveLaunchRecoveryLog: jest.fn(),
}));
jest.mock('@/services/encounter/encounterLifecycleClient', () => ({
  linkEncounterSession: jest.fn(),
  completeEncounterSession: jest.fn(),
}));
jest.mock('@/engine/combatOutcomeBus', () => ({
  ...jest.requireActual<object>('@/engine/combatOutcomeBus'),
  publishCombatOutcome: jest.fn(),
}));
jest.mock('@/lib/battle-session/outcome/combatOutcome', () => ({
  deriveCombatOutcome: ({ id }: { id: string }) => ({ matchId: id }),
}));
jest.mock('@/stores/campaign/campaignBattleUnitManifests', () => ({
  recordCampaignBattleUnitManifest: jest.fn(),
}));
jest.mock('@/stores/campaign/campaignResultKeeping', () => ({
  whyResultHasNoPlace: async () => null,
  resultBeingSent: () => undefined,
}));

const MODES = ['interactive', 'spectator', 'auto'] as const;
const PLACES = ['campaign', 'standalone'] as const;
const CASES = PLACES.flatMap((place) =>
  MODES.map((mode) => [place, mode] as const),
);
type Place = (typeof PLACES)[number];

/** The writes of a launch, in order. */
const writesOf = (place: Place, mode: BattleMode, battle: string) => [
  ...(place === 'campaign' && mode !== 'auto'
    ? [`link ${battle}`, `store ${battle}`]
    : [`store ${battle}`, `link ${battle}`]),
  ...(mode === 'auto' ? [`complete ${battle}`] : []),
  ...(mode === 'auto' && place === 'campaign' ? [`publish ${battle}`] : []),
];

/** Every write and page change that was asked for, in order. */
let done: string[] = [];
/** What the next call of an effect waits for, by its name. */
let answers: Record<string, Promise<unknown> | undefined> = {};

async function effect(name: string, battle: string): Promise<void> {
  done.push(`${name} ${battle}`);
  const answer = answers[name];
  answers[name] = undefined;
  await answer;
}

/** Holds the next call of an effect until it is told how that ends. */
function hold(name: string) {
  const { promise, resolve, reject } = Promise.withResolvers<unknown>();
  answers[name] = promise;
  return { resolve: () => resolve(undefined), reject };
}
const lost = (name: string) => hold(name).reject(new Error(`${name} lost`));

beforeEach(() => {
  mockBuilt = 0;
  done = [];
  answers = {};
  jest.mocked(prepareEncounterBattle).mockReset();
  jest.mocked(prepareEncounterBattle).mockImplementation((async ({
    encounterId,
  }: {
    encounterId: string;
  }) => {
    await effect('prepare', encounterId);
    return { prepared: {}, engineConfig: {} };
  }) as never);
  jest
    .mocked(linkEncounterSession)
    .mockReset()
    .mockImplementation(({ id }) => effect('link', id));
  jest
    .mocked(completeEncounterSession)
    .mockReset()
    .mockImplementation(({ id }) => effect('complete', id));
  jest
    .mocked(persistInteractiveLaunchRecoveryLog)
    .mockReset()
    .mockImplementation(({ id }) => effect('store', id));
  jest
    .mocked(publishCombatOutcome)
    .mockReset()
    .mockImplementation(({ matchId }) => {
      done.push(`publish ${matchId}`);
      return true;
    });
});

/** The pre-battle page on encounter "a", while the battle "other" is live. */
function openPage(place: Place) {
  const page = {
    live: 'other',
    toasts: [] as string[],
    offered: null as ILaunchRetry | null,
    busy: false,
    reviews: 0,
  };
  const show = (session: IGameSession) => {
    page.live = session.id;
  };
  const push = async (href: string) => {
    const [, battle] = /games\/([^?]+)/.exec(href) ?? [];
    await effect('open', decodeURIComponent(battle));
    return true;
  };
  const optionsOf = (encounterId: string): IPreBattleLaunchOptions => ({
    playerForce: { id: 'player', assignments: [] } as never,
    opponentForce: { id: 'opponent', assignments: [] } as never,
    mapConfig: undefined,
    linkage: {
      encounterId,
      ...(place === 'campaign' && {
        campaignId: 'campaign',
        contractId: 'contract',
      }),
    },
    reviewedRules: {} as never,
    refreshReview: () => {
      page.reviews += 1;
    },
    onRetryChange: (retry) => {
      page.offered = retry;
    },
    pilots: [],
    router: { push } as never,
    setSession: show,
    setInteractiveSession: (session) => show(session.getSession()),
    setSpectatorMode: (session) => show(session.getSession()),
    setIsResolving: (busy) => {
      page.busy = busy;
    },
    showToast: ({ variant }) => {
      page.toasts.push(variant);
    },
  });
  const hook = renderHook(usePreBattleLaunch, { initialProps: optionsOf('a') });
  return Object.assign(page, {
    turnTo: (encounterId: string) => hook.rerender(optionsOf(encounterId)),
    close: hook.unmount,
    /** Runs the launch as far as it gets by itself. */
    launch: async (mode: BattleMode) => {
      let run: Promise<void> = Promise.resolve();
      await act(async () => {
        run = hook.result.current(mode);
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      return (answer: () => void = () => undefined) =>
        act(async () => {
          answer();
          await run;
        });
    },
  });
}
type Page = ReturnType<typeof openPage>;

const LEAVE = [
  ['closing the page', (page: Page) => page.close()],
  ['turning to another encounter', (page: Page) => page.turnTo('b')],
] as const;

const firstWrite = (place: Place, mode: BattleMode) =>
  place === 'campaign' && mode !== 'auto' ? 'link' : 'store';

describe.each(CASES)('a %s launch (%s)', (place, mode) => {
  it('is shown and opened once for a player who stays', async () => {
    const page = openPage(place);
    const link = hold('link');
    const finish = await page.launch(mode);
    expect(done).toContain('link a#1');
    expect(page.live).toBe('other');
    expect(page.busy).toBe(true);

    await finish(link.resolve);
    expect(done).toEqual([
      'prepare a',
      ...writesOf(place, mode, 'a#1'),
      'open a#1',
    ]);
    expect(page).toMatchObject({
      live: 'a#1',
      toasts: ['success'],
      offered: null,
      busy: false,
    });
  });

  it.each(LEAVE)('stores nothing after %s in time', async (_how, leave) => {
    const page = openPage(place);
    const prepare = hold('prepare');
    const finish = await page.launch(mode);
    leave(page);
    await finish(prepare.resolve);

    expect(done).toEqual(['prepare a']);
    expect(mockBuilt).toBe(0);
    expect(page).toMatchObject({ live: 'other', toasts: [], offered: null });
  });

  it.each(LEAVE)(
    'is stored whole and left alone after %s',
    async (_how, leave) => {
      const page = openPage(place);
      const write = hold(firstWrite(place, mode));
      const finish = await page.launch(mode);
      expect(done).toHaveLength(2);
      leave(page);
      await finish(write.resolve);

      expect(done).toEqual(['prepare a', ...writesOf(place, mode, 'a#1')]);
      expect(page).toMatchObject({ live: 'other', toasts: [] });
    },
  );

  it('opens the same battle, without new writes, for a player who returned', async () => {
    const page = openPage(place);
    const write = hold(firstWrite(place, mode));
    const finish = await page.launch(mode);
    page.turnTo('b');
    page.turnTo('a');
    await finish(write.resolve);
    // Coming back asks for nothing: the first visit is over.
    expect(page).toMatchObject({
      live: 'other',
      toasts: [],
      offered: { encounterId: 'a', mode },
      busy: false,
    });

    done = [];
    await (
      await page.launch(mode)
    )();
    expect(done).toEqual(['open a#1']);
    expect(page).toMatchObject({
      live: 'a#1',
      toasts: ['success'],
      offered: null,
    });
  });

  it('lets the other encounter start its own battle', async () => {
    const page = openPage(place);
    const write = hold(firstWrite(place, mode));
    const finish = await page.launch(mode);
    page.turnTo('b');
    await finish(write.resolve);
    expect(page.busy).toBe(false);

    done = [];
    await (
      await page.launch(mode)
    )();
    expect(done).toEqual([
      'prepare b',
      ...writesOf(place, mode, 'b#2'),
      'open b#2',
    ]);
    expect(page).toMatchObject({ live: 'b#2', offered: null });
  });

  it.each(LEAVE)(
    'says nothing of a page that did not open after %s',
    async (_how, leave) => {
      const page = openPage(place);
      const open = hold('open');
      const finish = await page.launch(mode);
      expect(page).toMatchObject({ live: 'a#1', toasts: ['success'] });
      leave(page);
      await finish(() => open.reject(new Error('Navigation cancelled')));
      expect(page.toasts).toEqual(['success']);
    },
  );
});

describe('a write that fails after the player left', () => {
  it.each(['link', 'store', 'complete'] as const)(
    'is not reported, and goes on from the %s on a later visit',
    async (failing) => {
      const page = openPage('campaign');
      const write = hold(failing);
      const finish = await page.launch('auto');
      page.turnTo('b');
      await finish(() => write.reject(new Error('Connection lost')));
      expect(page).toMatchObject({
        live: 'other',
        toasts: [],
        offered: { encounterId: 'a', mode: 'auto' },
      });

      page.turnTo('a');
      done = [];
      await (
        await page.launch('auto')
      )();
      const writes = writesOf('campaign', 'auto', 'a#1');
      expect(done).toEqual([
        ...writes.slice(writes.indexOf(`${failing} a#1`)),
        'open a#1',
      ]);
      expect(page).toMatchObject({ live: 'a#1', offered: null });
    },
  );

  it('is reported to a player who stayed', async () => {
    const page = openPage('campaign');
    lost('complete');
    await (
      await page.launch('auto')
    )();
    expect(page).toMatchObject({
      live: 'other',
      toasts: ['error'],
      offered: { encounterId: 'a', mode: 'auto' },
    });
  });
});

describe('a retry', () => {
  it('belongs to its own visit, not to the one that started the launch', async () => {
    const page = openPage('campaign');
    lost('complete');
    await (
      await page.launch('auto')
    )();
    page.toasts.length = 0;

    const complete = hold('complete');
    const finish = await page.launch('auto');
    page.turnTo('b');
    await finish(complete.resolve);
    expect(page).toMatchObject({
      live: 'other',
      toasts: [],
      offered: { encounterId: 'a', mode: 'auto' },
    });
    expect(done).not.toContain('open a#1');

    page.turnTo('a');
    await (
      await page.launch('auto')
    )();
    expect(done.filter((one) => one === 'publish a#1')).toHaveLength(1);
    expect(page).toMatchObject({ live: 'a#1', offered: null });
  });

  it.each([
    ['could not be prepared', 'prepare', () => new Error('No units')],
    ['was refused', 'link', () => new EncounterSessionRefused('Old rules')],
  ])(
    'is still there when another encounter %s meanwhile',
    async (_how, failing, failure) => {
      const page = openPage('standalone');
      const write = hold('store');
      const finish = await page.launch('auto');
      page.turnTo('b');
      await finish(write.resolve);

      hold(failing).reject(failure());
      await (
        await page.launch('interactive')
      )();
      expect(page.toasts).toEqual(['error']);
      expect(page.offered).toEqual({ encounterId: 'a', mode: 'auto' });

      page.turnTo('a');
      done = [];
      await (
        await page.launch('auto')
      )();
      expect(done).toEqual(['open a#1']);
    },
  );
});

describe('a launch the server refuses', () => {
  it.each([
    ['stayed', () => undefined, 1, ['error']],
    ['left', (page: Page) => page.turnTo('b'), 0, []],
  ] as const)(
    'is dropped when the player %s',
    async (_how, act_, reviews, toasts) => {
      const page = openPage('campaign');
      const link = hold('link');
      const finish = await page.launch('interactive');
      act_(page);
      await finish(() => link.reject(new EncounterSessionRefused('Old rules')));
      expect(done).toEqual(['prepare a', 'link a#1']);
      expect(page).toMatchObject({
        live: 'other',
        toasts,
        offered: null,
        reviews,
      });
    },
  );
});
