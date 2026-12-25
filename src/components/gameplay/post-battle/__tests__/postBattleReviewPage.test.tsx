/**
 * Post-Battle Review Page wiring test
 *
 * Asserts the page-level wiring between the "Return to Campaign" CTA on
 * `PostBattleReviewScreen` and `useCampaignStore.markBattleReviewed` —
 * the implementation that closes `add-post-battle-review-ui` § 8.3.
 */

import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import React from 'react';

import { withIdentityManifest } from '@/lib/campaign/__tests__/identityBattleUnitManifest';
import { newContractRules } from '@/lib/campaign/contracts/contractCompletion';
import { rememberSeats } from '@/lib/campaign/personnel/knownSeats';
import * as battleHelpers from '@/lib/campaign/processors/postBattleProcessor.helpers';
import { applySalvage } from '@/lib/campaign/processors/salvageProcessor';
import PostBattleReviewPage from '@/pages/gameplay/games/[id]/review';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract, type IContract } from '@/types/campaign/Mission';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
  type ICombatOutcome,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { type IPilot, PilotStatus, PilotType } from '@/types/pilot';

jest.mock('@/lib/campaign/maxState/readUnitDesign', () => ({
  readUnitDesign: jest.fn(async () => ({
    chassis: 'Locust',
    variant: 'LCT-1V',
    tonnage: 20,
  })),
}));

jest.mock('@/lib/campaign/processors/postBattleProcessor.helpers', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/campaign/processors/postBattleProcessor.helpers')
  >('@/lib/campaign/processors/postBattleProcessor.helpers');
  return { ...actual, applyUnitDelta: jest.fn(actual.applyUnitDelta) };
});

const routerPush = jest.fn();

jest.mock('next/router', () => ({
  useRouter: () => ({
    query: { id: 'match-001' },
    push: (...args: unknown[]) => routerPush(...args),
  }),
}));

function makeOutcome(): ICombatOutcome {
  return withIdentityManifest({
    version: COMBAT_OUTCOME_VERSION,
    matchId: 'match-001',
    contractId: null,
    scenarioId: null,
    endReason: CombatEndReason.ObjectiveMet,
    capturedAt: '2026-04-25T00:00:00.000Z',
    report: {
      version: 1,
      matchId: 'match-001',
      winner: GameSide.Player,
      reason: 'objective',
      turnCount: 1,
      units: [],
      mvpUnitId: null,
      log: [],
    },
    unitDeltas: [
      {
        unitId: 'unit-1',
        side: GameSide.Player,
        destroyed: false,
        finalStatus: UnitFinalStatus.Intact,
        armorRemaining: {},
        internalsRemaining: {},
        destroyedLocations: [],
        destroyedComponents: [],
        heatEnd: 0,
        ammoRemaining: {},
        pilotState: {
          conscious: true,
          wounds: 0,
          killed: false,
          finalStatus: PilotFinalStatus.Active,
        },
      },
    ],
  });
}

// Each row is a new page: a save the last one started is not its own.
beforeEach(() => useCampaignPersistenceStore.getState().reset());

describe('PostBattleReviewPage — Return to Campaign CTA', () => {
  afterEach(() => jest.restoreAllMocks());
  beforeEach(() => {
    localStorage.clear();
    resetCampaignStore();
    routerPush.mockReset();
  });

  it('does not apply a stale review outcome already recorded in the store ledger', () => {
    const store = useCampaignStore();
    store.getState().createCampaign('Review', 'mercenary');
    store.getState().enqueueOutcome(makeOutcome());
    store.setState({ processedBattleIds: ['match-001'] });
    render(<PostBattleReviewPage />);
    fireEvent.click(screen.getByTestId('apply-outcome-cta'));
    expect(store.getState().campaign?.unitCombatStates).toEqual({});
  });

  it('T3: shows a per-unit failure, keeps the outcome queued and offers the retry', () => {
    const store = useCampaignStore();
    store.getState().createCampaign('Review Failure', 'mercenary');
    store.getState().enqueueOutcome(makeOutcome());
    render(<PostBattleReviewPage />);
    // Armed after the first render, whose preview runs the same planner.
    jest.spyOn(battleHelpers, 'applyUnitDelta').mockImplementationOnce(() => {
      throw new Error('unit data unavailable');
    });
    fireEvent.click(screen.getByTestId('apply-outcome-cta'));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'unit unit-1: unit data unavailable',
    );
    expect(routerPush).not.toHaveBeenCalled();
    expect(store.getState().processedBattleIds).not.toContain('match-001');
    expect(store.getState().reviewReady('match-001')).toBe(true);
    expect(screen.getByTestId('retry-application-cta')).toBeInTheDocument();
  });

  it('names the employer’s units lost on a contract that keeps a score', () => {
    const outcome = makeOutcome();
    const [own] = outcome.unitDeltas;
    const store = useCampaignStore();
    store.getState().createCampaign('Review', 'mercenary');
    const open = (rules: Partial<IContract>) => {
      const contract = createContract({
        id: 'contract-1',
        name: 'Garrison',
        employerId: 'Davion',
        targetId: 'Liao',
        status: MissionStatus.ACTIVE,
      });
      store.getState().updateCampaign({
        missions: new Map([[contract.id, { ...contract, ...rules }]]),
      });
      const { unmount } = render(<PostBattleReviewPage />);
      const row = screen.queryByTestId('contract-allies-lost')?.textContent;
      unmount();
      return row;
    };
    store.getState().enqueueOutcome({
      ...outcome,
      contractId: 'contract-1',
      unitDeltas: [
        own,
        {
          ...own,
          unitId: 'ally-1',
          unitRef: 'griffin-grf-1n',
          playedBy: 'computer',
          destroyed: true,
          finalStatus: UnitFinalStatus.Destroyed,
        },
      ],
    });
    expect(
      open(
        newContractRules({
          startDate: '3025-01-01T00:00:00.000Z',
          endDate: '3025-04-01T00:00:00.000Z',
        }),
      ),
    ).toContain('griffin-grf-1nContract score −1');
    expect(open({})).toBeUndefined();
  });

  it('marks the battle reviewed and drains the pending queue when no campaign is loaded', () => {
    const store = useCampaignStore();
    store.getState().enqueueOutcome(makeOutcome());
    expect(store.getState().reviewReady('match-001')).toBe(true);

    render(<PostBattleReviewPage />);

    fireEvent.click(screen.getByTestId('apply-outcome-cta'));

    expect(store.getState().reviewReady('match-001')).toBe(false);
    expect(store.getState().reviewedBattleIds['match-001']).toBeDefined();
    expect(store.getState().getPendingOutcomeCount()).toBe(0);
  });
});

describe('PostBattleReviewPage — Apply before the pilot vault loaded (review F1)', () => {
  const PILOT = 'unit-1';
  const realFetch = global.fetch;
  let requests: string[];

  const vaultPilot: IPilot = {
    id: PILOT,
    name: 'Review Pilot',
    type: PilotType.Persistent,
    status: PilotStatus.Active,
    skills: { gunnery: 4, piloting: 5 },
    wounds: 0,
    abilities: [],
    awards: [],
    battleRecords: [],
    createdAt: '3025-01-01T00:00:00Z',
    updatedAt: '3025-01-01T00:00:00Z',
  };

  /** The pilot API: the list GET answers `listStatus`; award saves succeed. */
  function mockPilotApi(listStatus: number): void {
    global.fetch = jest.fn((url: unknown, init?: { method?: string }) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (String(url).startsWith('/api/pilots')) {
        requests.push(`${method} ${String(url)}`);
      }
      const body =
        String(url) === '/api/pilots'
          ? { pilots: [vaultPilot], count: 1 }
          : { success: true };
      const status = String(url) === '/api/pilots' ? listStatus : 200;
      return Promise.resolve({
        ok: status < 400,
        status,
        statusText: status < 400 ? 'OK' : 'Internal Server Error',
        json: () => Promise.resolve(body),
      } as Response);
    }) as unknown as typeof fetch;
  }

  /** A campaign whose roster holds the vault pilot, on a fresh page. */
  function seedUnloadedVault(listStatus: number) {
    const store = useCampaignStore();
    store.getState().createCampaign('Review Vault', 'mercenary');
    const roster = useCampaignRosterStore.getState();
    roster.initRoster(store.getState().campaign!.id);
    roster.addPilot({
      pilotId: PILOT,
      pilotName: 'Review Pilot',
      status: CampaignPilotStatus.Active,
      wounds: 0,
      recoveryTime: 0,
      xp: 0,
      campaignXpEarned: 0,
      campaignKills: 0,
      campaignMissions: 0,
      hireDate: new Date('3020-01-01T00:00:00Z'),
      primaryRole: CampaignPersonnelRole.PILOT,
      rankIndex: 0,
    });
    usePilotStore.setState({ pilots: [], error: null });
    mockPilotApi(listStatus);
    store.getState().enqueueOutcome(makeOutcome());
    return store;
  }

  const missions = (): number =>
    useCampaignRosterStore.getState().pilots[0].campaignMissions;
  const records = (): readonly string[] =>
    (
      usePilotStore.getState().pilots.find((p) => p.id === PILOT)
        ?.battleRecords ?? []
    ).map((r) => r.matchId);

  beforeEach(() => {
    localStorage.clear();
    resetCampaignStore();
    routerPush.mockReset();
    requests = [];
  });
  afterEach(() => {
    global.fetch = realFetch;
    jest.restoreAllMocks();
    useCampaignRosterStore.setState({
      campaignId: null,
      units: [],
      pilots: [],
    });
    usePilotStore.setState({ pilots: [], error: null, vaultLoaded: false });
  });

  it('names the pilot from the campaign roster', () => {
    seedUnloadedVault(200);
    render(<PostBattleReviewPage />);
    expect(screen.getByTestId('pilot-row-unit-1')).toHaveTextContent(
      'Review Pilot',
    );
  });

  it('names the rest of the crew from the campaign roster', () => {
    const store = seedUnloadedVault(200);
    const limits = {
      unitId: 'unit-1',
      maxArmorPerLocation: {},
      maxStructurePerLocation: {},
      maxAmmoPerBin: {},
      crewRole: CampaignPersonnelRole.PILOT,
    };
    void store
      .getState()
      .updateCampaign({ unitMaxStates: { 'unit-1': limits } });
    const { pilots } = useCampaignRosterStore.getState();
    useCampaignRosterStore.setState({
      pilots: [
        ...pilots,
        { ...pilots[0], pilotId: 'gunner', pilotName: 'Review Gunner' },
      ],
      units: [
        {
          unitId: 'unit-1',
          unitName: 'Vedette',
          chassisVariant: 'Vedette',
          readiness: 'Ready',
          pilotId: PILOT,
          crewIds: ['gunner'],
        },
      ],
    });
    render(<PostBattleReviewPage />);
    const crewmate = screen.getByTestId('pilot-row-unit-1-1');
    expect(crewmate).toHaveTextContent('Review GunnerCrew · Vedette');
    // An older save's Tripod, whose design is read after the page is drawn.
    act(() => rememberSeats(limits, { mechCrew: 'SUPERHEAVY_TRIPOD' }));
    expect(crewmate).toHaveTextContent('Review GunnerGunner · Vedette');
  });

  it('lists a damaged unit under its own name, with its pilot below', () => {
    const store = seedUnloadedVault(200);
    useCampaignRosterStore.setState({
      units: [
        {
          unitId: 'unit-1',
          unitName: 'Vedette',
          chassisVariant: 'Vedette',
          readiness: 'Ready',
          pilotId: PILOT,
        },
      ],
    });
    const outcome = makeOutcome();
    store.setState({
      pendingBattleOutcomes: [
        {
          ...outcome,
          unitDeltas: outcome.unitDeltas.map((delta) => ({
            ...delta,
            finalStatus: UnitFinalStatus.Damaged,
          })),
        },
      ],
    });
    render(<PostBattleReviewPage />);
    expect(screen.getByTestId('casualty-row-unit-1')).toHaveTextContent(
      /^VedetteReview Pilot/,
    );
  });

  it('previews kill XP from the kills on the campaign roster', () => {
    const store = seedUnloadedVault(200);
    const { campaign } = store.getState();
    store.getState().updateCampaign({
      options: {
        ...campaign!.options,
        scenarioXP: 0,
        killsForXP: 4,
        killXPAward: 7,
      },
    });
    const outcome = makeOutcome();
    const unit = {
      unitId: 'unit-1',
      side: GameSide.Player,
      designation: 'Unit 1',
      damageDealt: 0,
      damageReceived: 0,
      kills: 1,
      heatProblems: 0,
      physicalAttacks: 0,
      xpPending: true as const,
    };
    store.setState({
      pendingBattleOutcomes: [
        { ...outcome, report: { ...outcome.report, units: [unit] } },
      ],
    });
    useCampaignRosterStore
      .getState()
      .applyPilotPatches(new Map([[PILOT, { campaignKills: 3 }]]));
    render(<PostBattleReviewPage />);
    expect(screen.getByTestId('pilot-row-unit-1')).toHaveTextContent(
      'XP Gain: +7',
    );
  });

  it('loads the vault, then applies: the roster and the record each move by one, and the record is saved', async () => {
    seedUnloadedVault(200);
    render(<PostBattleReviewPage />);

    fireEvent.click(screen.getByTestId('apply-outcome-cta'));

    await waitFor(() => expect(routerPush).toHaveBeenCalled());
    expect(missions()).toBe(1);
    expect(records()).toEqual(['match-001']);
    expect(requests).toEqual(['GET /api/pilots', `PUT /api/pilots/${PILOT}`]);
  });

  it('a failed vault load applies nothing: the error shows, the outcome stays queued', async () => {
    const store = seedUnloadedVault(500);
    render(<PostBattleReviewPage />);

    fireEvent.click(screen.getByTestId('apply-outcome-cta'));

    expect(await screen.findByRole('alert')).toHaveTextContent(/pilot vault/i);
    expect(routerPush).not.toHaveBeenCalled();
    expect(missions()).toBe(0);
    expect(records()).toEqual([]);
    expect(store.getState().reviewReady('match-001')).toBe(true);
    expect(requests).toEqual(['GET /api/pilots']);
  });

  it('Retry with the vault still unloaded waits for the load, then applies and navigates (2.3.85 DN1)', async () => {
    seedUnloadedVault(500);
    render(<PostBattleReviewPage />);
    fireEvent.click(screen.getByTestId('apply-outcome-cta'));
    const retry = await screen.findByTestId('retry-application-cta');
    expect(usePilotStore.getState().vaultLoaded).toBe(false);

    // The pilot API is back: the retry has to load the vault (async) first.
    mockPilotApi(200);
    fireEvent.click(retry);
    expect(retry).toHaveTextContent('Trying Again…');

    await waitFor(() =>
      expect(routerPush).toHaveBeenCalledWith(
        expect.stringContaining('pendingBattle=match-001'),
      ),
    );
    expect(screen.queryByText('Trying Again…')).not.toBeInTheDocument();
    expect(missions()).toBe(1);
    expect(records()).toEqual(['match-001']);
    expect(requests).toEqual([
      'GET /api/pilots',
      'GET /api/pilots',
      `PUT /api/pilots/${PILOT}`,
      // What the battle earned goes to the pilot's record.
      'POST /api/pilots/campaign-roster',
    ]);
  });
});

describe('PostBattleReviewPage — salvage and repairs before the day advances', () => {
  beforeEach(() => {
    localStorage.clear();
    resetCampaignStore();
    routerPush.mockReset();
  });

  /** A contract battle that damages the player's unit and wrecks an enemy. */
  function seedBattle() {
    const store = useCampaignStore();
    store.getState().createCampaign('Review Preview', 'mercenary');
    const contract = createContract({
      id: 'contract-1',
      name: 'Garrison',
      employerId: 'davion',
      targetId: 'liao',
      status: MissionStatus.ACTIVE,
      salvageRights: 'Integrated',
    });
    store.getState().updateCampaign({
      missions: new Map([[contract.id, contract]]),
      unitMaxStates: {
        'unit-1': {
          unitId: 'unit-1',
          maxArmorPerLocation: { CT: 30 },
          maxStructurePerLocation: { CT: 16 },
          maxAmmoPerBin: {},
        },
      },
    });
    const base = makeOutcome();
    store.getState().enqueueOutcome({
      ...base,
      contractId: contract.id,
      unitDeltas: [
        {
          ...base.unitDeltas[0],
          finalStatus: UnitFinalStatus.Damaged,
          armorRemaining: { CT: 10 },
          internalsRemaining: { CT: 16 },
        },
        {
          ...base.unitDeltas[0],
          unitId: 'enemy-1',
          unitRef: 'locust-lct-1v',
          side: GameSide.Opponent,
          destroyed: true,
          finalStatus: UnitFinalStatus.Destroyed,
        },
      ],
    });
    return store;
  }

  it('shows the salvage and repair work of the waiting battle and changes nothing', async () => {
    const store = seedBattle();
    const before = store.getState().campaign;

    render(<PostBattleReviewPage />);

    expect(
      await screen.findByTestId('salvage-candidate-enemy-1'),
    ).toHaveTextContent('Locust LCT-1V');
    expect(screen.getByTestId('repair-ticket-count')).toHaveTextContent('1');
    expect(screen.getByTestId('repair-total-hours')).toHaveTextContent('2');
    expect(screen.getByTestId('settlement-preview-note')).toHaveTextContent(
      'This is a preview',
    );
    expect(store.getState().campaign).toBe(before);
    expect(store.getState().reviewReady('match-001')).toBe(true);
  });

  // The badge shows what applying leaves the contract at.
  it.each([
    ['a turn-limit end', 1, CombatEndReason.TurnLimit, 'Partial Success'],
    ['a staged contract', 2, CombatEndReason.Destruction, 'In Progress'],
  ])('shows the contract status after %s', (_, rules, endReason, label) => {
    const store = seedBattle();
    const contract = store.getState().campaign!.missions.get('contract-1')!;
    store.getState().updateCampaign({
      missions: new Map([
        [
          contract.id,
          {
            ...contract,
            lifecycleRulesVersion: rules,
            lifecycle: {
              termDays: 90,
              results: [],
              installments: { paidThrough: 0, creditedCents: 0 },
            },
          },
        ],
      ]),
    });
    const queued = store.getState().pendingBattleOutcomes[0];
    store.setState({ pendingBattleOutcomes: [{ ...queued, endReason }] });

    render(<PostBattleReviewPage />);

    expect(screen.getByTestId('contract-status')).toHaveTextContent(label);
  });

  it('shows the recorded report instead of a preview', () => {
    const store = seedBattle();
    store.getState().updateCampaign({
      salvageReports: {
        'match-001': {
          matchId: 'match-001',
          contractId: 'contract-1',
          candidates: [],
          totalValueEmployer: 0,
          totalValueMercenary: 0,
          hostileTerritoryPenalty: 1,
        },
      },
    });

    render(<PostBattleReviewPage />);

    expect(screen.getByTestId('salvage-empty')).toHaveTextContent(
      'No salvage recovered from this battle.',
    );
    expect(screen.getByTestId('repair-empty')).toHaveTextContent(
      'This battle opens no repair jobs.',
    );
    expect(
      screen.queryByTestId('settlement-preview-note'),
    ).not.toBeInTheDocument();
  });

  it('shows the salvage a battle left, once the campaign has it', () => {
    const store = seedBattle();
    const [outcome] = store.getState().pendingBattleOutcomes;
    const { campaign } = applySalvage(outcome, store.getState().campaign!);
    store.getState().updateCampaign(campaign);

    render(<PostBattleReviewPage />);

    expect(screen.getByTestId('salvage-candidate-enemy-1')).toBeInTheDocument();
    expect(
      screen.queryByTestId('settlement-preview-note'),
    ).not.toBeInTheDocument();
  });

  it('counts the damage another waiting battle did to the same unit', () => {
    const store = seedBattle();
    const [queued] = store.getState().pendingBattleOutcomes;
    store.getState().enqueueOutcome({
      ...queued,
      matchId: 'match-002',
      unitDeltas: [{ ...queued.unitDeltas[0], internalsRemaining: { CT: 6 } }],
    });

    render(<PostBattleReviewPage />);

    expect(screen.getByTestId('repair-ticket-count')).toHaveTextContent('2');
  });

  it('opens a battle again after it was applied, with nothing left to apply', async () => {
    const store = seedBattle();
    const first = render(<PostBattleReviewPage />);
    fireEvent.click(screen.getByTestId('apply-outcome-cta'));
    await waitFor(() => expect(routerPush).toHaveBeenCalled());
    first.unmount();
    expect(store.getState().pendingBattleOutcomes).toEqual([]);
    const settled = store.getState().campaign;

    render(<PostBattleReviewPage />);

    expect(
      await screen.findByTestId('salvage-candidate-enemy-1'),
    ).toHaveTextContent('Locust LCT-1V');
    expect(screen.getByTestId('repair-ticket-count')).toHaveTextContent('1');
    expect(screen.getByTestId('apply-outcome-cta')).toBeDisabled();
    expect(
      screen.getByText('This outcome is already part of the campaign.'),
    ).toBeInTheDocument();
    expect(store.getState().campaign).toBe(settled);
  });

  it('tells a co-op guest that the host decides, and writes no vault record', async () => {
    const store = seedBattle();
    // A guest mirror cannot save, so put it in the store without saving.
    store.setState({
      campaign: {
        ...store.getState().campaign!,
        coopSession: createGuestCoopSession('host-match', 'ROOM'),
      },
    });

    render(<PostBattleReviewPage />);

    expect(
      await screen.findByTestId('salvage-candidate-enemy-1'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('settlement-preview-note')).toHaveTextContent(
      "the host's campaign decides",
    );
    expect(usePilotStore.getState().pilots).toEqual([]);
  });
});

describe('PostBattleReviewPage — while the browser storage is full', () => {
  let saveDown: boolean;
  let record: { version: number; body: Record<string, unknown> } | null;

  beforeEach(() => {
    localStorage.clear();
    useCampaignPersistenceStore.getState().reset();
    resetCampaignStore();
    routerPush.mockReset();
    saveDown = false;
    record = null;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const answer = (status: number, body: unknown) =>
        ({
          ok: status < 300,
          status,
          json: async () => JSON.parse(JSON.stringify(body)),
        }) as Response;
      if (!String(url).startsWith('/api/campaigns/')) return answer(404, {});
      if (saveDown) throw new TypeError('network down');
      if (init?.method !== 'PUT')
        return record ? answer(200, record) : answer(404, {});
      const { envelope } = JSON.parse(String(init.body));
      record = { ...envelope, version: (record?.version ?? 0) + 1 };
      return answer(200, record);
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    useCampaignPersistenceStore.getState().reset();
  });

  const fillStorage = (): jest.SpyInstance =>
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('exceeded the quota', 'QuotaExceededError');
    });

  async function savedCampaignWithResult() {
    const store = useCampaignStore();
    store.getState().createCampaign('Review Full', 'mercenary');
    store.getState().enqueueOutcome(makeOutcome());
    await useCampaignPersistenceStore.getState().saveCampaign();
    return store;
  }

  it('applies the outcome once the server has it', async () => {
    await savedCampaignWithResult();
    fillStorage();
    render(<PostBattleReviewPage />);

    fireEvent.click(screen.getByTestId('apply-outcome-cta'));

    await waitFor(() => expect(routerPush).toHaveBeenCalledTimes(1));
    expect(record?.body.processedBattleIds).toEqual(['match-001']);
  });

  it('says why nothing was applied and what to do, then applies it once', async () => {
    const store = await savedCampaignWithResult();
    const before = store.getState().campaign;
    const full = fillStorage();
    saveDown = true;
    render(<PostBattleReviewPage />);

    fireEvent.click(screen.getByTestId('apply-outcome-cta'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /outcome was not applied.*storage is full.*network down.*Nothing was changed.*make room/,
    );
    expect(routerPush).not.toHaveBeenCalled();
    expect(store.getState().campaign).toBe(before);
    expect(store.getState().reviewReady('match-001')).toBe(true);

    full.mockRestore();
    saveDown = false;
    fireEvent.click(screen.getByTestId('retry-application-cta'));
    await waitFor(() => expect(routerPush).toHaveBeenCalledTimes(1));
    expect(store.getState().processedBattleIds).toEqual(['match-001']);
  });

  it('asks the server for a result this browser does not have', async () => {
    await savedCampaignWithResult();
    // The browser's copy is from before the battle.
    const stored = JSON.parse(localStorage.getItem('campaign-store')!);
    stored.state.campaign.pendingBattleOutcomes = [];
    stored.state.cachedCampaignKey.revision -= 1;
    localStorage.setItem('campaign-store', JSON.stringify(stored));
    const kept = localStorage.getItem('campaign-store')!;
    useCampaignPersistenceStore.getState().reset();
    resetCampaignStore();
    localStorage.setItem('campaign-store', kept);
    useCampaignStore();
    fillStorage();

    render(<PostBattleReviewPage />);

    expect(await screen.findByTestId('apply-outcome-cta')).toBeEnabled();
  });
});
