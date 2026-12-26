/**
 * Who comes to a co-op battle later, read from the saved campaign. The rules are
 * those of a solo campaign (`encounter/missionArrivals.ts`).
 */
import type { CreateCoopMissionMatchBody } from '@/lib/api/securitySchemas';
import type { ICommandRoster } from '@/lib/campaign/campaignForces';
import type { IReinforcementTerms } from '@/lib/campaign/encounter/missionArrivals';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';

import { openBattles } from '@/lib/campaign/contracts/contractBattles';
import {
  coopForcesArriveLater,
  readArrivalSpeeds,
  reinforcementsAmong,
  reinforcementTerms,
} from '@/lib/campaign/encounter/missionArrivals';
import { deserializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { deserializeCampaignBody } from '@/lib/campaign/persistence/serializeCampaign';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getPilotRepository } from '@/services/pilots';
import {
  readServerCustomCombatDefinition,
  readServerCustomCombatDefinitionVersion,
} from '@/services/units/serverCustomCombatDefinition';

/** The saved roster, with the skills this server's pilot records hold. */
export const coopCommandRoster = (
  body: SerializedCampaignBody,
): ICommandRoster => ({
  units: body.rosterProjection?.units ?? [],
  pilots: (body.rosterProjection?.pilots ?? []).map(deserializeRosterEntry),
  vaultPilot: (pilotId: string) => getPilotRepository().getById(pilotId),
});

/**
 * The terms of the battle, or undefined when everybody starts on the map.
 * `chosen`: the host lets the other forces of this battle arrive later.
 */
export function coopReinforcementTerms(
  body: SerializedCampaignBody,
  missionId: string,
  battle: IContractBattle | undefined,
  chosen: boolean,
): IReinforcementTerms | undefined {
  return battle && coopForcesArriveLater(battle, chosen)
    ? reinforcementTerms(
        deserializeCampaignBody(body),
        missionId,
        battle,
        coopCommandRoster(body),
        true,
      )
    : undefined;
}

/**
 * How fast each unit this launch sends from elsewhere travels, from the designs
 * on this server. Empty when everybody starts on the map.
 */
export async function readCoopArrivalSpeeds({
  config,
  coopCampaign: { campaignId, missionId, contributions, forcesArriveLater },
}: CreateCoopMissionMatchBody): Promise<ReadonlyMap<string, number>> {
  const stored = readCampaign(campaignId);
  if (stored.kind !== 'ok') return new Map();
  const { body } = stored.record;
  const battle = openBattles(
    body.missions.find(([id]) => id === missionId)?.[1],
  ).find(({ id }) => id === config.scenarioId);
  const terms = coopReinforcementTerms(
    body,
    missionId,
    battle,
    forcesArriveLater === true,
  );
  const sent = new Set(
    contributions
      .filter(({ choice }) => choice === 'deploy')
      .flatMap(({ unitIds }) => unitIds),
  );
  return readArrivalSpeeds(
    reinforcementsAmong(
      terms,
      (body.rosterProjection?.units ?? []).filter(({ unitId }) =>
        sent.has(unitId),
      ),
    ),
    (version) =>
      version === undefined
        ? readServerCustomCombatDefinition
        : (id) => readServerCustomCombatDefinitionVersion(id, version),
  );
}
