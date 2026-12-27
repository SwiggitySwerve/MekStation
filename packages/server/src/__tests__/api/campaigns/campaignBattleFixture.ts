/**
 * The damaged company the repair and battle correction suites start from: its
 * first save, the battle it loses and how that battle is counted.
 */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { creditBattlePilots } from '@/lib/campaign/battle/creditBattlePilots';
import { planCoopBattle } from '@/lib/campaign/coop/coopBattleResult';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { campaignPilotRecords } from '@/lib/campaign/personnel/campaignPilotRecords';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots';
import { applyCampaignPilotRecords } from '@/services/pilots/campaignPilotRecords';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay';

export const WHOLE = { CT: 10, LT: 8 };

/**
 * `pilotId` is read at each call, after the suite's setup has made the pilot.
 * `record` and `put` are the suite's own reads and saves.
 */
export function campaignBattleFixture(
  id: string,
  pilotId: () => string,
  record: (id: string) => SerializedCampaign,
  put: (body: SerializedCampaign['body'], id: string) => Promise<void>,
) {
  function first(): SerializedCampaign {
    const campaign = buildPopulatedCampaign();
    const root = campaign.forces.get(campaign.rootForceId)!;
    return buildSerializedCampaign(
      {
        ...campaign,
        id,
        forces: new Map([[root.id, { ...root, unitIds: ['unit-a'] }]]),
        unitMaxStates: {
          'unit-a': {
            maxArmorPerLocation: WHOLE,
            maxStructurePerLocation: WHOLE,
            maxAmmoPerBin: {},
          },
        },
      } as unknown as typeof campaign,
      'device',
      1,
      {
        campaignId: id,
        units: [
          {
            unitId: 'unit-a',
            unitRef: 'locust-lct-1v',
            unitSource: 'canonical',
            unitName: 'Locust LCT-1V',
            chassisVariant: 'LCT-1V',
            readiness: 'Ready',
            pilotId: pilotId(),
          },
        ],
        pilots: [
          {
            pilotId: pilotId(),
            pilotName: 'Natasha',
            status: CampaignPilotStatus.Active,
            wounds: 0,
            recoveryTime: 0,
            xp: 0,
            campaignXpEarned: 0,
            campaignKills: 0,
            campaignMissions: 0,
            primaryRole: CampaignPersonnelRole.PILOT,
            rankIndex: 0,
            hireDate: '3025-01-01T00:00:00.000Z',
            injuries: [],
          },
        ],
        missions: [],
        activeMissionId: null,
        missionCount: 0,
      } as unknown as Parameters<typeof buildSerializedCampaign>[3],
    );
  }

  /** The company's Locust is destroyed and its pilot dies; the enemy wins. */
  function lostBattle(matchId: string, crew = pilotId()): ICombatOutcome {
    const unit = (unitId: string, side: GameSide, lost: boolean) => ({
      unitId,
      side,
      destroyed: lost,
      finalStatus: lost ? UnitFinalStatus.Destroyed : UnitFinalStatus.Intact,
      armorRemaining: lost ? { CT: 0, LT: 0 } : WHOLE,
      internalsRemaining: lost ? { CT: 0, LT: 3 } : WHOLE,
      destroyedLocations: lost ? ['CT'] : [],
      destroyedComponents: [],
      heatEnd: 0,
      ammoRemaining: {},
      ...(side === GameSide.Player && { pilotRef: crew }),
      pilotState: {
        conscious: !lost,
        wounds: lost ? 6 : 0,
        killed: lost,
        finalStatus: lost ? PilotFinalStatus.KIA : PilotFinalStatus.Active,
      },
    });
    return {
      version: COMBAT_OUTCOME_VERSION,
      matchId,
      contractId: null,
      scenarioId: null,
      endReason: CombatEndReason.Destruction,
      report: {
        version: 1,
        matchId,
        winner: GameSide.Opponent,
        reason: 'destruction',
        turnCount: 4,
        units: [
          {
            unitId: 'unit-a',
            side: GameSide.Player,
            designation: 'Locust LCT-1V',
            damageDealt: 3,
            damageReceived: 30,
            kills: 0,
            heatProblems: 0,
            physicalAttacks: 0,
            xpPending: true,
          },
        ],
        mvpUnitId: null,
        log: [],
      },
      unitDeltas: [
        unit('unit-a', GameSide.Player, true),
        {
          ...unit('ally-a', GameSide.Player, true),
          pilotRef: undefined,
          playedBy: 'computer',
        },
        unit('enemy-a', GameSide.Opponent, false),
      ],
      capturedAt: '2026-12-24T12:00:00.000Z',
    };
  }

  /** Counts a battle as the browser does: the pilots first, then the campaign. */
  async function count(
    outcome: ICombatOutcome,
    campaignId = id,
  ): Promise<void> {
    const repository = getPilotRepository();
    const pilots = record(campaignId).body.rosterProjection!.pilots.map(
      (entry) => repository.getById(entry.pilotId)!,
    );
    const settled = planCoopBattle(
      record(campaignId),
      outcome,
      pilots,
      '2026-12-24T12:01:00.000Z',
    );
    creditBattlePilots(repository, pilots, settled.plan, settled.roster);
    await put(settled.body, campaignId);
    applyCampaignPilotRecords(
      getSQLiteService().getDatabase(),
      campaignPilotRecords(campaignId, settled.roster),
    );
  }

  return { first, lostBattle, count };
}
