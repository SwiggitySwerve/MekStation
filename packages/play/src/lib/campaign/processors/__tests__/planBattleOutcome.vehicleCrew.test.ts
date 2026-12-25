/**
 * A vehicle's named crew after a battle: they share the mission, and when the
 * vehicle is destroyed each is wounded or killed on a roll of their own.
 */
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type {
  IAppliedCombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';

import { correctedOutcome } from '@/lib/campaign/battle/battleCorrection';
import { settledRoster } from '@/lib/campaign/battle/settledRoster';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { serializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { captureOwnPeople } from '@/lib/campaign/prisoners/captives';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { PilotFinalStatus } from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import {
  planBattleOutcome,
  type IPlanBattleOutcomeInput,
} from '../planBattleOutcome';
import {
  campaignFixture,
  NOW_ISO,
  outcomeFixture,
  rosterEntry,
  unitDelta,
  unitReport,
  vaultPilot,
} from './planBattleOutcome.scenarios';

const crewIds = Array.from({ length: 12 }, (_, index) => `gunner-${index}`);
const people = ['driver', ...crewIds];
const units: IRosterUnitProjection[] = [
  {
    unitId: 'tank',
    unitName: 'Tank',
    chassisVariant: 'Vedette',
    readiness: 'Ready',
    pilotId: 'driver',
    crewIds,
  },
];
const roster = people.map((id) => rosterEntry(id, { assignedUnitId: 'tank' }));

function input(destroyed: boolean): IPlanBattleOutcomeInput {
  return {
    campaign: campaignFixture(),
    outcome: outcomeFixture({
      units: [unitReport('tank', GameSide.Player, 1)],
      unitDeltas: [unitDelta('tank', { pilotRef: 'driver', destroyed })],
    }),
    roster,
    units,
    pilots: people.map(vaultPilot),
    nowIso: NOW_ISO,
    writesVault: true,
  };
}

it('credits the whole crew with the mission and the kill', () => {
  const plan = planBattleOutcome(input(false));
  expect([...plan.pilotPatches.keys()]).toEqual(people);
  for (const id of crewIds) {
    expect(plan.pilotPatches.get(id)).toMatchObject({
      campaignMissions: 3,
      campaignKills: 2,
      wounds: 0,
      status: CampaignPilotStatus.Active,
    });
    expect(plan.battleRecords.get(id)).toMatchObject({
      kills: 1,
      survived: true,
    });
  }
});

/** The battle was launched with `aboard` in the tank; people moved since. */
function launchedWith(aboard: readonly string[]): IPlanBattleOutcomeInput {
  const base = input(false);
  const { unitManifest: _none, ...outcome } =
    base.outcome as IAppliedCombatOutcome;
  return {
    ...base,
    outcome,
    campaign: campaignFixture({
      battleUnitManifests: {
        [outcome.matchId]: {
          units: { tank: { rosterUnitId: 'tank', crewIds: aboard } },
          complete: true,
          recordedOn: NOW_ISO,
        },
      },
    }),
    roster: roster.map((entry) =>
      aboard.includes(entry.pilotId)
        ? { ...entry, assignedUnitId: undefined }
        : entry,
    ),
    units: units.map((unit) => ({
      ...unit,
      crewIds: crewIds.filter((id) => !aboard.includes(id)),
    })),
  };
}

it('credits the crew who launched, not the one that sits there now', () => {
  const plan = planBattleOutcome(launchedWith(['gunner-0', 'gunner-1']));
  expect([...plan.pilotPatches.keys()]).toEqual([
    'driver',
    'gunner-0',
    'gunner-1',
  ]);
  expect(plan.pilotPatches.get('gunner-0')).toMatchObject({
    campaignMissions: 3,
    campaignKills: 2,
  });
  expect([...plan.battleRecords.keys()]).toContain('gunner-1');
});

it('credits nobody who joined a driver that launched alone', () => {
  const plan = planBattleOutcome(launchedWith([]));
  expect([...plan.pilotPatches.keys()]).toEqual(['driver']);
});

it('wounds or kills each of a destroyed vehicle, the same way every time', () => {
  const plan = planBattleOutcome(input(true));
  const crew = crewIds.map((id) => plan.pilotPatches.get(id)!);
  for (const patch of crew) {
    if (patch.status === CampaignPilotStatus.KIA) expect(patch.wounds).toBe(6);
    else {
      expect(patch).toMatchObject({
        wounds: 1,
        status: CampaignPilotStatus.Wounded,
        recoveryTime: 7,
      });
      expect(patch.injuries).toHaveLength(1);
    }
  }
  // Twelve keyed rolls of 2d6 give both results.
  expect(new Set(crew.map(({ status }) => status)).size).toBe(2);
  // A result from before battles marked vehicles leaves its driver alone.
  expect(plan.pilotPatches.get('driver')).toMatchObject({ wounds: 0 });
  expect(planBattleOutcome(input(true)).pilotPatches).toEqual(
    plan.pilotPatches,
  );
});

it('hurts nobody else when a correction kills the driver', () => {
  const base = input(false);
  const [tank] = base.outcome.unitDeltas;
  const plan = planBattleOutcome({
    ...base,
    outcome: correctedOutcome(
      base.outcome,
      { pilotHits: { [tank!.unitId]: 6 } },
      {},
    ),
  });
  const status = (id: string) => plan.pilotPatches.get(id)?.status;
  expect(status('driver')).toBe(CampaignPilotStatus.KIA);
  expect(new Set(crewIds.map(status))).toEqual(
    new Set([CampaignPilotStatus.Active]),
  );
});

/** Twelve tanks, each with one person, whose battle ended as `delta` says. */
function lostTanks(
  delta: Partial<IUnitCombatDelta>,
  wounds = 0,
): IPlanBattleOutcomeInput {
  return {
    ...input(false),
    outcome: outcomeFixture({
      unitDeltas: crewIds.map((id) =>
        unitDelta(id, {
          pilotRef: id,
          isVehicle: true,
          ...(wounds > 0 && {
            openingCondition: { pilotWounds: wounds } as NonNullable<
              IUnitCombatDelta['openingCondition']
            >,
          }),
          ...delta,
        }),
      ),
    }),
    roster: crewIds.map((id) => rosterEntry(id, { wounds })),
    units: [],
  };
}
const CREW_KILLED = {
  conscious: true,
  wounds: 0,
  killed: true,
  finalStatus: PilotFinalStatus.KIA,
};

describe('the driver of a lost vehicle', () => {
  const statuses = (plan: ReturnType<typeof planBattleOutcome>) =>
    crewIds.map((id) => plan.pilotPatches.get(id)!.status);

  it.each([
    ['its hull is gone', { destroyed: true }],
    ['its crew was killed', { destroyed: true, pilotState: CREW_KILLED }],
    [
      'only the driver was hit',
      {
        criticalHits: [
          {
            componentName: 'Wounded Driver',
            location: 'Front',
            effect: 'driver_hit',
          },
        ] as unknown as IUnitCombatDelta['criticalHits'],
      },
    ],
  ])('rolls like the rest of the crew when %s', (_why, delta) => {
    const plan = planBattleOutcome(lostTanks(delta));
    expect(new Set(statuses(plan))).toEqual(
      new Set([CampaignPilotStatus.KIA, CampaignPilotStatus.Wounded]),
    );
    // The applied record, the career record and the roster say the same.
    const { unitDeltas } = plan.campaign.recentlyAppliedOutcomes!.at(-1)!;
    for (const { pilotRef, pilotState } of unitDeltas) {
      const patch = plan.pilotPatches.get(pilotRef!)!;
      const dead = patch.status === CampaignPilotStatus.KIA;
      expect(pilotState.killed).toBe(dead);
      expect(patch.wounds).toBe(dead ? 6 : 1);
      expect(plan.battleRecords.get(pilotRef!)!.survived).toBe(!dead);
    }
  });

  it('adds the new hits to the wounds they came with', () => {
    const plan = planBattleOutcome(lostTanks({ destroyed: true }, 2));
    expect(
      new Set(crewIds.map((id) => plan.pilotPatches.get(id)!.wounds)),
    ).toEqual(new Set([3, 6]));
  });

  it('dies when old wounds and new hits together make six', () => {
    const base = lostTanks({ destroyed: true }, 4);
    const plan = planBattleOutcome({
      ...base,
      campaign: campaignFixture({
        options: {
          ...base.campaign.options,
          medicalSystem: MedicalSystem.ADVANCED,
        },
      }),
    });
    const patches = crewIds.map((id) => plan.pilotPatches.get(id)!);
    for (const { wounds, status } of patches) {
      expect(status === CampaignPilotStatus.KIA).toBe(wounds === 6);
    }
    // Only one new hit leaves somebody with four wounds alive.
    expect(new Set(patches.map(({ wounds }) => wounds))).toEqual(
      new Set([5, 6]),
    );
  });

  it('is unhurt when the vehicle came through', () => {
    expect(new Set(statuses(planBattleOutcome(lostTanks({}))))).toEqual(
      new Set([CampaignPilotStatus.Active]),
    );
  });

  it('rolls once: counting the applied result again changes nobody', () => {
    const base = lostTanks({ destroyed: true, pilotState: CREW_KILLED });
    const first = planBattleOutcome(base);
    const { appliedOn: _day, ...applied } =
      first.campaign.recentlyAppliedOutcomes!.at(-1)!;
    const again = planBattleOutcome({ ...base, outcome: applied });
    expect(again.pilotPatches).toEqual(first.pilotPatches);
  });

  it('keeps the hits a game master gave, and the crew still rolls', () => {
    const base = input(false);
    const outcome = outcomeFixture({
      unitDeltas: [
        unitDelta('tank', {
          pilotRef: 'driver',
          isVehicle: true,
          destroyed: true,
          pilotState: CREW_KILLED,
        }),
      ],
    });
    const { unitId } = outcome.unitDeltas[0]!;
    const plan = planBattleOutcome({
      ...base,
      outcome: correctedOutcome(outcome, { pilotHits: { [unitId]: 2 } }, {}),
    });
    expect(plan.pilotPatches.get('driver')).toMatchObject({
      wounds: 2,
      status: CampaignPilotStatus.Wounded,
    });
    expect(
      new Set(crewIds.map((id) => plan.pilotPatches.get(id)!.status)).size,
    ).toBe(2);
  });
});

const defeat = (): IPlanBattleOutcomeInput => {
  const base = input(true);
  const contract = {
    ...createContract({
      id: 'job',
      name: 'Raid',
      employerId: 'Davion',
      targetId: 'Liao',
    }),
    status: MissionStatus.ACTIVE,
  };
  return {
    ...base,
    campaign: campaignFixture({ missions: new Map([['job', contract]]) }),
    outcome: {
      ...base.outcome,
      contractId: 'job',
      report: { ...base.outcome.report, winner: GameSide.Opponent },
    },
  };
};

it('takes prisoner only those of an enemy vehicle who live', () => {
  const { campaign, outcome } = defeat();
  const plan = planBattleOutcome({
    ...input(false),
    campaign,
    outcome: {
      ...outcomeFixture({
        unitDeltas: crewIds.map((id) =>
          unitDelta(id, {
            side: GameSide.Opponent,
            isVehicle: true,
            destroyed: true,
            pilotState: CREW_KILLED,
          }),
        ),
      }),
      contractId: outcome.contractId,
    },
  });
  const taken = plan.campaign.prisoners ?? [];
  expect(taken.length).toBeGreaterThan(0);
  expect(taken.length).toBeLessThan(crewIds.length);
  expect(taken.every(({ wounds }) => wounds === 1)).toBe(true);
});

it('never captures somebody an old injury killed in the battle', () => {
  const { campaign, outcome } = defeat();
  const as = (status: CampaignPilotStatus) => {
    const { held, lost } = captureOwnPeople(
      campaign,
      outcome,
      roster.map((entry) => ({ ...entry, status })),
    );
    return held.length + lost.length;
  };
  expect(as(CampaignPilotStatus.Active)).toBe(1);
  expect(as(CampaignPilotStatus.KIA)).toBe(0);
});

it('lets the enemy capture the living crew of a wreck after a defeat', () => {
  const plan = planBattleOutcome(defeat());
  const taken = (plan.campaign.capturedPeople ?? []).map(
    ({ pilotId }) => pilotId,
  );
  expect(taken.some((id) => crewIds.includes(id))).toBe(true);
  for (const id of taken)
    expect(plan.pilotPatches.get(id)?.status).toBe(CampaignPilotStatus.MIA);
  const dead = crewIds.filter((id) => plan.pilotPatches.get(id)?.wounds === 6);
  expect(dead.length).toBeGreaterThan(0);
  expect(taken.filter((id) => dead.includes(id))).toEqual([]);
});

it("moves the next of the crew up when the vehicle's driver dies", () => {
  const dead = {
    conscious: false,
    wounds: 6,
    killed: true,
    finalStatus: PilotFinalStatus.KIA,
  };
  const base = input(false);
  const plan = planBattleOutcome({
    ...base,
    outcome: outcomeFixture({
      unitDeltas: [unitDelta('tank', { pilotRef: 'driver', pilotState: dead })],
    }),
  });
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
    ['tank'],
    { unitCombatStates: {}, unitMaxStates: {} },
  );
  const [tank] = after.units;
  expect(tank!.pilotId).not.toBe('driver');
  expect(crewIds).toContain(tank!.pilotId);
  expect(after.pilots[0]!.assignedUnitId).toBeUndefined();
});
