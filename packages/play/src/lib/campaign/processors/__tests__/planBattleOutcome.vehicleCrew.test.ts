/**
 * A vehicle's named crew after a battle: they share the mission, and when the
 * vehicle is destroyed each is wounded or killed on a roll of their own.
 */
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { settledRoster } from '@/lib/campaign/battle/settledRoster';
import { serializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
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
