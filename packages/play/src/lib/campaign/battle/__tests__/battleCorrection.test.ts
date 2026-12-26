import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';

import { planOutcomeUnitWrites } from '@/lib/campaign/battleUnitManifest';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay';

import {
  battleResultSummary,
  campaignBeforeBattle,
  campaignFromBackup,
  canSpare,
  correctedOutcome,
} from '../battleCorrection';

const WHOLE = { CT: 10 };
const LIMITS = {
  unitMaxStates: {
    ours: {
      unitId: 'ours',
      maxArmorPerLocation: WHOLE,
      maxStructurePerLocation: WHOLE,
      maxAmmoPerBin: { 'bin-1': 24 },
    },
  },
};

function lost(unitId: string, side: GameSide) {
  return {
    unitId,
    side,
    destroyed: true,
    finalStatus: UnitFinalStatus.Destroyed,
    armorRemaining: { CT: 0 },
    internalsRemaining: { CT: 0 },
    destroyedLocations: ['CT'],
    destroyedComponents: [],
    heatEnd: 9,
    ammoRemaining: { 'bin-1': 3 },
    exitReason: 'ejected' as const,
    pilotState: {
      conscious: true,
      wounds: 2,
      killed: false,
      finalStatus: PilotFinalStatus.Wounded,
    },
  };
}

const outcome = {
  version: COMBAT_OUTCOME_VERSION,
  matchId: 'match-1',
  contractId: null,
  scenarioId: null,
  endReason: CombatEndReason.Destruction,
  capturedAt: '3025-01-05T00:00:00.000Z',
  report: {
    version: 1,
    matchId: 'match-1',
    winner: GameSide.Opponent,
    reason: 'destruction',
    turnCount: 4,
    units: [],
    mvpUnitId: null,
    log: [],
  },
  unitDeltas: [lost('ours', GameSide.Player), lost('foe', GameSide.Opponent)],
} as unknown as IAppliedCombatOutcome;

const delta = (of: IAppliedCombatOutcome, unitId: string) =>
  of.unitDeltas.find((entry) => entry.unitId === unitId)!;

it('gives a spared company unit back as its design has it', () => {
  const next = correctedOutcome(outcome, { units: { ours: 'spared' } }, LIMITS);
  expect(delta(next, 'ours')).toMatchObject({
    destroyed: false,
    finalStatus: UnitFinalStatus.Intact,
    armorRemaining: WHOLE,
    destroyedLocations: [],
    ammoRemaining: { 'bin-1': 24 },
    pilotState: { wounds: 2 },
  });
  expect(delta(next, 'ours')).not.toHaveProperty('exitReason');
  expect(battleResultSummary(next).companyUnitsDestroyed).toBe(0);
});

it('takes back the roll of a driver whose vehicle is spared', () => {
  const [ours, ...others] = outcome.unitDeltas;
  const unhurt = {
    conscious: true,
    wounds: 0,
    killed: false,
    finalStatus: PilotFinalStatus.Active,
  };
  const next = correctedOutcome(
    {
      ...outcome,
      unitDeltas: [{ ...ours!, isVehicle: true, crewState: unhurt }, ...others],
    },
    { units: { ours: 'spared' } },
    LIMITS,
  );
  expect(next.unitDeltas[0]!.pilotState).toEqual(unhurt);
  expect(next.unitDeltas[0]).not.toHaveProperty('crewState');
});

it('leaves a spared enemy neither wreck nor prisoner', () => {
  const next = correctedOutcome(outcome, { units: { foe: 'spared' } }, {});
  expect(delta(next, 'foe')).toMatchObject({
    destroyed: false,
    exitReason: 'retreated',
  });
});

it('cannot take back damage from an unknown condition', () => {
  expect(canSpare(delta(outcome, 'ours'), outcome, {})).toBe(false);
  expect(() =>
    correctedOutcome(outcome, { units: { ours: 'spared' } }, {}),
  ).toThrow('does not know the condition');
});

it('ends the battle in a way that fits the winner', () => {
  expect(correctedOutcome(outcome, { winner: 'draw' }, LIMITS)).toMatchObject({
    endReason: CombatEndReason.TurnLimit,
    report: { winner: 'draw', reason: 'turn_limit' },
  });
  expect(
    correctedOutcome(outcome, { winner: GameSide.Player }, LIMITS),
  ).toMatchObject({
    endReason: CombatEndReason.Destruction,
    report: { winner: GameSide.Player },
  });
});

it('kills a pilot at six hits and refuses more', () => {
  const next = correctedOutcome(outcome, { pilotHits: { ours: 6 } }, LIMITS);
  expect(delta(next, 'ours').pilotState).toMatchObject({
    killed: true,
    finalStatus: PilotFinalStatus.KIA,
  });
  expect(() =>
    correctedOutcome(outcome, { pilotHits: { ours: 7 } }, LIMITS),
  ).toThrow('0 to 6 hits');
  expect(() =>
    correctedOutcome(outcome, { units: { stranger: 'destroyed' } }, LIMITS),
  ).toThrow('stranger did not fight');
});

it("corrects the pilot's hits and keeps who else died alone in their seat", () => {
  const [ours, ...others] = outcome.unitDeltas;
  const crewSeats = ['dead', 'dead', 'active'] as const;
  const crewed = {
    ...outcome,
    unitDeltas: [
      { ...ours!, pilotState: { ...ours!.pilotState, crewSeats } },
      ...others,
    ],
  };
  expect(battleResultSummary(crewed).pilotsKilled).toBe(1);
  const next = correctedOutcome(crewed, { pilotHits: { ours: 1 } }, LIMITS);
  expect(delta(next, 'ours').pilotState).toMatchObject({
    wounds: 1,
    killed: false,
  });
  expect(delta(next, 'ours').crewState).toMatchObject({ wounds: 2, crewSeats });
  expect(battleResultSummary(next).pilotsKilled).toBe(0);
});

// Older battles hold units no launch recorded; they counted without them.
it('counts a battle again whose unit was never identified', () => {
  const { body } = buildSerializedCampaign(buildPopulatedCampaign(), 'here', 1);
  const next = campaignBeforeBattle({
    saved: body,
    current: { ...body, processedBattleIds: ['match-1'] },
    outcomes: [{ ...outcome, unitManifest: {} }],
    matchId: 'match-1',
    correction: { winner: 'draw' },
    reason: 'Wrong.',
    nowIso: '2026-12-24T00:00:00.000Z',
  });
  const [waiting] = next.pendingBattleOutcomes!;
  const plan = planOutcomeUnitWrites(next, waiting);
  expect(plan.errors).toEqual([]);
  expect(plan.unapplied.map(({ delta: { unitId } }) => unitId)).toEqual([
    'ours',
  ]);
});

it('lets a result that waited in the backup wait again, and closes later battles', () => {
  const { body } = buildSerializedCampaign(buildPopulatedCampaign(), 'here', 1);
  const manifest = { units: {}, complete: false, recordedOn: body.currentDate };
  const saved = {
    ...body,
    processedBattleIds: ['before'],
    pendingBattleOutcomes: [outcome],
    battleUnitManifests: { 'match-1': manifest, launched: manifest },
  };
  const next = campaignFromBackup({
    saved,
    current: {
      ...saved,
      processedBattleIds: ['before', 'match-1', 'launched', 'later'],
      pendingBattleOutcomes: [],
    },
    nowIso: '2026-12-25T00:00:00.000Z',
  });
  expect(next.pendingBattleOutcomes).toEqual([outcome]);
  expect(next.processedBattleIds).toEqual(['before', 'launched', 'later']);
  expect(Object.keys(next.battleUnitManifests ?? {})).toEqual(['match-1']);
  expect(next.battleCorrections).toMatchObject([
    { lost: { battleIds: ['launched', 'later'], recountedBattleIds: [] } },
  ]);
});

it('reopens every waiting result counted since the corrected battle', () => {
  const { body } = buildSerializedCampaign(buildPopulatedCampaign(), 'here', 1);
  const waiting = ['later', 'uncounted'].map((matchId) => ({
    ...outcome,
    matchId,
    report: { ...outcome.report, matchId },
  }));
  const next = campaignBeforeBattle({
    saved: { ...body, pendingBattleOutcomes: [outcome, ...waiting] },
    current: { ...body, processedBattleIds: ['match-1', 'later', 'lost'] },
    outcomes: [outcome],
    matchId: 'match-1',
    correction: { winner: 'draw' },
    reason: 'Wrong winner.',
    nowIso: '2026-12-24T00:00:00.000Z',
  });
  expect(next.pendingBattleOutcomes?.map(({ matchId }) => matchId)).toEqual([
    'match-1',
    'later',
    'uncounted',
  ]);
  expect(next.processedBattleIds).toEqual(['lost']);
  expect(next.battleCorrections?.at(-1)?.lost).toMatchObject({
    battleIds: ['lost'],
    recountedBattleIds: ['later'],
  });
});
