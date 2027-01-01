/**
 * One authenticated read of the campaign desk. No private save, raw command,
 * opponent record, credential, or draft selection is part of the response.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type {
  SerializedCampaignBody,
  SerializedCampaignRosterState,
} from '@/types/campaign/SerializedCampaign';
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';
import type {
  ISoloOperationDesk,
  SoloOperationStatus,
} from '@/types/campaign/SoloOperations';

import { betweenSoloMissions } from '@/lib/campaign/authority/soloRoster';
import { describeSoloOffer } from '@/lib/campaign/battle/soloOffers';
import { selectSoloUnitReadiness } from '@/lib/campaign/battle/soloUnitReadiness';
import { contractPlanet } from '@/lib/campaign/contracts/contractPlanet';
import { bringsAirSupport } from '@/lib/campaign/encounter/enemyAirSupport';
import { soloPersonnelMarket } from '@/lib/campaign/markets/soloPersonnelMarket';
import { deserializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { deserializeCampaignBody } from '@/lib/campaign/persistence/serializeCampaign';
import {
  capturedPeopleView,
  prisonersView,
} from '@/lib/campaign/prisoners/heldPeople';
import { projectReadinessAuthority } from '@/lib/campaign/readiness/selectUnitReadiness';
import { isActiveRepairTicket } from '@/lib/campaign/repair/repairTicketLifecycle';
import { salvageReports } from '@/lib/campaign/salvage/storedSalvage';
import { campaignRuleNotice } from '@/services/campaignPersistence/CampaignRuleMigrationStore';
import {
  readSoloOperation,
  type SavedSoloOperation,
} from '@/services/campaignPersistence/SoloOperationStore';
import { settledSoloOperations } from '@/services/campaignPersistence/SoloSettlementStore';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { isContract } from '@/types/campaign/Mission';
import { GameStatus } from '@/types/gameplay';
import { ENEMY_AIR_SUPPORT } from '@/utils/gameplay/aerospace/airSupportId';

import { soloDatabase } from '../authority/soloAuthority';
import { soloCrewRoster, soloSeats } from '../authority/soloCrewTrade';
import {
  canUseAlternateMedical,
  soloOptionsOf,
} from '../authority/soloOptions';
import { soloRecoveryQuotes } from '../authority/soloRecovery';
import { soloUnitSales } from '../authority/soloUnitSale';
import { assertSoloWorkspace } from '../authority/soloWorkspace';
import { readSoloEncounterSnapshot } from './soloEncounter';
import { vaultSoloContracts } from './soloOperationReview';
import { editedBattle } from './soloReviewedLaunch';
export {
  prepareSoloOperation,
  launchSoloOperation,
  cancelSoloOperation,
} from './soloOperationReview';

function operationStatus(
  stage: SavedSoloOperation | undefined,
  {
    source,
    history,
    plan,
    unusableBoard,
  }: ReturnType<typeof readSoloEncounterSnapshot>,
): SoloOperationStatus | null {
  if (!stage) return null;
  const launchId = stage.settings.commandId;
  const contract = deserializeCampaignBody(source.record.body).missions.get(
    stage.selection.missionId,
  );
  if (history) {
    const { session } = history;
    return {
      kind:
        session.currentState.status === GameStatus.Completed
          ? 'ended'
          : 'playing',
      name: contract?.name ?? 'Operation',
      matchId: session.id,
      turn: session.currentState.turn,
    };
  }
  try {
    if (
      !plan ||
      !contract ||
      !isContract(contract) ||
      isContractInert(contract)
    )
      throw new Error('Unavailable deployment');
    const { request } = plan.preview;
    const edited = editedBattle(stage, request, plan.encounter);
    return {
      kind: 'review',
      request: { ...request, launchId },
      settings: stage.settings,
      offer: {
        ...describeSoloOffer(contract),
        system: contractPlanet(
          contract,
          new Date(source.record.body.currentDate),
        ).name,
        airSupport: plan.encounter.optionalRules.includes(ENEMY_AIR_SUPPORT),
      },
      opponents: plan.staging.opponents,
      ...(edited && { edited }),
    };
  } catch {
    return {
      kind: 'unavailable',
      launchId,
      // A reload or a cancel does not repair an unreadable map.
      reason:
        unusableBoard ??
        'The saved deployment could not be verified. Reload the campaign or cancel this deployment.',
    };
  }
}

/** The saved offers, less those expired or bought, and the units on the way. */
function unitMarketOf(
  body: SerializedCampaignBody,
): Pick<ISoloOperationDesk, 'unitMarket'> {
  const campaign: ICampaignWithCommand = deserializeCampaignBody(body);
  const { unitMarket: offers, unitDeliveries: onTheWay = [] } = campaign;
  if (!offers && !onTheWay.length) return {};
  const { payForUnits, instantUnitMarketDelivery, qualityNamesReversed } =
    campaign.options;
  return {
    unitMarket: {
      offers: offers ?? [],
      onTheWay,
      options: {
        payForUnits,
        instantUnitMarketDelivery,
        qualityNamesReversed,
      },
    },
  };
}

/** Captured people on either side, as any campaign shows them. */
function heldPeopleOf(
  body: SerializedCampaignBody,
  { units, pilots: saved }: SerializedCampaignRosterState,
): Pick<ISoloOperationDesk, 'captured' | 'prisoners'> {
  const campaign = deserializeCampaignBody(body);
  const pilots = saved.map(deserializeRosterEntry);
  const captured = capturedPeopleView(campaign, pilots);
  const prisoners = prisonersView(campaign, { units, pilots });
  return { ...(captured && { captured }), ...(prisoners && { prisoners }) };
}

export function soloOperationDesk(
  access: ISoloCampaignAccess,
): ISoloOperationDesk {
  const db = soloDatabase();
  return db
    .transaction(() => {
      assertSoloWorkspace(access);
      const stage = readSoloOperation(db, access.campaignId);
      const snapshot = readSoloEncounterSnapshot(
        access,
        stage && {
          launchId: stage.settings.commandId,
          selection: stage.selection,
        },
      );
      const { source, rules } = snapshot;
      const {
        record: { body, campaignId },
        head,
        journalState,
      } = source;
      const ruleMigration = campaignRuleNotice(db, source.record);
      const saved = body.rosterProjection;
      if (!saved || saved.campaignId !== campaignId)
        throw new Error('Missing campaign roster');
      const roster = soloCrewRoster(db, body, saved);
      const authority = projectReadinessAuthority(
        journalState ? { kind: 'journal' } : { kind: 'snapshot' },
        journalState?.rosterUnits,
      );
      const operation = operationStatus(stage, snapshot);
      const receipts = settledSoloOperations(
        db,
        campaignId,
        source.ownerId,
        new Set(body.processedBattleIds),
      );
      return {
        campaignId,
        name: body.name,
        currentDate: body.currentDate,
        balance: body.finances.balance,
        head,
        rules,
        ...(ruleMigration && { ruleMigration }),
        forces: body.forces.map(([id, force]) => ({
          id,
          name: force.name,
          unitIds: force.unitIds,
        })),
        pilots: roster.pilots,
        missions: roster.missions,
        units: roster.units.map((unit) => ({
          // The launch preview refuses on this verdict's first blocker.
          ...selectSoloUnitReadiness({
            unit,
            pilot: roster.pilots.find(
              (pilot) => pilot.pilotId === unit.pilotId,
            ),
            authority,
            campaign: body,
          }),
          condition: body.unitCombatStates[unit.unitId],
          limits: body.unitMaxStates?.[unit.unitId],
          ...soloSeats(db, campaignId, body, unit),
        })),
        repairs: body.repairQueue?.filter(isActiveRepairTicket) ?? [],
        ...(rules &&
          betweenSoloMissions(body, !!stage) && {
            options: soloOptionsOf(body.options),
            alternateMedical: canUseAlternateMedical(body.options),
            ...soloRecoveryQuotes(source),
          }),
        ...(betweenSoloMissions(body, !!stage) && {
          hiring: soloPersonnelMarket(deserializeCampaignBody(body)),
          ...unitMarketOf(body),
          ...soloUnitSales(body, saved),
          ...heldPeopleOf(body, saved),
        }),
        transactions: body.finances.transactions,
        salvage: salvageReports(body),
        receipts,
        operation,
        offers:
          operation || !rules
            ? []
            : vaultSoloContracts(body).map((contract) => {
                const { name, conditions, airAssumed } = contractPlanet(
                  contract,
                  new Date(body.currentDate),
                );
                return {
                  ...describeSoloOffer(contract),
                  // Not in describeSoloOffer, whose words make the offer's id.
                  system: name,
                  airSupport: bringsAirSupport(contract, body.options),
                  planet: conditions,
                  ...(airAssumed && { airAssumed }),
                };
              }),
      };
    })
    .deferred();
}
