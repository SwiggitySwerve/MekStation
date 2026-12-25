/**
 * The people in the seats of a 'Mech after a battle: they share its wounds
 * (`ResolveScenarioTracker.java:979-989`), and a hit on the cockpit can kill
 * one of them alone.
 */
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';
import type { MechCrewType } from '@/types/pilot/MechCrewType';

import { correctedOutcome } from '@/lib/campaign/battle/battleCorrection';
import { settledRoster } from '@/lib/campaign/battle/settledRoster';
import { serializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { rememberMechCrew } from '@/lib/campaign/personnel/knownMechCrews';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  type IUnitCombatDelta,
  PilotFinalStatus,
} from '@/types/combat/CombatOutcome';

import { planBattleOutcome } from '../planBattleOutcome';
import {
  campaignFixture,
  NOW_ISO,
  outcomeFixture,
  rosterEntry,
  unitDelta,
  vaultPilot,
} from './planBattleOutcome.scenarios';

const people = ['pilot', 'gunner', 'tech'];
const units = [
  {
    unitId: 'ares',
    unitName: 'Ares',
    chassisVariant: 'ARS-V1',
    readiness: 'Ready' as const,
    pilotId: 'pilot',
    crewIds: ['gunner', 'tech'],
  },
];
const { KIA, Wounded } = CampaignPilotStatus;

function settle(
  pilotState: Partial<IUnitCombatDelta['pilotState']>,
  {
    mechCrew = 'SUPERHEAVY_TRIPOD',
    destroyed = false,
    limits = {
      unitId: 'ares',
      maxArmorPerLocation: {},
      maxStructurePerLocation: {},
      maxAmmoPerBin: {},
      crewRole: CampaignPersonnelRole.PILOT,
      mechCrew,
    },
    openingWounds = 0,
    correctedTo = [],
  }: {
    readonly mechCrew?: MechCrewType | null;
    readonly destroyed?: boolean;
    readonly limits?: IUnitMaxState;
    readonly openingWounds?: number;
    readonly correctedTo?: readonly number[];
  } = {},
) {
  const roster = people.map((id) =>
    rosterEntry(id, {
      assignedUnitId: 'ares',
      wounds: id === 'pilot' ? openingWounds : 0,
    }),
  );
  const fought = outcomeFixture({
    unitDeltas: [
      unitDelta('ares', {
        pilotRef: 'pilot',
        destroyed,
        pilotState: {
          conscious: true,
          wounds: 0,
          killed: false,
          finalStatus: PilotFinalStatus.Active,
          ...pilotState,
        },
        ...(openingWounds > 0 && {
          openingCondition: { pilotWounds: openingWounds } as NonNullable<
            IUnitCombatDelta['openingCondition']
          >,
        }),
      }),
    ],
  });
  const plan = planBattleOutcome({
    campaign: campaignFixture({
      unitMaxStates: {
        ares: limits,
      },
    }),
    outcome: correctedTo.reduce(
      (outcome, hits) =>
        correctedOutcome(
          outcome,
          { pilotHits: { [outcome.unitDeltas[0]!.unitId]: hits } },
          {},
        ),
      fought,
    ),
    roster,
    units,
    pilots: people.map(vaultPilot),
    nowIso: NOW_ISO,
    writesVault: true,
  });
  const patch = (id: string) => plan.pilotPatches.get(id);
  return {
    plan,
    roster,
    ends: people.map((id) => [patch(id)?.status, patch(id)?.wounds]),
  };
}

it('wounds everybody aboard as often as the crew was hit', () => {
  const hurt = { wounds: 3, finalStatus: PilotFinalStatus.Wounded };
  // One of the three hits is the pilot's from before; the others were whole.
  expect(settle(hurt, { openingWounds: 1 }).ends).toEqual([
    [Wounded, 3],
    [Wounded, 2],
    [Wounded, 2],
  ]);
});

it("does not roll for the crew of a wrecked 'Mech as for a vehicle's", () => {
  const whole = people.map(() => [CampaignPilotStatus.Active, 0]);
  expect(settle({}, { destroyed: true }).ends).toEqual(whole);
  // Refitted to one seat while the battle was fought.
  expect(settle({}, { destroyed: true, mechCrew: null }).ends).toEqual(whole);
  // A save from before the trade was kept, whose seats the launch has read.
  const limits = {
    unitId: 'ares',
    maxArmorPerLocation: {},
    maxStructurePerLocation: {},
    maxAmmoPerBin: {},
  };
  rememberMechCrew(limits, 'SUPERHEAVY_TRIPOD');
  expect(settle({}, { destroyed: true, limits }).ends).toEqual(whole);
});

it('kills the holder of a dead seat alone', () => {
  const { plan, ends } = settle(
    {
      wounds: 1,
      finalStatus: PilotFinalStatus.Wounded,
      crewSeats: ['active', 'dead'],
    },
    { mechCrew: 'QUADVEE' },
  );
  expect(ends.slice(0, 2)).toEqual([
    [Wounded, 1],
    [KIA, 6],
  ]);
  expect(plan.battleRecords.get('pilot')?.survived).toBe(true);
  expect(plan.battleRecords.get('gunner')?.survived).toBe(false);
});

it('kills everybody with the whole crew', () => {
  expect(
    settle({
      conscious: false,
      wounds: 6,
      killed: true,
      finalStatus: PilotFinalStatus.KIA,
    }).ends,
  ).toEqual(people.map(() => [KIA, 6]));
});

it("corrects the pilot's hits and leaves the others as the battle did", () => {
  const hurt = { wounds: 2, finalStatus: PilotFinalStatus.Wounded };
  const others = [
    [Wounded, 2],
    [Wounded, 2],
  ];
  expect(settle(hurt, { correctedTo: [6] }).ends).toEqual([
    [KIA, 6],
    ...others,
  ]);
  // Corrected a second time, the crew still has the battle's own hits.
  expect(settle(hurt, { correctedTo: [6, 0] }).ends).toEqual([
    [CampaignPilotStatus.Active, 0],
    ...others,
  ]);
  expect(
    settle(
      { ...hurt, wounds: 3, crewSeats: ['active', 'dead', 'active'] },
      { openingWounds: 1, correctedTo: [1] },
    ).ends,
  ).toEqual([
    [CampaignPilotStatus.Active, 1],
    [KIA, 6],
    [Wounded, 2],
  ]);
});

it('gives a dead pilot the end of a dead pilot, and their seat to the next one', () => {
  const { plan, roster, ends } = settle(
    { crewSeats: ['dead', 'active'] },
    { mechCrew: 'QUADVEE' },
  );
  expect(ends[0]).toEqual([KIA, 6]);
  expect(ends[1]).toEqual([CampaignPilotStatus.Active, 0]);
  expect(plan.battleRecords.get('pilot')?.survived).toBe(false);
  const after = settledRoster(
    {
      campaignId: 'camp-1',
      units,
      pilots: roster.map(serializeRosterEntry),
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    },
    roster.map((entry) => ({
      ...entry,
      ...plan.pilotPatches.get(entry.pilotId),
    })),
    ['ares'],
    { unitCombatStates: {}, unitMaxStates: {} },
  );
  expect(after.units[0]).toMatchObject({
    pilotId: 'gunner',
    crewIds: ['tech'],
  });
});
