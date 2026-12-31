/**
 * Encounter Quick Resolve is a forecast of the battle the pre-battle
 * launch would fight: the same reviewed campaign rules, scenario flags,
 * map, linkage and roster revision. Anything the launch would refuse,
 * the forecast refuses instead of simulating defaults.
 */

import { act, renderHook } from '@testing-library/react';

import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IEncounter } from '@/types/encounter';
import type { IGameSession } from '@/types/gameplay';

import { GameEngine } from '@/engine/GameEngine';
import { coopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import { fetchAssignedDesign } from '@/lib/campaign/fetchAssignedDesign';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { runBatch } from '@/simulation/QuickResolveService';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
} from '@/types/encounter';
import {
  ForcePosition,
  ForceStatus,
  ForceType,
  type IForce,
} from '@/types/force';
import { DEFAULT_HOUSE_RULES } from '@/types/gameplay/HouseRules';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';
import {
  createEncounterGrid,
  createGridFromTerrainPreset,
} from '@/utils/gameplay/sessionTerrain';

import atlas from '../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { usePreparedQuickSimBattle } from '../quickSimPage.helpers';
import { useQuickResolveEncounterPrep } from '../useQuickResolveEncounterPrep';

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getIndex: async () => [],
    getById: jest.fn(async (id: string) =>
      id === 'atlas-as7-d' ? { ...atlas, id } : null,
    ),
  }),
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: jest.fn(), getVersion: jest.fn() },
}));
jest.mock('@/lib/campaign/fetchAssignedDesign', () => ({
  fetchAssignedDesign: jest.fn(),
}));

const CAMPAIGN = 'campaign-forecast';
const DESIGN = 'custom-forecast-atlas';
const ENCOUNTER = 'enc-forecast';
const SELECTION = {
  baseId: 'mekstation',
  baseVersion: 1,
  overrides: { rangedPenaltyPerWound: 0, hullDownCover: 'stack' },
  revision: 4,
} as const;
const RECORDED = reviewHouseRules(SELECTION).recorded;

function revision(leftArm: number) {
  return {
    ...atlas,
    id: DESIGN,
    armor: {
      ...atlas.armor,
      allocation: { ...atlas.armor.allocation, LEFT_ARM: leftArm },
    },
  };
}

function force(
  id: string,
  unitId: string,
  link?: { rosterUnitId: string; campaignId?: string },
): IForce {
  return {
    id,
    name: id,
    forceType: ForceType.Lance,
    status: ForceStatus.Active,
    childIds: [],
    assignments: [
      {
        id: `${id}-1`,
        pilotId: null,
        unitId,
        position: ForcePosition.Member,
        slot: 1,
        ...(link ?? {}),
      },
    ],
    stats: {
      totalBV: 0,
      totalTonnage: 0,
      assignedPilots: 0,
      assignedUnits: 1,
      emptySlots: 3,
      averageSkill: { gunnery: 4, piloting: 5 },
    },
    createdAt: '2026-12-14T00:00:00.000Z',
    updatedAt: '2026-12-14T00:00:00.000Z',
  };
}

function encounter(overrides: Partial<IEncounter> = {}): IEncounter {
  return {
    id: ENCOUNTER,
    name: 'Forecast',
    status: EncounterStatus.Ready,
    playerForce: {
      forceId: 'player',
      forceName: 'player',
      totalBV: 1897,
      unitCount: 1,
    },
    opponentForce: {
      forceId: 'opfor',
      forceName: 'opfor',
      totalBV: 1897,
      unitCount: 1,
    },
    mapConfig: {
      radius: 5,
      terrain: TerrainPreset.HeavyWoods,
      playerDeploymentZone: 'south',
      opponentDeploymentZone: 'north',
    },
    victoryConditions: [{ type: VictoryConditionType.TurnLimit, turnLimit: 1 }],
    optionalRules: ['tacops_grappling'],
    createdAt: '2026-12-14T00:00:00.000Z',
    updatedAt: '2026-12-14T00:00:00.000Z',
    ...overrides,
  };
}

const campaignEncounter = (overrides: Partial<IEncounter> = {}) =>
  encounter({
    campaignMeta: {
      campaignId: CAMPAIGN,
      contractId: 'contract-1',
      scenarioId: 'scn-1',
    },
    ...overrides,
  });

const rosterUnit = (unitRef = DESIGN) =>
  ({
    unitId: 'roster-v1',
    unitRef,
    unitSource: 'custom',
    sourceVersion: 1,
    unitName: 'Pinned Atlas',
    chassisVariant: 'Atlas',
    readiness: 'Ready',
  }) as IRosterUnitProjection;

function loadCampaign(unitRef = DESIGN): void {
  useCampaignStore().setState({
    campaign: { ...buildPopulatedCampaign(), id: CAMPAIGN },
  });
  useCampaignRosterStore.setState({
    campaignId: CAMPAIGN,
    units: [rosterUnit(unitRef)],
  });
}

const linkedPlayer = (campaignId = CAMPAIGN) =>
  force('player', DESIGN, { rosterUnitId: 'roster-v1', campaignId });
const opfor = () => force('opfor', 'atlas-as7-d');

type Rules = { status: number; body: unknown } | 'pending';
let rules: Rules;
const fetchMock = jest.fn(async (url: string) => {
  if (!url.startsWith(`/api/encounters/${ENCOUNTER}/battle-rules`))
    throw new Error(`unexpected fetch ${url}`);
  if (rules === 'pending') return new Promise<never>(() => undefined);
  const { status, body } = rules;
  return { ok: status < 400, status, json: async () => body };
});

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

interface IProps {
  encounter: IEncounter;
  playerForce: IForce | undefined;
  opponentForce: IForce | undefined;
  routeCampaignId?: string | null;
}

function detailHook(initial: IProps) {
  const showToast = jest.fn();
  const onInvalidate = jest.fn();
  const hook = renderHook(
    (props: IProps) =>
      useQuickResolveEncounterPrep({
        ...props,
        pilots: [],
        showToast,
        onInvalidate,
      }),
    { initialProps: initial },
  );
  return { ...hook, showToast, onInvalidate };
}

function simHook(initial: IProps) {
  const showToast = jest.fn();
  const hook = renderHook(
    (props: IProps) =>
      usePreparedQuickSimBattle({
        ...props,
        isInitialized: true,
        pilots: [],
        showToast,
      }),
    { initialProps: initial },
  );
  return { ...hook, showToast };
}

async function simulatedSession(
  battle: Parameters<typeof runBatch>[0],
): Promise<IGameSession> {
  const sessions: IGameSession[] = [];
  const original = GameEngine.prototype.runToCompletion;
  const spy = jest
    .spyOn(GameEngine.prototype, 'runToCompletion')
    .mockImplementation(function (this: GameEngine, ...args) {
      const session = original.apply(this, args);
      sessions.push(session);
      return session;
    });
  try {
    const result = await runBatch(battle, { runs: 1, baseSeed: 11 });
    expect(result).toMatchObject({ totalRuns: 1, erroredRuns: 0 });
  } finally {
    spy.mockRestore();
  }
  expect(sessions).toHaveLength(1);
  return sessions[0];
}

const errorToast = (message: string | RegExp) =>
  expect.objectContaining({
    variant: 'error',
    message:
      typeof message === 'string' ? message : expect.stringMatching(message),
  });

beforeEach(() => {
  rules = {
    status: 200,
    body: {
      campaignId: CAMPAIGN,
      encounterId: ENCOUNTER,
      selection: SELECTION,
    },
  };
  fetchMock.mockClear();
  global.fetch = fetchMock as unknown as typeof fetch;
  jest
    .mocked(fetchAssignedDesign)
    .mockReset()
    .mockResolvedValue({ kind: 'unbound' });
  jest
    .mocked(customUnitApiService.getById)
    .mockReset()
    .mockImplementation(async () => revision(30) as never);
  jest
    .mocked(customUnitApiService.getVersion)
    .mockReset()
    .mockImplementation(async (_id, version) =>
      version === 1 ? ({ version, data: revision(34) } as never) : null,
    );
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
});

describe('encounter Quick Resolve forecast — campaign encounters', () => {
  it('forecasts with the reviewed non-default rules, scenario flags, map and assigned revision', async () => {
    loadCampaign();
    const hook = detailHook({
      encounter: campaignEncounter(),
      playerForce: linkedPlayer(),
      opponentForce: opfor(),
    });
    await settle();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/encounters/${ENCOUNTER}/battle-rules?campaignId=${CAMPAIGN}`,
      expect.anything(),
    );

    await act(async () => hook.result.current.openQuickResolveModal());

    expect(hook.showToast).not.toHaveBeenCalled();
    const battle = hook.result.current.battle;
    expect(battle).not.toBeNull();
    expect(hook.result.current.showQuickResolveModal).toBe(true);
    expect(battle!.engineConfig).toMatchObject({
      houseRules: RECORDED,
      mapRadius: 5,
      turnLimit: 1,
      victoryConditions: ['turn_limit:1'],
      optionalRules: ['tacops_grappling'],
    });
    expect(battle!.engineConfig!.grid).toEqual(
      createGridFromTerrainPreset(5, TerrainPreset.HeavyWoods),
    );
    // The saved choice is frozen when the forecast is prepared.
    expect(Object.isFrozen(battle!.engineConfig!.houseRules)).toBe(true);
    expect(Object.isFrozen(battle!.engineConfig!.houseRules!.values)).toBe(
      true,
    );
    // The roster-linked slot fights as its assigned revision, not the
    // library's latest save, and the campaign's design reader was asked.
    expect(fetchAssignedDesign).toHaveBeenCalledWith(
      CAMPAIGN,
      expect.objectContaining({ unitId: 'roster-v1', unitRef: DESIGN }),
    );
    expect(battle!.playerUnits[0].armor.left_arm).toBe(34);

    const session = await simulatedSession(battle!);
    expect(RECORDED.values).not.toEqual(DEFAULT_HOUSE_RULES);
    expect(session.config.houseRules).toEqual(RECORDED);
    expect(session.currentState.rangedRules).toEqual({
      rangedPenaltyPerWound: 0,
      hullDownCover: 'stack',
    });
    expect(session.config.optionalRules).toEqual(['tacops_grappling']);
    expect(session.config.mapRadius).toBe(5);
    // A forecast is not a launch: no campaign linkage is stamped.
    expect(session.config.campaignId).toBeNull();
    expect(session.config.encounterId).toBeNull();
  });

  it('forecasts on the encounter’s loaded board', async () => {
    loadCampaign();
    const encounter = campaignEncounter();
    const board = {
      name: 'Ridge',
      radius: 5,
      width: 11,
      height: 11,
      hexesOutside: 30,
      hexes: [
        {
          coordinate: { q: 0, r: 0 },
          elevation: 3,
          features: [{ type: TerrainType.Rough, level: 2 }],
        },
      ],
      leftOut: [],
      simplified: [],
    };
    const hook = detailHook({
      encounter: {
        ...encounter,
        mapConfig: { ...encounter.mapConfig, board },
      },
      playerForce: linkedPlayer(),
      opponentForce: opfor(),
    });
    await settle();

    await act(async () => hook.result.current.openQuickResolveModal());

    expect(hook.result.current.battle!.engineConfig!.grid).toEqual(
      createEncounterGrid({ radius: 5, board }),
    );
  });

  it('ignores the hidden information the player would fight with', async () => {
    loadCampaign();
    const plain = campaignEncounter();
    const hook = detailHook({
      encounter: {
        ...plain,
        mapConfig: { ...plain.mapConfig, hiddenInformation: 'contact' },
      },
      playerForce: linkedPlayer(),
      opponentForce: opfor(),
    });
    await settle();
    await act(async () => hook.result.current.openQuickResolveModal());

    const session = await simulatedSession(hook.result.current.battle!);
    expect(session.config.fogOfWar).toBeUndefined();
    expect(session.config.deployRow).toBeUndefined();
  });

  it('refuses a unit whose pilot is another since the battle was prepared', async () => {
    loadCampaign();
    useCampaignRosterStore.setState({
      units: [{ ...rosterUnit(), pilotId: 'new-pilot' }],
    });
    const hook = detailHook({
      encounter: campaignEncounter(),
      playerForce: linkedPlayer(),
      opponentForce: opfor(),
    });
    await settle();
    await act(async () => hook.result.current.openQuickResolveModal());
    expect(hook.showToast).toHaveBeenCalledWith(
      errorToast(/^Pinned Atlas or its pilot changed since this battle/),
    );
    expect(hook.result.current.battle).toBeNull();
  });

  it('refuses when the roster assignment drifted from the force slot', async () => {
    loadCampaign('some-other-design');
    const hook = detailHook({
      encounter: campaignEncounter(),
      playerForce: linkedPlayer(),
      opponentForce: opfor(),
    });
    await settle();
    await act(async () => hook.result.current.openQuickResolveModal());

    expect(hook.showToast).toHaveBeenCalledWith(
      errorToast(/Roster unit 'roster-v1' is assigned 'some-other-design'/),
    );
    expect(hook.result.current.battle).toBeNull();
    expect(hook.result.current.showQuickResolveModal).toBe(false);
    expect(customUnitApiService.getById).not.toHaveBeenCalled();
  });

  it('refuses a roster-linked slot when another campaign is loaded', async () => {
    loadCampaign();
    useCampaignStore().setState({
      campaign: { ...buildPopulatedCampaign(), id: 'another-campaign' },
    });
    const hook = detailHook({
      encounter: campaignEncounter(),
      playerForce: linkedPlayer(),
      opponentForce: opfor(),
    });
    await settle();
    await act(async () => hook.result.current.openQuickResolveModal());

    expect(hook.showToast).toHaveBeenCalledWith(
      errorToast(/linked campaign roster is not loaded/),
    );
    expect(hook.result.current.battle).toBeNull();
  });

  it('refuses forces assigned from a different campaign', async () => {
    loadCampaign();
    const hook = detailHook({
      encounter: campaignEncounter(),
      playerForce: linkedPlayer('other-campaign'),
      opponentForce: opfor(),
    });
    await settle();
    await act(async () => hook.result.current.openQuickResolveModal());

    expect(hook.showToast).toHaveBeenCalledWith(
      errorToast(/belong to different campaigns/),
    );
    expect(hook.result.current.battle).toBeNull();
    expect(fetchAssignedDesign).not.toHaveBeenCalled();
    expect(customUnitApiService.getById).not.toHaveBeenCalled();
  });

  it('refuses when the saved battle rules cannot be verified', async () => {
    loadCampaign();
    rules = {
      status: 409,
      body: { error: 'Cannot verify the campaign battle rules.' },
    };
    const hook = detailHook({
      encounter: campaignEncounter(),
      playerForce: linkedPlayer(),
      opponentForce: opfor(),
    });
    await settle();
    await act(async () => hook.result.current.openQuickResolveModal());

    expect(hook.showToast).toHaveBeenCalledWith(
      errorToast('Cannot verify the campaign battle rules.'),
    );
    expect(hook.result.current.battle).toBeNull();
    expect(fetchAssignedDesign).not.toHaveBeenCalled();
  });

  it('refuses a review that answers for another encounter', async () => {
    loadCampaign();
    rules = {
      status: 200,
      body: {
        campaignId: CAMPAIGN,
        encounterId: 'enc-other',
        selection: SELECTION,
      },
    };
    const hook = detailHook({
      encounter: campaignEncounter(),
      playerForce: linkedPlayer(),
      opponentForce: opfor(),
    });
    await settle();
    await act(async () => hook.result.current.openQuickResolveModal());

    expect(hook.result.current.battle).toBeNull();
    expect(hook.showToast).toHaveBeenCalledWith(errorToast(/battle rules/i));
    expect(fetchAssignedDesign).not.toHaveBeenCalled();
  });

  it('refuses while the battle rules are still loading', async () => {
    loadCampaign();
    rules = 'pending';
    const hook = detailHook({
      encounter: campaignEncounter(),
      playerForce: linkedPlayer(),
      opponentForce: opfor(),
    });
    await settle();
    await act(async () => hook.result.current.openQuickResolveModal());

    expect(hook.result.current.battle).toBeNull();
    expect(hook.showToast).toHaveBeenCalledWith(errorToast(/battle rules/i));
    expect(fetchAssignedDesign).not.toHaveBeenCalled();
  });

  it('refuses a hosted co-op mission', async () => {
    loadCampaign();
    const hook = detailHook({
      encounter: campaignEncounter({
        gameSessionId: coopMissionMatchId(CAMPAIGN, 'session', 'mission'),
      }),
      playerForce: linkedPlayer(),
      opponentForce: opfor(),
    });
    await settle();
    await act(async () => hook.result.current.openQuickResolveModal());

    expect(hook.showToast).toHaveBeenCalledWith(errorToast(/campaign host/));
    expect(hook.result.current.battle).toBeNull();
    expect(fetchAssignedDesign).not.toHaveBeenCalled();
  });

  it('drops a prepared forecast when the force or roster selection changes', async () => {
    loadCampaign();
    const initial = {
      encounter: campaignEncounter(),
      playerForce: linkedPlayer(),
      opponentForce: opfor(),
    };
    const hook = detailHook(initial);
    await settle();
    await act(async () => hook.result.current.openQuickResolveModal());
    expect(hook.result.current.battle).not.toBeNull();

    // Same props: still current.
    hook.rerender({ ...initial });
    expect(hook.result.current.battle).not.toBeNull();

    // The roster reassigns the unit after the forecast was prepared.
    act(() => {
      useCampaignRosterStore.setState({ units: [rosterUnit('moved')] });
    });
    expect(hook.result.current.battle).toBeNull();
    expect(hook.result.current.showQuickResolveModal).toBe(false);
    expect(hook.onInvalidate).toHaveBeenCalled();

    // Re-preparing against the drifted roster refuses.
    await act(async () => hook.result.current.openQuickResolveModal());
    expect(hook.result.current.battle).toBeNull();
    expect(hook.showToast).toHaveBeenCalledWith(
      errorToast(/is assigned 'moved'/),
    );
  });

  it('refuses when the selection changes while the forecast is being prepared', async () => {
    loadCampaign();
    let release: (value: { kind: 'unbound' }) => void = () => undefined;
    jest.mocked(fetchAssignedDesign).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const initial = {
      encounter: campaignEncounter(),
      playerForce: linkedPlayer(),
      opponentForce: opfor(),
    };
    const hook = detailHook(initial);
    await settle();
    let opening: Promise<void> = Promise.resolve();
    act(() => {
      opening = hook.result.current.openQuickResolveModal();
    });
    await settle();
    hook.rerender({ ...initial, opponentForce: force('opfor', 'atlas-as7-d') });
    await act(async () => {
      release({ kind: 'unbound' });
      await opening;
    });

    expect(hook.result.current.battle).toBeNull();
    expect(hook.result.current.showQuickResolveModal).toBe(false);
    expect(hook.showToast).toHaveBeenCalledWith(errorToast(/changed/));
  });
});

describe('encounter Quick Resolve forecast — standalone encounters', () => {
  it('still forecasts with standalone rules and the encounter scenario', async () => {
    const hook = detailHook({
      encounter: encounter(),
      playerForce: force('player', 'atlas-as7-d'),
      opponentForce: opfor(),
    });
    await settle();
    await act(async () => hook.result.current.openQuickResolveModal());

    expect(fetchMock).not.toHaveBeenCalled();
    expect(fetchAssignedDesign).not.toHaveBeenCalled();
    expect(hook.showToast).not.toHaveBeenCalled();
    const battle = hook.result.current.battle!;
    expect(battle.engineConfig).toMatchObject({
      mapRadius: 5,
      turnLimit: 1,
      victoryConditions: ['turn_limit:1'],
      optionalRules: ['tacops_grappling'],
    });
    expect(battle.engineConfig).not.toHaveProperty('houseRules');

    const session = await simulatedSession(battle);
    expect(session.currentState.rangedRules).toEqual(DEFAULT_HOUSE_RULES);
    expect(session.config.houseRules?.sourceRevision).toBe(0);
  });

  it('adopts the route campaign for an unlinked encounter only through its reviewed rules', async () => {
    loadCampaign();
    const hook = detailHook({
      encounter: encounter(),
      playerForce: linkedPlayer(),
      opponentForce: opfor(),
      routeCampaignId: CAMPAIGN,
    });
    await settle();
    await act(async () => hook.result.current.openQuickResolveModal());
    expect(hook.result.current.battle?.engineConfig?.houseRules).toEqual(
      RECORDED,
    );
  });
});

describe('leaving while a forecast is being prepared', () => {
  const linked = (): IProps => ({
    encounter: campaignEncounter(),
    playerForce: linkedPlayer(),
    opponentForce: opfor(),
  });
  const standalone = (): IProps => ({
    encounter: encounter({ id: 'enc-next' }),
    playerForce: force('player', 'atlas-as7-d'),
    opponentForce: opfor(),
  });
  type Hook = Pick<ReturnType<typeof detailHook>, 'rerender' | 'unmount'>;
  const LEAVING: Record<string, (hook: Hook, initial: IProps) => void> = {
    'closes the page': (hook) => hook.unmount(),
    'opens another encounter': (hook) => hook.rerender(standalone()),
    'opens another encounter and comes back': (hook, initial) => {
      hook.rerender(standalone());
      hook.rerender(initial);
    },
  };
  const ways = Object.keys(LEAVING);
  const { loadCampaign: usual } = useCampaignPersistenceStore.getState();
  const read = jest.fn(async () => false);

  beforeEach(() => {
    read.mockClear();
    useCampaignPersistenceStore.setState({ loadCampaign: read });
  });
  afterEach(() =>
    useCampaignPersistenceStore.setState({ loadCampaign: usual }),
  );

  /** The player's own campaign is open, not the one of the encounter. */
  function openOwnCampaign(): void {
    loadCampaign();
    useCampaignStore().setState({
      campaign: { ...buildPopulatedCampaign(), id: 'own-campaign' },
    });
  }

  it.each([detailHook, simHook])(
    'opens the campaign of the battle for a player who stays (%#)',
    async (render) => {
      openOwnCampaign();
      const hook = render(linked());
      await settle();
      if ('openQuickResolveModal' in hook.result.current) {
        const { openQuickResolveModal } = hook.result.current;
        await act(async () => openQuickResolveModal());
      }
      expect(read).toHaveBeenCalledWith(CAMPAIGN);
      expect(hook.showToast).toHaveBeenCalledTimes(1);
    },
  );

  it.each(ways)(
    'opens no campaign and says nothing when the player %s before the code is there',
    async (way) => {
      openOwnCampaign();
      const initial = linked();
      const hook = detailHook(initial);
      await settle();
      let opening!: Promise<void>;
      act(() => {
        opening = hook.result.current.openQuickResolveModal();
      });
      LEAVING[way](hook, initial);
      await act(async () => opening);

      expect(read).not.toHaveBeenCalled();
      expect(useCampaignStore().getState().campaign?.id).toBe('own-campaign');
      expect(hook.showToast).not.toHaveBeenCalled();
      if (way !== 'closes the page')
        expect(hook.result.current.isPreparingBattle).toBe(false);
    },
  );

  it('opens no campaign for a selection that changed before the code is there', async () => {
    openOwnCampaign();
    const initial = linked();
    const hook = detailHook(initial);
    await settle();
    let opening!: Promise<void>;
    act(() => {
      opening = hook.result.current.openQuickResolveModal();
    });
    hook.rerender({ ...initial, opponentForce: opfor() });
    await act(async () => opening);
    expect(read).not.toHaveBeenCalled();
    expect(hook.showToast).toHaveBeenCalledWith(errorToast(/changed/));
  });

  it.each(
    ways.flatMap((way) => [
      [way, 'arrives'],
      [way, 'fails'],
    ]),
  )(
    'shows nothing when the player %s and the forecast then %s',
    async (way, end) => {
      loadCampaign();
      const design = Promise.withResolvers<{ kind: 'unbound' }>();
      jest
        .mocked(fetchAssignedDesign)
        .mockImplementationOnce(() => design.promise);
      const initial = linked();
      const hook = detailHook(initial);
      await settle();
      let opening!: Promise<void>;
      act(() => {
        opening = hook.result.current.openQuickResolveModal();
      });
      await settle();
      expect(fetchAssignedDesign).toHaveBeenCalledTimes(1);
      expect(hook.result.current.isPreparingBattle).toBe(true);
      LEAVING[way](hook, initial);
      // The abandoned design may never answer. The next visit can start now.
      if (way !== 'closes the page')
        expect(hook.result.current.isPreparingBattle).toBe(false);
      if (end === 'arrives') design.resolve({ kind: 'unbound' });
      else design.reject(new Error('No answer'));
      await act(async () => opening);

      expect(hook.showToast).not.toHaveBeenCalled();
      expect(hook.result.current.battle).toBeNull();
      expect(hook.result.current.showQuickResolveModal).toBe(false);
      if (way === 'closes the page') return;
      expect(hook.result.current.isPreparingBattle).toBe(false);

      // Quick Resolve works again on the encounter that is open now.
      await settle();
      await act(async () => hook.result.current.openQuickResolveModal());
      expect(hook.showToast).not.toHaveBeenCalled();
      expect(hook.result.current.showQuickResolveModal).toBe(true);
    },
  );

  it('keeps a new forecast busy when an old one finishes after returning to the encounter', async () => {
    loadCampaign();
    const first = Promise.withResolvers<{ kind: 'unbound' }>();
    const second = Promise.withResolvers<{ kind: 'unbound' }>();
    jest
      .mocked(fetchAssignedDesign)
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);
    const initial = linked();
    const hook = detailHook(initial);
    const start = async () => {
      await settle();
      let opening!: Promise<void>;
      act(() => {
        opening = hook.result.current.openQuickResolveModal();
      });
      await settle();
      expect(hook.result.current.isPreparingBattle).toBe(true);
      return { opening };
    };

    const old = await start();
    hook.rerender(standalone());
    hook.rerender(initial);
    const current = await start();
    expect(fetchAssignedDesign).toHaveBeenCalledTimes(2);
    first.resolve({ kind: 'unbound' });
    await act(async () => old.opening);
    expect(hook.result.current.isPreparingBattle).toBe(true);
    expect(hook.result.current.showQuickResolveModal).toBe(false);
    expect(hook.showToast).not.toHaveBeenCalled();

    second.resolve({ kind: 'unbound' });
    await act(async () => current.opening);
    expect(hook.result.current.isPreparingBattle).toBe(false);
    expect(hook.result.current.showQuickResolveModal).toBe(true);
  });

  it('keeps the forecast asked for last when an earlier one answers after it', async () => {
    loadCampaign();
    const design = Promise.withResolvers<{ kind: 'unbound' }>();
    jest
      .mocked(fetchAssignedDesign)
      .mockImplementationOnce(() => design.promise);
    const hook = detailHook(linked());
    await settle();
    let first!: Promise<void>;
    act(() => {
      first = hook.result.current.openQuickResolveModal();
    });
    await settle();
    await act(async () => hook.result.current.openQuickResolveModal());
    const { battle } = hook.result.current;
    expect(battle).not.toBeNull();
    design.resolve({ kind: 'unbound' });
    await act(async () => first);
    expect(hook.result.current.battle).toBe(battle);
    expect(hook.result.current.showQuickResolveModal).toBe(true);
    expect(hook.showToast).not.toHaveBeenCalled();
  });

  it('opens no campaign from a Quick Sim page that closed', async () => {
    openOwnCampaign();
    const initial = linked();
    const hook = simHook({ ...initial, playerForce: undefined });
    await settle();
    // The page starts to prepare as soon as the force is there.
    hook.rerender(initial);
    expect(hook.result.current.isPreparing).toBe(true);
    hook.unmount();
    await settle();
    expect(read).not.toHaveBeenCalled();
    expect(hook.showToast).not.toHaveBeenCalled();
  });

  it('prepares the Quick Sim of the encounter the player came back to', async () => {
    loadCampaign();
    const initial = linked();
    const hook = simHook(initial);
    await settle();
    hook.rerender(standalone());
    hook.rerender(initial);
    await settle();
    expect(hook.showToast).not.toHaveBeenCalled();
    expect(hook.result.current.isPreparing).toBe(false);
    expect(hook.result.current.battle?.engineConfig?.houseRules).toEqual(
      RECORDED,
    );
  });
});

describe('full Quick Sim page forecast', () => {
  it('prepares the same reviewed campaign forecast', async () => {
    loadCampaign();
    const hook = simHook({
      encounter: campaignEncounter(),
      playerForce: linkedPlayer(),
      opponentForce: opfor(),
    });
    await settle();
    expect(hook.showToast).not.toHaveBeenCalled();
    expect(hook.result.current.battle?.engineConfig).toMatchObject({
      houseRules: RECORDED,
      mapRadius: 5,
      optionalRules: ['tacops_grappling'],
    });
    expect(hook.result.current.battle?.playerUnits[0].armor.left_arm).toBe(34);
  });

  it('refuses assignment drift instead of simulating the library save', async () => {
    loadCampaign('some-other-design');
    const hook = simHook({
      encounter: campaignEncounter(),
      playerForce: linkedPlayer(),
      opponentForce: opfor(),
    });
    await settle();
    expect(hook.result.current.battle).toBeNull();
    expect(hook.showToast).toHaveBeenCalledWith(
      errorToast(/is assigned 'some-other-design'/),
    );
  });
});
