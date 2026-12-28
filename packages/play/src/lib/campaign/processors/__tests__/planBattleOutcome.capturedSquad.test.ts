/**
 * A squad carried off by the unit it swarmed (`exitReason: 'captured'`). Its
 * owner has it back only by holding the field (MekHQ e7adc2c,
 * ResolveScenarioTracker.java:610-665), and its people are in enemy hands
 * without a search.
 */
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

it.each<[Winner, string[]]>([
  [GameSide.Opponent, ['destroyed']],
  [GameSide.Player, []],
])(
  'tells the co-op roster what became of the squad (winner %s)',
  (winner, statuses) => {
    const { rosterChanges, salvageValue } = deriveCoopBattleConsequences({
      outcome: outcomeFixture({ winner, unitDeltas: [carried('squad')] }),
      campaign: { id: 'camp-1' },
      playerSide: GameSide.Player,
      missionPayout: 0,
      designations: {},
    });
    expect(rosterChanges.map(({ status }) => status)).toEqual(statuses);
    expect(salvageValue).toBe(0);
  },
);
