/**
 * The people of a small craft after a battle: the crew's hits say how many of
 * them are hit (`ResolveScenarioTracker.java:1326-1415`), dice say who.
 */
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';

import { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';
import { PilotFinalStatus } from '@/types/combat/CombatOutcome';

import { reviewedCrews } from '../crewResults';
import { planBattleOutcome } from '../planBattleOutcome';
import { withDriversRolled } from '../vehicleCrewFate';
import {
  campaignFixture,
  NOW_ISO,
  outcomeFixture,
  rosterEntry,
  unitDelta,
  vaultPilot,
} from './planBattleOutcome.scenarios';

const crewIds = ['second', 'third', 'gunner-1', 'gunner-2', 'gunner-3'];
const people = ['pilot', ...crewIds];

function settle(
  {
    wounds = 0,
    destroyed = false,
    openingWounds = 0,
  }: {
    readonly wounds?: number;
    readonly destroyed?: boolean;
    readonly openingWounds?: number;
  },
  aboard: readonly string[] = crewIds,
  matchId?: string,
) {
  const units = [
    {
      unitId: 'craft',
      unitName: 'Aquarius',
      chassisVariant: 'Escort',
      readiness: 'Ready' as const,
      pilotId: 'pilot',
      crewIds: [...aboard],
    },
  ];
  const roster = people.map((id) =>
    rosterEntry(id, {
      assignedUnitId: 'craft',
      primaryRole: id.startsWith('gunner')
        ? Role.VESSEL_GUNNER
        : Role.VESSEL_PILOT,
      wounds: id === 'pilot' ? openingWounds : 0,
    }),
  );
  const { unitManifest: _none, ...outcome } = {
    ...outcomeFixture({
      unitDeltas: [
        unitDelta('craft', {
          pilotRef: 'pilot',
          destroyed,
          pilotState: {
            conscious: true,
            wounds,
            killed: false,
            finalStatus:
              wounds > 0 ? PilotFinalStatus.Wounded : PilotFinalStatus.Active,
          },
          ...(openingWounds > 0 && {
            openingCondition: { pilotWounds: openingWounds } as NonNullable<
              IUnitCombatDelta['openingCondition']
            >,
          }),
        }),
      ],
    }),
    ...(matchId && { matchId }),
  } as ReturnType<typeof outcomeFixture> & { unitManifest?: unknown };
  const campaign = campaignFixture({
    unitMaxStates: {
      craft: {
        unitId: 'craft',
        maxArmorPerLocation: {},
        maxStructurePerLocation: {},
        maxAmmoPerBin: {},
        crewRole: Role.VESSEL_PILOT,
        vesselCrew: { pilots: 3, gunners: 3, crew: 0 },
      },
    },
    battleUnitManifests: {
      [outcome.matchId]: {
        units: {
          craft: {
            rosterUnitId: 'craft',
            ...(aboard.length > 0 && { crewIds: aboard }),
          },
        },
        complete: true,
        recordedOn: NOW_ISO,
      },
    },
  });
  const plan = planBattleOutcome({
    campaign,
    outcome,
    roster,
    units,
    pilots: people.map(vaultPilot),
    nowIso: NOW_ISO,
    writesVault: true,
  });
  return {
    wounds: Object.fromEntries(
      Array.from(plan.pilotPatches, ([id, patch]) => [id, patch.wounds]),
    ),
    review: reviewedCrews({
      campaign,
      outcome: withDriversRolled(campaign, outcome),
      roster,
      units,
      applied: false,
    }).craft,
  };
}

const matches = Array.from({ length: 40 }, (_, index) => `match-${index}`);
const hitsOf = (wounds: Readonly<Record<string, number | undefined>>) =>
  Object.values(wounds).filter((one) => (one ?? 0) > 0).length;

it('hits one of six for each hit the crew took, a different one each time', () => {
  const results = matches.map((id) => settle({ wounds: 2 }, crewIds, id));
  for (const { wounds } of results) expect(hitsOf(wounds)).toBe(2);
  for (const id of people)
    expect(results.some(({ wounds }) => (wounds[id] ?? 0) > 0)).toBe(true);
  // Each of them is wounded or killed on a roll, the same way every time.
  const hits = new Set(results.flatMap(({ wounds }) => Object.values(wounds)));
  expect([...hits].sort()).toEqual([0, 1, 6]);
  expect(settle({ wounds: 2 }, crewIds, matches[0]).wounds).toEqual(
    results[0]?.wounds,
  );
});

it('hits everybody aboard a lost craft', () => {
  for (const id of matches) {
    const { wounds } = settle({ destroyed: true }, crewIds, id);
    expect(hitsOf(wounds)).toBe(people.length);
  }
});

it('hits nobody for what the pilot came in with', () => {
  const { wounds } = settle({ wounds: 2, openingWounds: 2 });
  expect(wounds).toEqual({ ...wounds, pilot: 2 });
  expect(hitsOf(wounds)).toBe(1);
});

it('hits only the rest aboard a lost craft whose pilot came in with hits', () => {
  const { wounds } = settle({ destroyed: true, openingWounds: 2 });
  // Four of six; the pilot shows the old wounds whether drawn or not.
  const others = crewIds.filter((id) => (wounds[id] ?? 0) > 0).length;
  expect([3, 4]).toContain(others);
});

it('leaves a pilot alone aboard with the hits of the battle', () => {
  expect(settle({ wounds: 2 }, []).wounds).toEqual({ pilot: 2 });
  expect(settle({ destroyed: true }, []).wounds).toEqual({ pilot: 0 });
});

it('shows the same results on the review page, each by their trade', () => {
  const { wounds, review } = settle({ wounds: 3 });
  expect(review?.pilotSeat).toBe('Pilot');
  expect(review?.others.map(({ seat }) => seat)).toEqual([
    'Pilot',
    'Pilot',
    'Gunner',
    'Gunner',
    'Gunner',
  ]);
  expect(review?.others.map(({ state }) => state.wounds)).toEqual(
    crewIds.map((id) => wounds[id]),
  );
});
