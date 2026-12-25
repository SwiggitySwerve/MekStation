/**
 * What a battle does to people whose status changed after its launch. MekHQ
 * (e7adc2c6f): only missing, captured and dead come from a battle
 * (`ResolveScenarioTracker.java:2255-2273`), a wound leaves the status alone,
 * and whoever left the company has left the unit too (`Person.java:1871-1883`).
 */
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { PilotFinalStatus } from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { planBattleOutcome } from '../planBattleOutcome';
import {
  campaignFixture,
  NOW_ISO,
  outcomeFixture,
  rosterEntry,
  unitDelta,
  unitReport,
  vaultPilot,
} from './planBattleOutcome.scenarios';

const people = ['driver', 'gunner'];
const units: IRosterUnitProjection[] = [
  {
    unitId: 'tank',
    unitName: 'Tank',
    chassisVariant: 'Vedette',
    readiness: 'Ready',
    pilotId: 'driver',
    crewIds: ['gunner'],
  },
];

/** A battle, launched with both aboard, the driver came out of as `finalStatus`. */
function settle(
  status: CampaignPilotStatus,
  finalStatus: PilotFinalStatus,
  wounds: number,
  winner = GameSide.Opponent,
) {
  const contract = {
    ...createContract({
      id: 'job',
      name: 'Raid',
      employerId: 'Davion',
      targetId: 'Liao',
    }),
    status: MissionStatus.ACTIVE,
  };
  const { unitManifest: _none, ...outcome } = outcomeFixture({
    units: [unitReport('tank', GameSide.Player, 1)],
    unitDeltas: [
      unitDelta('tank', {
        pilotRef: 'driver',
        destroyed: true,
        pilotState: {
          conscious: true,
          wounds,
          killed: finalStatus === PilotFinalStatus.KIA,
          finalStatus,
        },
      }),
    ],
  }) as IAppliedCombatOutcome;
  return planBattleOutcome({
    campaign: campaignFixture({
      missions: new Map([['job', contract]]),
      battleUnitManifests: {
        [outcome.matchId]: {
          units: { tank: { rosterUnitId: 'tank', crewIds: ['gunner'] } },
          complete: true,
          recordedOn: NOW_ISO,
        },
      },
    }),
    outcome: {
      ...outcome,
      contractId: 'job',
      report: { ...outcome.report, winner },
    },
    roster: people.map((id) =>
      rosterEntry(id, { assignedUnitId: 'tank', status }),
    ),
    units,
    pilots: people.map(vaultPilot),
    nowIso: NOW_ISO,
    writesVault: true,
  });
}

it.each([
  CampaignPilotStatus.KIA,
  CampaignPilotStatus.MIA,
  CampaignPilotStatus.Retired,
  CampaignPilotStatus.Deserted,
])('changes nothing about somebody who is %s by now', (status) => {
  for (const [final, wounds] of [
    [PilotFinalStatus.Active, 0],
    [PilotFinalStatus.Wounded, 2],
    [PilotFinalStatus.KIA, 6],
  ] as const) {
    const plan = settle(status, final, wounds);
    expect(plan.pilotPatches.size).toBe(0);
    expect(plan.battleRecords.size).toBe(0);
    expect(plan.campaign.capturedPeople ?? []).toEqual([]);
    // The vehicle itself still comes back as the battle left it.
    expect(plan.summary.unitsUpdated).toEqual(['tank']);
  }
});

it('wounds somebody on leave without ending the leave', () => {
  const plan = settle(
    CampaignPilotStatus.OnLeave,
    PilotFinalStatus.Wounded,
    2,
    GameSide.Player,
  );
  const driver = plan.pilotPatches.get('driver')!;
  expect(driver).toMatchObject({ wounds: 2, campaignMissions: 3 });
  expect(driver.recoveryTime).toBeGreaterThan(0);
  expect(driver.status).toBe(CampaignPilotStatus.OnLeave);
  // The wreck wounds the gunner too, on a roll that repeats.
  expect(plan.pilotPatches.get('gunner')).toMatchObject({
    wounds: 1,
    status: CampaignPilotStatus.OnLeave,
  });
});

it('still records the death of somebody on leave', () => {
  const plan = settle(CampaignPilotStatus.OnLeave, PilotFinalStatus.KIA, 6);
  expect(plan.pilotPatches.get('driver')!.status).toBe(CampaignPilotStatus.KIA);
});
