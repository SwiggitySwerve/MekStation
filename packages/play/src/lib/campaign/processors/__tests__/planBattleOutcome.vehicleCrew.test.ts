/**
 * A vehicle's named crew after a battle: they share the mission, and when the
 * vehicle is destroyed each is wounded or killed on a roll of their own.
 */
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';

import { correctedOutcome } from '@/lib/campaign/battle/battleCorrection';
import { settledRoster } from '@/lib/campaign/battle/settledRoster';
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
  // The driver keeps what the battle said.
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
