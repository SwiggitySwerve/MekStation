/**
 * A squad carried off by the unit it swarmed (`exitReason: 'captured'`). Its
 * owner has it back only by holding the field (MekHQ e7adc2c,
 * ResolveScenarioTracker.java:610-680), and its people are in enemy hands
 * without a search.
 */
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';

import { deriveCoopBattleConsequences } from '@/lib/campaign/coop/reconcileCoopBattle';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { UnitFinalStatus } from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { planBattleOutcome } from '../planBattleOutcome';
import {
  campaignFixture,
  NOW_ISO,
  outcomeFixture,
  raidContract,
  rosterEntry,
  unitDelta,
  vaultPilot,
} from './planBattleOutcome.scenarios';

/** A squad that was carried off unhurt. */
const carried = (id: string, side = GameSide.Player) =>
  unitDelta(id, {
    side,
    pilotRef: `${id}-leader`,
    exitReason: 'captured',
    finalStatus: UnitFinalStatus.Intact,
  });

type Winner = GameSide | 'draw';

function settled(
  winner: Winner,
  side = GameSide.Player,
  options: { readonly allowPilotCapture?: boolean } = {},
) {
  const campaign = campaignFixture({
    missions: new Map([['job', raidContract()]]),
  });
  return planBattleOutcome({
    campaign: {
      ...campaign,
      options: { ...campaign.options, ...options },
    },
    outcome: {
      ...outcomeFixture({ winner, unitDeltas: [carried('squad', side)] }),
      contractId: 'job',
    },
    roster: [rosterEntry('squad-leader')],
    pilots: [vaultPilot('squad-leader')],
    nowIso: NOW_ISO,
    writesVault: true,
  });
}

/** Who the enemy has, or has made sure never comes back. */
const gone = ({ campaign, pilotPatches }: ReturnType<typeof settled>) => ({
  held: (campaign.capturedPeople ?? []).map(({ pilotId }) => pilotId),
  status: pilotPatches.get('squad-leader')?.status,
});

it.each<[Winner]>([[GameSide.Opponent], ['draw']])(
  'loses the squad and its people without the field (winner %s)',
  (winner) => {
    const plan = settled(winner);
    expect(plan.campaign.unitCombatStates?.squad).toMatchObject({
      combatReady: false,
      leftOnField: true,
    });
    expect(gone(plan)).toEqual({
      held: ['squad-leader'],
      status: CampaignPilotStatus.MIA,
    });
  },
);

it('gives the squad back to a company that holds the field', () => {
  const plan = settled(GameSide.Player);
  expect(plan.campaign.unitCombatStates?.squad).toMatchObject({
    combatReady: true,
  });
  expect(plan.campaign.unitCombatStates?.squad.leftOnField).toBeUndefined();
  expect(gone(plan).held).toEqual([]);
  expect(gone(plan).status).toBe(CampaignPilotStatus.Active);
});

it('takes nobody where the campaign allows no capture of its people', () => {
  const plan = settled(GameSide.Opponent, GameSide.Player, {
    allowPilotCapture: false,
  });
  expect(gone(plan).held).toEqual([]);
  expect(plan.campaign.unitCombatStates?.squad.leftOnField).toBe(true);
});

it.each<[Winner, number]>([
  [GameSide.Player, 1],
  [GameSide.Opponent, 0],
])(
  'makes a prisoner of an enemy squad only for who holds the field (%s)',
  (winner, prisoners) => {
    const plan = settled(winner, GameSide.Opponent);
    expect(plan.campaign.prisoners ?? []).toHaveLength(prisoners);
  },
);

/** The job's result as the co-op campaign reads it. */
const coop = (
  winner: Winner,
  unitDeltas: ReturnType<typeof unitDelta>[],
  mission: IContract = raidContract(),
) =>
  deriveCoopBattleConsequences({
    outcome: {
      ...outcomeFixture({ winner, unitDeltas }),
      contractId: 'job',
    },
    campaign: { id: 'camp-1' },
    missions: new Map([['job', mission]]),
    missionPayout: 0,
    designations: {},
  });

it.each<[Winner, string[]]>([
  [GameSide.Opponent, ['destroyed']],
  [GameSide.Player, []],
])(
  'tells the co-op roster what became of the squad (winner %s)',
  (winner, statuses) => {
    const { rosterChanges, salvageValue } = coop(winner, [carried('squad')]);
    expect(rosterChanges.map(({ status }) => status)).toEqual(statuses);
    expect(salvageValue).toBe(0);
  },
);

// The enemy keeps the field of an interception, won or not.
it('settles a won interception in co-op as it does solo', () => {
  const contract: IContract = {
    ...raidContract(),
    battles: [
      {
        id: 'own',
        encounterId: 'encounter-own',
        matchId: 'match-1',
        interceptedFrom: { battleId: 'main', unitIds: ['squad'] },
      } as unknown as IContractBattle,
    ],
  };
  const unitDeltas = [
    carried('squad'),
    unitDelta('ejected', {
      side: GameSide.Player,
      pilotRef: 'ejected-pilot',
      exitReason: 'ejected',
      finalStatus: UnitFinalStatus.Ejected,
    }),
    unitDelta('wreck', {
      side: GameSide.Opponent,
      destroyed: true,
      finalStatus: UnitFinalStatus.Destroyed,
    }),
  ];
  const solo = planBattleOutcome({
    campaign: campaignFixture({ missions: new Map([['job', contract]]) }),
    outcome: {
      ...outcomeFixture({ winner: GameSide.Player, unitDeltas }),
      contractId: 'job',
    },
    roster: [rosterEntry('squad-leader'), rosterEntry('ejected-pilot')],
    pilots: [vaultPilot('squad-leader'), vaultPilot('ejected-pilot')],
    nowIso: NOW_ISO,
    writesVault: true,
  });
  expect(solo.campaign.unitCombatStates).toMatchObject({
    squad: { leftOnField: true },
    ejected: { leftOnField: true },
  });
  const shared = coop(GameSide.Player, unitDeltas, contract);
  expect(
    shared.rosterChanges.map(({ unitId, status }) => [unitId, status]),
  ).toEqual([
    ['squad', 'destroyed'],
    ['ejected', 'destroyed'],
  ]);
  expect(shared.salvageValue).toBe(0);
});
