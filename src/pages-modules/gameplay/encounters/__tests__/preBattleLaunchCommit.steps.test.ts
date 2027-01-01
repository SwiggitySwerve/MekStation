/** The order of a launch, and what a retry or a second call may repeat. */
import type { IGameSession } from '@/types/gameplay';

import '@/lib/p2p/localBattleHost';
import { publishCombatOutcome } from '@/engine/combatOutcomeBus';
import { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';
import {
  type BattleMode,
  createBattleLaunchCommit,
} from '@/pages-modules/gameplay/encounters/preBattleLaunchCommit';
import {
  completeEncounterSession,
  linkEncounterSession,
} from '@/services/encounter/encounterLifecycleClient';
import { recordCampaignBattleUnitManifest } from '@/stores/campaign/campaignBattleUnitManifests';

jest.mock('@/services/encounter/encounterLifecycleClient', () => ({
  linkEncounterSession: jest.fn(),
  completeEncounterSession: jest.fn(),
}));
jest.mock('@/engine/InteractiveSession.persistence', () => ({
  persistInteractiveLaunchRecoveryLog: jest.fn(),
}));
jest.mock('@/stores/campaign/campaignBattleUnitManifests', () => ({
  recordCampaignBattleUnitManifest: jest.fn(),
}));
jest.mock('@/engine/combatOutcomeBus', () => ({
  ...jest.requireActual<object>('@/engine/combatOutcomeBus'),
  publishCombatOutcome: jest.fn(),
}));
jest.mock('@/lib/battle-session/outcome/combatOutcome', () => ({
  deriveCombatOutcome: () => ({ matchId: 'match' }),
}));

const session = {
  id: 'match',
  units: [],
  currentState: {},
} as unknown as IGameSession;
const campaign = { campaignId: 'campaign', scenarioId: 'scenario' };

let done: string[] = [];
const activated = jest.fn();
const navigate = jest.fn();

/** A visit that lasts, or one that is over. */
const visit = (over = false) =>
  over ? AbortSignal.abort() : new AbortController().signal;

/** Notes each effect when it is asked for; `failing` ones are refused once. */
function launch(mode: BattleMode, linkage?: typeof campaign, failing?: string) {
  let fails = failing;
  const effect = (name: string) => async () => {
    done.push(name);
    if (fails !== name) return;
    fails = undefined;
    throw new Error(`${name} failed`);
  };
  jest.mocked(linkEncounterSession).mockImplementation(effect('link'));
  jest.mocked(completeEncounterSession).mockImplementation(effect('complete'));
  jest
    .mocked(persistInteractiveLaunchRecoveryLog)
    .mockImplementation(effect('store') as never);
  navigate.mockImplementation(effect('open'));
  const resume = createBattleLaunchCommit(
    session,
    mode,
    linkage,
    { unitManifest: {}, assignedCatalogUnits: {} } as never,
    activated,
    navigate,
  );
  return (asked = visit()) => resume(asked);
}

beforeEach(() => {
  done = [];
  activated.mockReset().mockImplementation(() => done.push('show'));
  jest.mocked(recordCampaignBattleUnitManifest).mockReset();
  jest
    .mocked(publishCombatOutcome)
    .mockReset()
    .mockImplementation(() => {
      done.push('publish');
      return true;
    });
});

const CAMPAIGN_AUTO = [
  'store',
  'link',
  'complete',
  'publish',
  'show',
  'open',
] as const;

describe('the steps of a launch', () => {
  it.each([
    ['interactive', undefined, ['store', 'link', 'show', 'open']],
    ['spectator', undefined, ['store', 'link', 'show', 'open']],
    ['auto', undefined, ['store', 'link', 'complete', 'show', 'open']],
    ['interactive', campaign, ['link', 'store', 'show', 'open']],
    ['spectator', campaign, ['link', 'store', 'show', 'open']],
    ['auto', campaign, CAMPAIGN_AUTO],
  ] as const)('%s, linked to %o', async (mode, linkage, order) => {
    await launch(mode, linkage)();
    expect(done).toEqual(order);
    expect(activated).toHaveBeenCalledWith(mode === 'auto' && !!linkage);
  });

  it.each(['link', 'store', 'complete', 'open'] as const)(
    'goes on from a failed %s, without what came before it',
    async (failing) => {
      const resume = launch('auto', campaign, failing);
      await expect(resume()).rejects.toThrow(`${failing} failed`);
      const at = CAMPAIGN_AUTO.indexOf(failing);
      expect(done).toEqual(CAMPAIGN_AUTO.slice(0, at + 1));

      done = [];
      await resume();
      expect(done).toEqual(CAMPAIGN_AUTO.slice(at));
    },
  );

  it('only opens the page again once it has finished', async () => {
    const resume = launch('auto', campaign);
    await resume();
    done = [];
    await resume();
    expect(done).toEqual(['open']);
  });

  it('lets a second call join the one that is running', async () => {
    const resume = launch('auto', campaign);
    await Promise.all([resume(), resume()]);
    expect(done).toEqual(CAMPAIGN_AUTO);
  });

  it.each([
    ['ends', false, true, CAMPAIGN_AUTO.slice(0, 4)],
    ['replaces one that ended', true, false, CAMPAIGN_AUTO],
  ] as const)(
    'opens the page only for the newest visit, which %s',
    async (_how, first, second, order) => {
      const resume = launch('auto', campaign);
      const opened = await Promise.all([
        resume(visit(first)),
        resume(visit(second)),
      ]);
      expect(opened).toEqual([!second, !second]);
      expect(done).toEqual(order);
    },
  );

  it('shows on a later visit, with its result, what an ended one stored', async () => {
    const resume = launch('auto', campaign);
    await expect(resume(visit(true))).resolves.toBe(false);
    expect(done).toEqual(['store', 'link', 'complete', 'publish']);
    done = [];
    await expect(resume()).resolves.toBe(true);
    expect(done).toEqual(['show', 'open']);
    expect(activated.mock.calls).toEqual([[true]]);
  });

  it('fails both calls together, and a later one goes on', async () => {
    const resume = launch('auto', campaign, 'complete');
    const both = await Promise.allSettled([resume(), resume()]);
    expect(both.map(({ status }) => status)).toEqual(['rejected', 'rejected']);
    expect(done).toEqual(['store', 'link', 'complete']);
    await resume();
    expect(done.slice(3)).toEqual(['complete', 'publish', 'show', 'open']);
  });
});
