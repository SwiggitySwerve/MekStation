/** @spec campaign-combat-loop — pilot attribution and roster damage on recount. */
import type { BattleUnitManifestEntry } from '@/types/campaign/BattleUnitManifest';
import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';

import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import {
  campaignFixture,
  outcomeFixture,
  unitDelta,
  unitReport,
} from '@/lib/campaign/processors/__tests__/planBattleOutcome.scenarios';
import { GameSide } from '@/types/gameplay';

import {
  completeBattleResult,
  validateBattleRecount,
} from '../validateBattleRecount';

const delta = unitDelta('ours', { pilotRef: 'pilot' });
const row = unitReport('ours', GameSide.Player, 3);
const battle = outcomeFixture({ unitDeltas: [delta], units: [row] });

/** Simulate data read from storage, outside the TypeScript contract. */
function complete(value: unknown): boolean {
  return completeBattleResult(value as IAppliedCombatOutcome);
}

it.each([
  { pilotRef: {} },
  { neverArrived: 'false' },
  { playedBy: 'player' },
  { isVehicle: 'false' },
  { destroyed: 'false' },
  { pilotState: { ...delta.pilotState, crewSeats: ['invalid'] } },
  { pilotState: { ...delta.pilotState, finalStatus: 'alive' } },
  { crewState: { ...delta.pilotState, killed: 'false' } },
  { openingCondition: { pilotWounds: '1' } },
])('refuses invalid pilot credit inputs %j', (change) => {
  expect(complete({ ...battle, unitDeltas: [{ ...delta, ...change }] })).toBe(
    false,
  );
});

it.each([
  { kills: '3' },
  { kills: -1 },
  { kills: 0.5 },
  { kills: Number.MAX_SAFE_INTEGER + 1 },
  { damageDealt: '12' },
  { damageReceived: {} },
])('refuses invalid career statistics %j', (change) => {
  const report = { ...battle.report, units: [{ ...row, ...change }] };
  expect(complete({ ...battle, report })).toBe(false);
});

it.each([
  { rosterUnitId: {} },
  { rosterUnitId: '  ' },
  { rosterUnitId: 'roster', crewIds: [{}] },
  { rosterUnitId: 'roster', notOnRoster: true },
  { notOnRoster: 'false' },
  { unresolved: true, candidates: [1] },
  null,
])('refuses an invalid applied roster mapping %j', (entry) => {
  expect(complete({ ...battle, unitManifest: { ours: entry } })).toBe(false);
});

it.each([null, [], ''])('refuses a malformed manifest %j', (unitManifest) => {
  expect(complete({ ...battle, unitManifest })).toBe(false);
});

it('accepts older results without a launch, pilot or report statistics', () => {
  const report = {
    ...battle.report,
    units: [{ unitId: 'ours', side: row.side }],
  };
  expect(
    complete({
      ...battle,
      unitManifest: undefined,
      unitDeltas: [unitDelta('ours')],
      report,
    }),
  ).toBe(true);
});

it('keeps unassigned pilots, late units, allies and recorded crew', () => {
  const result = outcomeFixture({
    unitDeltas: [
      unitDelta('ours', { pilotRef: null, neverArrived: true }),
      unitDelta('ally', { pilotRef: '', playedBy: 'computer' }),
    ],
    units: [row],
  });
  expect(
    completeBattleResult({
      ...result,
      unitManifest: {
        ours: { rosterUnitId: 'roster', crewIds: ['crew'] },
        ally: { notOnRoster: true },
      },
    }),
  ).toBe(true);
});

function recount(entry: unknown): void {
  const waiting = { ...battle, unitManifest: undefined };
  const campaign = campaignFixture({
    pendingBattleOutcomes: [waiting],
    battleUnitManifests: {
      [battle.matchId]: {
        units: { ours: entry as BattleUnitManifestEntry },
        complete: false,
        recordedOn: battle.capturedAt,
      },
    },
  });
  validateBattleRecount(buildSerializedCampaign(campaign, 'device', 1));
}

it('checks the campaign launch mapping when a waiting result has no applied manifest', () => {
  expect(() => recount({ rosterUnitId: {} })).toThrow(
    'The battle result is incomplete.',
  );
});

it('keeps an unresolved launch unit available for quarantine', () => {
  expect(() =>
    recount({ unresolved: true, candidates: ['possible'] }),
  ).not.toThrow();
});

it.each(['applied', 'launch'])(
  'checks the %s damage target against the saved roster',
  (source) => {
    function trial(rosterUnitId: string) {
      const units = { ours: { rosterUnitId } };
      const waiting = {
        ...battle,
        unitManifest: source === 'applied' ? units : undefined,
      };
      const campaign = campaignFixture({
        pendingBattleOutcomes: [waiting],
        battleUnitManifests:
          source === 'launch'
            ? {
                [battle.matchId]: {
                  units,
                  complete: true,
                  recordedOn: battle.capturedAt,
                },
              }
            : undefined,
      });
      validateBattleRecount(
        buildSerializedCampaign(campaign, 'device', 1, {
          campaignId: campaign.id,
          units: [
            {
              unitId: 'roster',
              unitName: 'Locust',
              unitRef: 'locust-lct-1v',
              chassisVariant: 'LCT-1V',
              readiness: 'Ready',
            },
          ],
          pilots: [],
          missions: [],
          activeMissionId: null,
          missionCount: 0,
        }),
      );
    }
    expect(() => trial('roster')).not.toThrow();
    expect(() => trial('missing-unit')).toThrow('roster');
  },
);
