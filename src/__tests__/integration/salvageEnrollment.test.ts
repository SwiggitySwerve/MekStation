/** Real accept -> persistence -> PUT -> SQLite/journal regression seam. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ISalvageCandidate } from '@/types/campaign/Salvage';

import {
  bearerOf,
  callId,
  mintIdentity,
  replayed,
  useTempCampaignDatabase as registerTempCampaignDatabase,
} from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { selectSalvageBay } from '@/lib/campaign/bays/campaignBaySelectors';
import {
  storeCoopCampaignToken,
  readCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { aggregateSalvageCandidates } from '@/lib/campaign/salvage/salvageEngine';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
  type ICampaignHostRegistryEntry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { mapRawIndexEntry } from '@/services/units/unitIndexMapper';
import { setSalvageItemStatus } from '@/stores/campaign/campaignBayActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as getCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { send } from './campaignRouteFetch.test-helpers';

const REF = 'atlas-as7-d';
const UNIT = {
  id: REF,
  chassis: 'Atlas',
  variant: 'AS7-D',
  tonnage: 100,
};

function candidateForBattle(unitId = 'enemy-atlas'): ISalvageCandidate {
  return aggregateSalvageCandidates(
    {
      version: COMBAT_OUTCOME_VERSION,
      matchId: 'salvage-battle',
      contractId: null,
      scenarioId: null,
      endReason: CombatEndReason.Destruction,
      capturedAt: '2026-11-07T00:00:00Z',
      report: {
        version: 1,
        matchId: 'salvage-battle',
        winner: GameSide.Player,
        reason: 'destruction',
        turnCount: 1,
        units: [],
        mvpUnitId: null,
        log: [],
      },
      unitDeltas: [
        {
          unitId,
          unitRef: REF,
          side: GameSide.Opponent,
          destroyed: false,
          finalStatus: UnitFinalStatus.Crippled,
          armorRemaining: { CT: 3, LT: 0 },
          internalsRemaining: { CT: 7, LT: 0 },
          destroyedLocations: ['LT'],
          destroyedComponents: ['Medium Laser'],
          heatEnd: 8,
          ammoRemaining: { ac20: 2 },
          pilotState: {
            conscious: true,
            wounds: 0,
            killed: false,
            finalStatus: PilotFinalStatus.Active,
          },
        },
      ],
    },
    {
      lookup: () => ({
        designation: 'Atlas AS7-D',
        tonnage: 100,
        battleValue: 1000,
      }),
    },
  ).candidates[0];
}

registerTempCampaignDatabase('mekstation-salvage-enrollment-');
let statuses: number[];
/** Takes the place of the server for one kind of request; `ask` still reaches it. */
let answers: Partial<
  Record<string, (ask: () => Promise<Response>) => Promise<Response>>
>;
let lastAnswer: unknown;
let liveEntry: ICampaignHostRegistryEntry | undefined;
const originalFetch = global.fetch;

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  useCampaignPersistenceStore.getState().reset();
  statuses = [];
  answers = {};
  liveEntry = undefined;
  window.sessionStorage.clear();
  jest.spyOn(getCanonicalUnitService(), 'getIndex').mockResolvedValue([
    mapRawIndexEntry({
      id: UNIT.id,
      chassis: UNIT.chassis,
      model: UNIT.variant,
      tonnage: UNIT.tonnage,
      techBase: 'INNER_SPHERE',
      path: 'fixture.json',
    }),
  ]);
  global.fetch = jest.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (!url.startsWith('/api/campaigns/'))
        throw new Error(`Unexpected fetch ${url}`);
      // The route settles a failed save by its method and the ID in its headers.
      const ask = () => send(url, init);
      const response = await (answers[init?.method ?? 'GET']?.(ask) ?? ask());
      lastAnswer = await response.json();
      statuses.push(response.status);
      return response;
    },
  );
});

afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  global.fetch = originalFetch;
  _resetCampaignHostRegistry();
});

async function seed(coop = false): Promise<ICampaign> {
  const store = getCampaignStore();
  const campaignId = store
    .getState()
    .createCampaign('Salvage regression', 'mercenary');
  const base = store.getState().campaign!;
  const candidate = { ...candidateForBattle(), status: 'awarded' as const };
  const award = {
    side: 'mercenary' as const,
    candidates: [candidate],
    totalValue: candidate.recoveredValue,
    estimatedRepairCost: candidate.repairCostEstimate,
  };
  const root = base.forces.get(base.rootForceId)!;
  const campaign: ICampaign = {
    ...base,
    ...(coop ? { coopSession: createHostCoopSession('SALVAGE') } : {}),
    forces: new Map([[root.id, { ...root, unitIds: ['existing-unit'] }]]),
    salvageAllocations: {
      'salvage-battle': {
        pool: {
          battleId: 'salvage-battle',
          contractId: null,
          candidates: [candidate],
          totalEstimatedValue: candidate.recoveredValue,
          hostileTerritory: false,
        },
        mercenaryAward: award,
        employerAward: {
          side: 'employer',
          candidates: [],
          totalValue: 0,
          estimatedRepairCost: 0,
        },
        splitMethod: 'contract',
        processed: true,
      },
    },
  };
  store.getState().switchCampaign(campaign);
  useCampaignRosterStore.getState().initRoster(campaignId);
  useCampaignRosterStore.getState().addUnit({
    unitId: 'existing-unit',
    unitRef: REF,
    unitSource: 'canonical',
    unitName: 'Existing Atlas',
    chassisVariant: 'AS7-D',
    readiness: 'Ready',
  });
  expect(
    (await useCampaignPersistenceStore.getState().saveCampaign()).status,
  ).toBe('saved');
  if (coop) {
    const read = readCampaign(campaignId);
    if (read.kind !== 'ok') throw new Error(`Expected campaign: ${read.kind}`);
    const bearer = await bearerOf(await mintIdentity('salvage-host'));
    liveEntry = await getCampaignHostRegistry().register('salvage-host-match', {
      campaignId,
      hostPlayerId: bearer.playerId,
      roomCode: 'SALVAGE',
      state: authoritativeStateFromSerializedCampaign(read.record),
    });
    storeCoopCampaignToken({
      matchId: liveEntry.matchId,
      playerId: bearer.playerId,
      wireToken: bearer.wire,
      displayName: 'Salvage host',
    });
    store.getState().switchCampaign({
      ...campaign,
      coopSession: createHostCoopSession('SALVAGE', liveEntry.matchId),
    });
    expect(
      (await useCampaignPersistenceStore.getState().saveCampaign()).status,
    ).toBe('saved');
  }
  return campaign;
}

/** Drops the in-memory and local campaign stores, then loads the saved one. */
async function coldReload(campaignId: string): Promise<void> {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  useCampaignPersistenceStore.getState().reset();
  expect(
    await useCampaignPersistenceStore.getState().loadCampaign(campaignId),
  ).toBe(true);
}

it('accepts into a nonempty roster, saves through the live PUT route, and reloads recovered damage', async () => {
  const campaign = await seed();
  expect(useCampaignRosterStore.getState().units).toHaveLength(1);
  await setSalvageItemStatus('enemy-atlas', 'accepted');
  const saved = await useCampaignPersistenceStore.getState().saveCampaign();
  if (saved.status !== 'saved')
    throw new Error(
      `accept -> saveCampaign -> PUT: ${JSON.stringify(lastAnswer)}`,
    );
  expect(statuses.at(-1)).toBe(200);
  const projected = await replayed(campaign.id);
  expect(projected.rosterUnits['enemy-atlas']).toMatchObject({
    unitRef: REF,
    unitSource: 'canonical',
    status: 'damaged',
  });
  expect(projected.forceUnits?.[campaign.rootForceId]).toContain('enemy-atlas');
  await coldReload(campaign.id);
  expect(
    useCampaignRosterStore.getState().units.map((unit) => unit.unitId),
  ).toEqual(['existing-unit', 'enemy-atlas']);
  expect(
    getCampaignStore().getState().campaign?.unitCombatStates['enemy-atlas'],
  ).toEqual(candidateForBattle().recovery?.combatState);
});

it.each([false, true])(
  'keeps awarded salvage reviewable until acceptance and refuses decline after reload (co-op: %s)',
  async (coop) => {
    const campaign = await seed(coop);
    expect(
      selectSalvageBay(getCampaignStore().getState().campaign)[0].status,
    ).toBe('pending');
    expect(
      (await setSalvageItemStatus('enemy-atlas', 'accepted')).applied,
    ).toBe(true);
    expect(
      selectSalvageBay(getCampaignStore().getState().campaign)[0].status,
    ).toBe('accepted');
    await coldReload(campaign.id);
    const before = getCampaignStore().getState().campaign;
    const requests = statuses.length;
    expect(await setSalvageItemStatus('enemy-atlas', 'declined')).toMatchObject(
      { applied: false, reason: expect.any(String) },
    );
    expect(getCampaignStore().getState().campaign).toBe(before);
    expect(statuses).toHaveLength(requests);
    expect(selectSalvageBay(before)[0].status).toBe('accepted');
    expect(
      (await replayed(campaign.id)).forceUnits?.[campaign.rootForceId],
    ).toContain('enemy-atlas');
  },
);

it.each(['accepted', 'declined'] as const)(
  'refuses a guest %s decision without a save',
  async (decision) => {
    const campaign = await seed();
    getCampaignStore()
      .getState()
      .switchCampaign({
        ...campaign,
        coopSession: {
          mode: 'guest',
          roomCode: 'SALVAGE',
          hostMatchId: 'host-match',
        },
      });
    const before = getCampaignStore().getState().campaign;
    const requests = statuses.length;
    expect(await setSalvageItemStatus('enemy-atlas', decision)).toMatchObject({
      applied: false,
      reason: expect.any(String),
    });
    expect(getCampaignStore().getState().campaign).toBe(before);
    expect(statuses).toHaveLength(requests);
  },
);

it.each([false, true])(
  'co-op acceptance retains force membership (reload without child store: %s)',
  async (reload) => {
    const campaign = await seed(true);
    if (reload) {
      await coldReload(campaign.id);
      // Persisted-store rehydration can leave the child store unattached.
      getCampaignStore().setState({ forcesStore: null });
    }
    expect(
      useCampaignRosterStore.getState().units.map((unit) => unit.unitId),
    ).toEqual(['existing-unit']);
    await setSalvageItemStatus('enemy-atlas', 'accepted');
    expect(
      (await useCampaignPersistenceStore.getState().saveCampaign()).status,
    ).toBe('saved');
    const current = getCampaignStore().getState();
    expect(current.campaign?.forces.get(campaign.rootForceId)?.unitIds).toEqual(
      ['existing-unit', 'enemy-atlas'],
    );
    if (!reload)
      expect(
        current.forcesStore?.getState().getForce(campaign.rootForceId)?.unitIds,
      ).toEqual(['existing-unit', 'enemy-atlas']);
    expect(
      (await replayed(campaign.id)).forceUnits?.[campaign.rootForceId],
    ).toContain('enemy-atlas');
    expect(liveEntry?.host.getState().rosterUnits['enemy-atlas']).toMatchObject(
      { unitRef: REF },
    );
  },
);

it('accepting twice preserves one roster entry, one force membership, and recovered damage', async () => {
  const campaign = await seed();
  await Promise.all([
    setSalvageItemStatus('enemy-atlas', 'accepted'),
    setSalvageItemStatus('enemy-atlas', 'accepted'),
  ]);
  expect(
    useCampaignRosterStore
      .getState()
      .units.filter((unit) => unit.unitId === 'enemy-atlas'),
  ).toHaveLength(1);
  expect(
    getCampaignStore().getState().campaign?.forces.get(campaign.rootForceId)
      ?.unitIds,
  ).toEqual(['existing-unit', 'enemy-atlas']);
  expect(
    getCampaignStore().getState().campaign?.unitCombatStates['enemy-atlas'],
  ).toEqual(candidateForBattle().recovery?.combatState);
});

const failed = (status: number) =>
  ({ ok: false, status, json: async () => ({}) }) as Response;

/** Every place that says whether the salvaged unit has joined. */
function enrollment(campaign: ICampaign) {
  const stored = readCampaign(campaign.id);
  if (stored.kind !== 'ok') throw new Error(stored.kind);
  const { campaign: page, forcesStore } = getCampaignStore().getState();
  const cached = (name: string) =>
    JSON.parse(window.localStorage.getItem(name)!).state;
  const { campaign: copy, pendingTradeBase } = cached('campaign-store');
  const joined = (ids: readonly string[]) => ids.includes('enemy-atlas');
  const units = (list: readonly { unitId: string }[]) =>
    joined(list.map((unit) => unit.unitId));
  const root = campaign.rootForceId;
  const { body } = stored.record;
  return {
    page: [
      units(useCampaignRosterStore.getState().units),
      joined(page!.forces.get(root)!.unitIds),
      joined(forcesStore!.getState().getForce(root)!.unitIds),
      'enemy-atlas' in page!.unitCombatStates,
      selectSalvageBay(page)[0].status === 'accepted',
    ],
    cache: [
      units(cached('campaign-roster-store').units),
      'enemy-atlas' in copy.unitCombatStates,
    ],
    /** The browser copy waits for the server's word and is no cache hit. */
    provisional: pendingTradeBase !== undefined,
    server: [
      units(body.rosterProjection!.units),
      'enemy-atlas' in body.unitCombatStates,
    ],
    version: stored.record.version,
  };
}

const all = (is: boolean, version: number) => ({
  page: [is, is, is, is, is],
  cache: [is, is],
  provisional: false,
  server: [is, is],
  version,
});

describe.each([false, true])('a failed save (co-op: %s)', (coop) => {
  it('leaves no partial enrollment once the server rules the save out', async () => {
    const campaign = await seed(coop);
    const { version } = enrollment(campaign);
    let late!: () => Promise<Response>;
    answers.PUT = async (ask) => {
      late = ask;
      return failed(500);
    };
    const requests = statuses.length;
    expect(await setSalvageItemStatus('enemy-atlas', 'accepted')).toEqual({
      applied: false,
      reason: 'MekStation answered with error 500',
    });
    expect(statuses.slice(requests)).toEqual([500, 200]);
    expect(enrollment(campaign)).toEqual(all(false, version));
    // The save itself arrives after all, and is refused.
    expect((await late()).status).toBe(422);
    expect(enrollment(campaign)).toEqual(all(false, version));
    expect(
      (await replayed(campaign.id)).rosterUnits['enemy-atlas'],
    ).toBeUndefined();
    // Accepting it again enrolls it once.
    answers = {};
    expect(await setSalvageItemStatus('enemy-atlas', 'accepted')).toEqual({
      applied: true,
    });
    expect(enrollment(campaign)).toEqual(all(true, version + 1));
  });

  it('leaves no partial enrollment after a definite refusal', async () => {
    const campaign = await seed(coop);
    const { version } = enrollment(campaign);
    answers.PUT = async () => failed(400);
    const requests = statuses.length;
    expect(
      (await setSalvageItemStatus('enemy-atlas', 'accepted')).applied,
    ).toBe(false);
    // Nothing to settle: the server is not asked.
    expect(statuses.slice(requests)).toEqual([400]);
    expect(enrollment(campaign)).toEqual(all(false, version));
  });

  it('enrolls the unit once when the server had stored it before the error', async () => {
    const campaign = await seed(coop);
    const { version } = enrollment(campaign);
    let puts = 0;
    answers.PUT = async (ask) => {
      const answer = await ask();
      return ++puts === 1 ? failed(500) : answer;
    };
    expect(await setSalvageItemStatus('enemy-atlas', 'accepted')).toEqual({
      applied: true,
    });
    expect(enrollment(campaign)).toEqual(all(true, version + 1));
    await coldReload(campaign.id);
    expect(
      useCampaignRosterStore.getState().units.map((unit) => unit.unitId),
    ).toEqual(['existing-unit', 'enemy-atlas']);
  });

  it.each(['had stored it', 'gets it later', 'never got it'])(
    'keeps the whole enrollment while nobody can say that the server %s',
    async (what) => {
      const campaign = await seed(coop);
      const { version } = enrollment(campaign);
      let late!: () => Promise<Response>;
      answers.PUT = async (ask) => {
        late = ask;
        if (what === 'had stored it') expect((await ask()).status).toBe(200);
        return failed(500);
      };
      answers.PATCH = async () => failed(503);
      expect(await setSalvageItemStatus('enemy-atlas', 'accepted')).toEqual({
        applied: false,
        reason: expect.stringMatching(/may already have stored it/),
      });
      const stored = what === 'had stored it';
      expect(enrollment(campaign)).toEqual({
        ...all(true, stored ? version + 1 : version),
        provisional: true,
        server: [stored, stored],
      });
      if (what === 'gets it later') expect((await late()).status).toBe(200);
      // Save Now finds it stored, or stores it. It never joins twice.
      answers = {};
      expect(
        (await useCampaignPersistenceStore.getState().saveCampaign()).status,
      ).toBe('saved');
      expect(enrollment(campaign)).toEqual(all(true, version + 1));
    },
  );
});

it.each([false, true])(
  'a real stale-version conflict leaves no partial enrollment (co-op: %s)',
  async (coop) => {
    const campaign = await seed(coop);
    const read = readCampaign(campaign.id);
    if (read.kind !== 'ok') throw new Error('Campaign was not saved');
    const wire = liveEntry
      ? readCoopCampaignToken(liveEntry.matchId)?.wireToken
      : undefined;
    const changed = await callId(
      'PUT',
      campaign.id,
      {
        envelope: {
          ...read.record,
          body: { ...read.record.body, name: 'Changed elsewhere' },
        },
        baseVersion: read.record.version,
      },
      wire,
    );
    expect(changed.status).toBe(200);
    expect(await setSalvageItemStatus('enemy-atlas', 'accepted')).toMatchObject(
      { applied: false, reason: expect.any(String) },
    );
    expect(
      getCampaignStore().getState().campaign?.forces.get(campaign.rootForceId)
        ?.unitIds,
    ).toEqual(['existing-unit']);
    expect(
      useCampaignRosterStore.getState().units.map((unit) => unit.unitId),
    ).toEqual(['existing-unit']);
    expect(
      (await replayed(campaign.id)).rosterUnits['enemy-atlas'],
    ).toBeUndefined();
  },
);

it('a repeated acceptance never resets damage from a later battle', async () => {
  await seed();
  expect((await setSalvageItemStatus('enemy-atlas', 'accepted')).applied).toBe(
    true,
  );
  const campaign = getCampaignStore().getState().campaign!;
  const later = {
    ...campaign.unitCombatStates['enemy-atlas'],
    currentArmorPerLocation: { CT: 0, LT: 0 },
    lastCombatOutcomeId: 'later-battle',
  };
  getCampaignStore()
    .getState()
    .updateCampaign({
      unitCombatStates: { ...campaign.unitCombatStates, 'enemy-atlas': later },
    });
  expect((await setSalvageItemStatus('enemy-atlas', 'accepted')).applied).toBe(
    true,
  );
  expect(
    getCampaignStore().getState().campaign?.unitCombatStates['enemy-atlas'],
  ).toBe(later);
});

it('accepts successive units without losing the first enrollment or child-store synchronization', async () => {
  const campaign = await seed();
  const allocation = campaign.salvageAllocations!['salvage-battle'];
  const second = candidateForBattle('enemy-second');
  getCampaignStore()
    .getState()
    .switchCampaign({
      ...campaign,
      salvageAllocations: {
        'salvage-battle': {
          ...allocation,
          mercenaryAward: {
            ...allocation.mercenaryAward,
            candidates: [...allocation.mercenaryAward.candidates, second],
          },
        },
      },
    });
  expect((await setSalvageItemStatus('enemy-atlas', 'accepted')).applied).toBe(
    true,
  );
  expect((await setSalvageItemStatus('enemy-second', 'accepted')).applied).toBe(
    true,
  );
  expect(
    useCampaignRosterStore.getState().units.map((unit) => unit.unitId),
  ).toEqual(['existing-unit', 'enemy-atlas', 'enemy-second']);
  expect(
    (await replayed(campaign.id)).forceUnits?.[campaign.rootForceId],
  ).toEqual(['enemy-atlas', 'enemy-second', 'existing-unit']);
});

it.each([
  'legacy',
  'custom-unpinned',
  'employer',
  'wrong-roster',
  'missing-root',
  'identity-conflict',
  'guest',
])('refuses %s before making any enrollment writes', async (failure) => {
  const campaign = await seed();
  const allocation = campaign.salvageAllocations!['salvage-battle'];
  const candidate = allocation.mercenaryAward.candidates[0];
  let replacement = candidate;
  if (failure === 'legacy') replacement = { ...candidate, recovery: undefined };
  if (failure === 'custom-unpinned')
    replacement = {
      ...candidate,
      recovery: { ...candidate.recovery!, unitSource: 'custom' },
    };
  if (failure === 'employer')
    replacement = { ...candidate, disposition: 'employer' };
  getCampaignStore()
    .getState()
    .switchCampaign({
      ...campaign,
      ...(failure === 'missing-root' ? { rootForceId: 'absent-root' } : {}),
      ...(failure === 'guest'
        ? {
            coopSession: {
              mode: 'guest' as const,
              roomCode: 'SALVAGE',
              hostMatchId: 'host-match',
            },
          }
        : {}),
      salvageAllocations: {
        'salvage-battle': {
          ...allocation,
          mercenaryAward: {
            ...allocation.mercenaryAward,
            candidates: [replacement],
          },
        },
      },
    });
  if (failure === 'wrong-roster')
    useCampaignRosterStore.getState().initRoster('different-campaign');
  if (failure === 'identity-conflict')
    useCampaignRosterStore.getState().addUnit({
      unitId: 'enemy-atlas',
      unitRef: 'different-ref',
      unitSource: 'canonical',
      unitName: 'Existing other design',
      chassisVariant: 'Other',
      readiness: 'Ready',
    });
  const before = getCampaignStore().getState().campaign;
  const beforeRoster = useCampaignRosterStore.getState().units;
  const requests = statuses.length;
  expect(await setSalvageItemStatus('enemy-atlas', 'accepted')).toMatchObject({
    applied: false,
    reason: expect.any(String),
  });
  expect(getCampaignStore().getState().campaign).toBe(before);
  expect(useCampaignRosterStore.getState().units).toBe(beforeRoster);
  expect(statuses).toHaveLength(requests);
});

it('a local commit exception restores roster and force membership before any PUT', async () => {
  const campaign = await seed();
  const requests = statuses.length;
  const forces = getCampaignStore().getState().forcesStore!;
  jest.spyOn(forces.getState(), 'updateForce').mockImplementationOnce(() => {
    throw new Error('injected force write failure');
  });
  expect(await setSalvageItemStatus('enemy-atlas', 'accepted')).toMatchObject({
    applied: false,
    reason: expect.any(String),
  });
  expect(
    useCampaignRosterStore.getState().units.map((unit) => unit.unitId),
  ).toEqual(['existing-unit']);
  expect(
    getCampaignStore().getState().campaign?.forces.get(campaign.rootForceId)
      ?.unitIds,
  ).toEqual(['existing-unit']);
  expect(statuses).toHaveLength(requests);
});
