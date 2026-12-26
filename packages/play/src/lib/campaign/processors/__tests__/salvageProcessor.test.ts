/**
 * Salvage Processor Tests
 *
 * Verifies the day-pipeline-facing processor contract:
 *   - reads outcomes off `pendingBattleOutcomes`
 *   - persists ISalvageAllocation keyed by matchId
 *   - is idempotent on matchId
 *   - emits a `salvage_allocated` event per outcome
 *   - falls back gracefully when contract is missing / 0% rights
 */

import {
  serializeCampaign,
  deserializeCampaignBody,
} from '@/lib/campaign/persistence';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  type ICampaign,
  createDefaultCampaignOptions,
} from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { createContract, type IContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
  PilotFinalStatus,
  UnitFinalStatus,
  type ICombatOutcome,
  type IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import locust from '../../../../../../../public/data/units/battlemechs/1-age-of-war/standard/Locust LCT-1V.json';
import { contractFieldsFromTerms } from '../../contracts/contractTerms';
import { unitNewPrice } from '../../maxState/unitNewPrice';
import { salvageReport } from '../../salvage/storedSalvage';
import { loadWreckDesigns } from '../../salvage/wreckDesigns';
import {
  applySalvage,
  salvageProcessor,
  type ICampaignWithSalvageState,
} from '../salvageProcessor';

// =============================================================================
// Fixture helpers
// =============================================================================

function makeDelta(overrides?: Partial<IUnitCombatDelta>): IUnitCombatDelta {
  return {
    unitId: 'enemy-1',
    side: GameSide.Opponent,
    destroyed: false,
    finalStatus: UnitFinalStatus.Damaged,
    armorRemaining: { CT: 10 },
    internalsRemaining: { CT: 10 },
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
    ...overrides,
  };
}

function makeOutcome(overrides?: Partial<ICombatOutcome>): ICombatOutcome {
  return {
    version: COMBAT_OUTCOME_VERSION,
    matchId: 'match-1',
    contractId: 'contract-1',
    scenarioId: null,
    endReason: CombatEndReason.ObjectiveMet,
    // Every persisted outcome carries the session log; exits are read from it.
    report: {
      winner: GameSide.Player,
      log: [],
    } as unknown as ICombatOutcome['report'],
    unitDeltas: [
      makeDelta({ unitId: 'enemy-1', finalStatus: UnitFinalStatus.Damaged }),
      makeDelta({ unitId: 'enemy-2', finalStatus: UnitFinalStatus.Crippled }),
    ],
    capturedAt: '2026-04-17T00:00:00Z',
    ...overrides,
  };
}

function makeCampaign(
  contract?: IContract,
  overrides?: Partial<ICampaignWithSalvageState>,
): ICampaignWithSalvageState {
  const missions = new Map<string, IContract>();
  if (contract) missions.set(contract.id, contract);
  const base: ICampaign = {
    id: 'campaign-1',
    name: 'Test',
    currentDate: new Date('3025-06-15T00:00:00Z'),
    factionId: 'mercenary',
    forces: new Map(),
    rootForceId: 'root',
    missions,
    finances: { transactions: [], balance: Money.ZERO },
    factionStandings: {},
    options: createDefaultCampaignOptions(),
    campaignType: CampaignType.MERCENARY,
    shoppingList: { items: [] },
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    // Per canonicalize-unit-combat-state PR-A: required ICampaign field.
    unitCombatStates: {},
  };
  return { ...base, ...overrides };
}

describe('a wiped-out battle armor squad', () => {
  const dead = (unitId: string, internalsRemaining: Record<string, number>) =>
    makeDelta({
      unitId,
      destroyed: true,
      finalStatus: UnitFinalStatus.Destroyed,
      armorRemaining: {},
      internalsRemaining,
    });
  const outcome = makeOutcome({
    contractId: null,
    unitDeltas: [
      dead('squad', { trooper_1: 0, trooper_2: 0 }),
      dead('platoon', { platoon: 0 }),
    ],
  });
  const wrecks = (rngSeed: number) =>
    applySalvage(
      outcome,
      makeCampaign(undefined, { rngSeed }),
    ).campaign.salvageAllocations![outcome.matchId]!.pool.candidates.map(
      ({ unitId }) => unitId,
    );

  it('is salvaged only on a 10 or more on 2d6, a platoon always', () => {
    const rolled = Array.from({ length: 600 }, (_, seed) => wrecks(seed));
    expect(rolled.every((ids) => ids.includes('platoon'))).toBe(true);
    // 6 of the 36 rolls (ResolveScenarioTracker.java:478-482).
    const squads = rolled.filter((ids) => ids.includes('squad')).length;
    expect(squads).toBeGreaterThan(60);
    expect(squads).toBeLessThan(140);
  });

  it('rolls the same in the same campaign, and not again once settled', () => {
    expect(wrecks(7)).toEqual(wrecks(7));
    // Settled before the roll existed, with the wreck.
    const earlier = applySalvage(
      makeOutcome({ contractId: null, unitDeltas: [] }),
      makeCampaign(),
    ).campaign;
    expect(applySalvage(outcome, earlier).summary.skippedDuplicate).toBe(true);
  });
});

// =============================================================================
// applySalvage (direct API)
// =============================================================================

describe('applySalvage', () => {
  it('keeps processed salvage after a server round trip drops the transient reported ledger', () => {
    const outcome = makeOutcome();
    const applied = applySalvage(outcome, makeCampaign()).campaign;
    const restored = deserializeCampaignBody(
      JSON.parse(JSON.stringify(serializeCampaign(applied))),
    );
    expect(
      (restored as ICampaignWithSalvageState).salvageReportedBattleIds,
    ).toBeUndefined();
    const result = applySalvage(outcome, restored);
    expect(result.summary.skippedDuplicate).toBe(true);
    expect(result.campaign).toBe(restored);
    expect(result.campaign.salvageAllocations).toEqual(
      applied.salvageAllocations,
    );
  });

  it('persists an allocation + report on the campaign extension', () => {
    const contract = createContract({
      id: 'contract-1',
      name: 'Test',
      employerId: 'davion',
      targetId: 'liao',
      salvageRights: 'Integrated',
    });
    const campaign = makeCampaign(contract);
    const outcome = makeOutcome();

    const { campaign: updated, summary } = applySalvage(outcome, campaign);

    expect(summary.allocationCreated).toBe(true);
    expect(summary.skippedDuplicate).toBe(false);
    expect(updated.salvageAllocations?.[outcome.matchId]).toBeDefined();
    expect(salvageReport(updated, outcome.matchId)).toBeDefined();
    expect(updated.salvageReportedBattleIds).toContain(outcome.matchId);
    // Two opponent kills → 2 candidates total in the pool.
    const allocation = updated.salvageAllocations?.[outcome.matchId];
    const totalCandidates =
      (allocation?.mercenaryAward.candidates.length ?? 0) +
      (allocation?.employerAward.candidates.length ?? 0);
    expect(totalCandidates).toBe(2);
  });

  it('splits by the salvage option of today, not the one the contract was made under', () => {
    const steps = { pay: 9, support: 9, transport: 9, salvage: 9, command: 9 };
    const terms = {
      offered: steps,
      agreed: steps,
      fullPay: 1_000_000,
      multipliers: { salvage: 0.5 },
    };
    const contract = {
      ...createContract({
        id: 'contract-1',
        name: 'Test Contract',
        employerId: 'davion',
        targetId: 'liao',
      }),
      ...contractFieldsFromTerms(terms),
    };
    const mercenaryShare = (multiplier: number): number => {
      const { campaign } = applySalvage(
        makeOutcome(),
        makeCampaign(contract, {
          options: {
            ...createDefaultCampaignOptions(),
            contractSalvageMultiplier: multiplier,
          },
        }),
      );
      return campaign.salvageAllocations!['match-1'].mercenaryAward.candidates
        .length;
    };
    expect(contract.salvagePercent).toBeGreaterThan(0);
    expect(mercenaryShare(0)).toBe(0);
    expect(mercenaryShare(4)).toBe(2);
  });

  it('leaves nothing from the battle of an intercepted force', () => {
    const contract = {
      ...createContract({
        id: 'contract-1',
        name: 'Recon Op',
        employerId: 'davion',
        targetId: 'liao',
      }),
      battles: [
        {
          id: 'own',
          interceptedFrom: { battleId: 'main', unitIds: ['unit-1'] },
        },
      ],
    } as unknown as IContract;
    const salvageOf = (scenarioId: string) => {
      const { pool, mercenaryAward, employerAward } = applySalvage(
        makeOutcome({ scenarioId }),
        makeCampaign(contract),
      ).campaign.salvageAllocations!['match-1'];
      return [pool, mercenaryAward, employerAward].flatMap(
        ({ candidates }) => candidates,
      );
    };
    expect(salvageOf('own')).toEqual([]);
    expect(salvageOf('other')).toHaveLength(2);
  });

  it('is idempotent on matchId', () => {
    const contract = createContract({
      id: 'contract-1',
      name: 'Test',
      employerId: 'davion',
      targetId: 'liao',
      salvageRights: 'Integrated',
    });
    const campaign = makeCampaign(contract);
    const outcome = makeOutcome();

    const first = applySalvage(outcome, campaign);
    const second = applySalvage(outcome, first.campaign);

    expect(second.summary.skippedDuplicate).toBe(true);
    expect(second.summary.allocationCreated).toBe(false);
    // Allocation map unchanged across calls.
    expect(Object.keys(second.campaign.salvageAllocations ?? {})).toHaveLength(
      1,
    );
  });

  it('routes 0% mercenary rights → all to employer', () => {
    const contract = createContract({
      id: 'contract-1',
      name: 'Test',
      employerId: 'davion',
      targetId: 'liao',
      salvageRights: 'None',
    });
    const campaign = makeCampaign(contract);
    const outcome = makeOutcome();

    const { campaign: updated } = applySalvage(outcome, campaign);
    const allocation = updated.salvageAllocations?.[outcome.matchId];
    expect(allocation?.mercenaryAward.candidates).toHaveLength(0);
    expect(allocation?.employerAward.candidates.length).toBeGreaterThan(0);
  });

  it.each(['Integrated', 'None', 'Exchange'] as const)(
    'stores each wreck once, and its combat record only for the company (%s)',
    (salvageRights) => {
      const contract = createContract({
        id: 'contract-1',
        name: 'Test',
        employerId: 'davion',
        targetId: 'liao',
        salvageRights,
      });
      const outcome = makeOutcome({
        unitDeltas: ['enemy-1', 'enemy-2'].map((unitId) =>
          makeDelta({ unitId, unitRef: 'locust-lct-1v' }),
        ),
      });
      const { campaign } = applySalvage(outcome, makeCampaign(contract));
      const { mercenaryAward } = campaign.salvageAllocations![outcome.matchId];
      const saved = JSON.stringify(serializeCampaign(campaign));
      expect(saved.split('"damageLevel"')).toHaveLength(3);
      expect(saved.split('"recovery"')).toHaveLength(
        mercenaryAward.candidates.length + 1,
      );
      expect(
        mercenaryAward.candidates.map(({ recovery }) => recovery?.unitRef),
      ).toEqual(mercenaryAward.candidates.map(() => 'locust-lct-1v'));
      expect(salvageReport(campaign, outcome.matchId)?.candidates).toHaveLength(
        2,
      );
    },
  );

  it('persists empty allocation for standalone skirmish (null contract)', () => {
    const campaign = makeCampaign();
    const outcome = makeOutcome({ contractId: null });
    const { campaign: updated, summary } = applySalvage(outcome, campaign);
    expect(summary.allocationCreated).toBe(true);
    const allocation = updated.salvageAllocations?.[outcome.matchId];
    expect(allocation?.splitMethod).toBe('standalone');
    expect(allocation?.mercenaryAward.candidates).toHaveLength(0);
    expect(allocation?.employerAward.candidates).toHaveLength(0);
  });

  it('a salvage roll for an invalidated matchId appends nothing', () => {
    const campaign = makeCampaign();
    const outcome = makeOutcome();
    const result = applySalvage(outcome, campaign, (artifact) =>
      artifact.artifactKind === 'salvage' &&
      artifact.artifactId === outcome.matchId
        ? {
            kind: 'invalidated-artifact',
            artifactKind: 'salvage',
            artifactId: outcome.matchId,
            branchId: 'cand-use-1',
            revision: 3,
          }
        : null,
    );
    expect(result).toStrictEqual({
      kind: 'invalidated-artifact',
      artifactKind: 'salvage',
      artifactId: outcome.matchId,
      branchId: 'cand-use-1',
      revision: 3,
    });
    expect(campaign.salvageAllocations).toBeUndefined();
    expect(campaign.salvageReportedBattleIds).toBeUndefined();
  });

  it('a valid matchId still allocates salvage', () => {
    const contract = createContract({
      id: 'contract-1',
      name: 'Test',
      employerId: 'davion',
      targetId: 'liao',
      salvageRights: 'Integrated',
    });
    const campaign = makeCampaign(contract);
    const outcome = makeOutcome();
    const result = applySalvage(outcome, campaign, () => null);
    expect(result).toMatchObject({
      summary: { allocationCreated: true },
    });
    if (!('campaign' in result)) {
      throw new Error('expected salvage to apply');
    }
    expect(result.campaign.salvageAllocations?.[outcome.matchId]).toBeDefined();
  });
});

// =============================================================================
// Day-pipeline processor
// =============================================================================

describe('salvageProcessor (day pipeline)', () => {
  it('drains pendingBattleOutcomes and emits salvage_allocated events', () => {
    const contract = createContract({
      id: 'contract-1',
      name: 'Test',
      employerId: 'davion',
      targetId: 'liao',
      salvageRights: 'Integrated',
    });
    const outcome = makeOutcome();
    const campaign = makeCampaign(contract, {
      pendingBattleOutcomes: [outcome],
    });

    const result = salvageProcessor.process(campaign, campaign.currentDate);

    expect(result.events).toHaveLength(1);
    expect(result.events[0].type).toBe('salvage_allocated');
    const updated = result.campaign as ICampaignWithSalvageState;
    expect(updated.salvageAllocations?.[outcome.matchId]).toBeDefined();
  });

  it('returns early when no outcomes are queued', () => {
    const contract = createContract({
      id: 'contract-1',
      name: 'Test',
      employerId: 'davion',
      targetId: 'liao',
    });
    const campaign = makeCampaign(contract);

    const result = salvageProcessor.process(campaign, campaign.currentDate);
    expect(result.events).toHaveLength(0);
    expect(result.campaign).toBe(campaign);
  });
});

describe("salvageProcessor - a hosted battle's opponent prices", () => {
  const wreck = makeDelta({
    unitRef: 'atlas-as7-d',
    finalStatus: UnitFinalStatus.Damaged,
  });
  const prices = {
    'atlas-as7-d': {
      cBills: 9_626_000,
      priceGroup: 'innerSphereUnit' as const,
    },
  };
  const hosted = makeOutcome({
    unitDeltas: [wreck],
    opponentNewPrices: prices,
  });

  const contract = createContract({
    id: 'contract-1',
    name: 'Test',
    employerId: 'davion',
    targetId: 'liao',
    salvageRights: 'Integrated',
  });

  /** The campaign with `outcome` queued, saved and loaded again. */
  function reloaded(outcome: ICombatOutcome): ICampaignWithSalvageState {
    const queued = makeCampaign(contract, {
      pendingBattleOutcomes: [outcome],
    });
    return deserializeCampaignBody(
      JSON.parse(JSON.stringify(serializeCampaign(queued))),
    );
  }

  const awarded = (campaign: ICampaign) =>
    salvageReport(campaign, 'match-1')?.candidates;

  it('values the queued wreck as solo settlement does, after a reload', () => {
    const day = salvageProcessor.process(reloaded(hosted), new Date());
    // Solo settlement hands the same prices to `applySalvage` directly.
    const solo = applySalvage(
      makeOutcome({ unitDeltas: [wreck] }),
      makeCampaign(contract),
      undefined,
      prices,
    );
    expect(awarded(day.campaign)).toEqual(awarded(solo.campaign));
    expect(awarded(day.campaign)?.[0]?.originalValue).toBe(9_626_000);
  });

  it('keeps the estimate for an outcome without prices', () => {
    const unpriced = makeOutcome({ unitDeltas: [wreck] });
    const day = salvageProcessor.process(reloaded(unpriced), new Date());
    const direct = applySalvage(unpriced, makeCampaign(contract));
    expect(awarded(day.campaign)).toEqual(awarded(direct.campaign));
    expect(awarded(day.campaign)?.[0]?.originalValue).not.toBe(9_626_000);
  });
});

describe('salvageProcessor - a battle played in this browser', () => {
  const contract = createContract({
    id: 'contract-1',
    name: 'Test',
    employerId: 'davion',
    targetId: 'liao',
    salvageRights: 'Integrated',
  });
  const wreckOf = async (unitRef: string) => {
    const outcome = makeOutcome({
      unitDeltas: [
        makeDelta({ unitRef, finalStatus: UnitFinalStatus.Destroyed }),
      ],
    });
    await loadWreckDesigns([outcome]);
    const { campaign } = salvageProcessor.process(
      makeCampaign(contract, { pendingBattleOutcomes: [outcome] }),
      new Date(),
    );
    return salvageReport(campaign, outcome.matchId)?.candidates[0];
  };
  afterEach(() => jest.restoreAllMocks());

  it('names and prices the wreck by its design, read once', async () => {
    const read = jest
      .spyOn(getCanonicalUnitService(), 'getById')
      .mockResolvedValue(locust as never);
    const wreck = await wreckOf('locust-lct-1v');
    expect(wreck).toMatchObject({
      designation: 'Locust LCT-1V',
      originalValue: unitNewPrice(locust)?.cBills,
    });
    expect(wreck?.originalValue).not.toBe(2_500_000);
    await wreckOf('locust-lct-1v');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('keeps the estimate for a design that cannot be read, and tries again', async () => {
    const read = jest
      .spyOn(getCanonicalUnitService(), 'getById')
      .mockRejectedValue(new Error('offline'));
    expect(await wreckOf('gone-1')).toMatchObject({
      designation: 'Unknown Mech',
      originalValue: 2_500_000,
    });
    await wreckOf('gone-1');
    expect(read).toHaveBeenCalledTimes(2);
  });
});
