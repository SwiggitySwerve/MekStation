/**
 * The battles a player can go back to. Every order is stored as it is given
 * (`matchLogStorage.ts`); this reads which of those battles are still open.
 */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { IEncounter } from '@/types/encounter';
import type {
  IGameCreatedPayload,
  IGameEvent,
  IGameUnit,
} from '@/types/gameplay';

import { getPhaseRailLabel } from '@/components/gameplay/EventLogDisplay.helpers';
import { awaitsBattle } from '@/lib/campaign/contracts/contractBattles';
import { isCoopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import { lifecycleRulesRequestHeaders } from '@/lib/campaign/persistence/lifecycleReaderGate';
import { isModeDisabled } from '@/lib/multiplayer/modeAvailability';
import { buildGameSessionRoute } from '@/pages-modules/gameplay/encounters/gameSessionRoute';
import { encounterPath } from '@/services/encounter/encounterApiPath';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';
import { EncounterStatus } from '@/types/encounter';
import { GameEventType } from '@/types/gameplay';
import { battleSides } from '@/utils/gameplay/battleSides';
import { TURN_STAGE_NAMES } from '@/utils/gameplay/turnStageNames';
import { readJson, sendRequest } from '@/utils/loadJson';
import { logger } from '@/utils/logger';

export interface IUnfinishedBattle {
  readonly id: string;
  readonly name: string;
  readonly turn: number;
  readonly phase: string;
  /** ISO time of the last order. */
  readonly lastPlayed: string;
  readonly href: string;
  readonly encounterId?: string;
}

export interface IFoundBattles {
  readonly battles: readonly IUnfinishedBattle[];
  /** The encounter or campaign of some battle could not be read. */
  readonly incomplete: boolean;
}

export interface IUnfinishedSearch {
  /** Stop once this many are found. */
  readonly limit?: number;
  /** Only battles of these encounters. */
  readonly encounterIds?: readonly string[];
}

/** So many battles are read and checked at a time. */
const BATCH = 8;

/** "Atlas AS7-D +3 more", or nothing for a side without units. */
function sideName(units: readonly IGameUnit[]): string[] {
  const [first, ...rest] = units;
  if (!first) return [];
  return [rest.length ? `${first.name} +${rest.length} more` : first.name];
}

function battleName({ encounterMeta, units }: IGameCreatedPayload): string {
  return (
    encounterMeta?.encounterName ||
    battleSides(units)
      .flatMap((side) => sideName(units.filter((unit) => unit.side === side)))
      .join(' vs ')
  );
}

function phaseName(created: IGameCreatedPayload, last: IGameEvent): string {
  return created.turnSequence === 'alternating'
    ? TURN_STAGE_NAMES[last.phase]
    : getPhaseRailLabel(last.phase);
}

/** Undefined when it was deleted; it fails when it could not be read. */
async function readRecord<T>(
  url: string,
  headers?: Record<string, string>,
): Promise<T | undefined> {
  const failed = 'A battle could not be checked';
  const response = await sendRequest(failed, url, { headers });
  if (response.status !== 404) return readJson<T>(failed, response);
  // An unread body keeps the request open.
  await response.text();
  return undefined;
}

/** A battle fought again, finished, or of a deleted encounter is over. */
async function encounterRuns(
  encounterId: string,
  matchId: string,
): Promise<boolean> {
  const encounter = (
    await readRecord<{ encounter?: IEncounter }>(encounterPath(encounterId))
  )?.encounter;
  return (
    encounter?.status === EncounterStatus.Launched &&
    encounter.gameSessionId === matchId
  );
}

/** Reads the campaign on the page, which can be ahead of the stored one. */
async function readMissions(
  campaignId: string,
): Promise<ReadonlyMap<string, Parameters<typeof awaitsBattle>[0]>> {
  const open = getCampaignStore().getState().campaign;
  if (open?.id === campaignId) return open.missions;
  const record = await readRecord<SerializedCampaign>(
    `/api/campaigns/${encodeURIComponent(campaignId)}`,
    lifecycleRulesRequestHeaders(),
  );
  return new Map(record?.body.missions);
}

/**
 * The battles of this browser that wait for the player, the last played first.
 * Of each it reads the first and the last event, its stored match, and its encounter and campaign
 * where it has them. It writes nothing.
 */
export async function findUnfinishedBattles({
  limit = Infinity,
  encounterIds,
}: IUnfinishedSearch = {}): Promise<IFoundBattles> {
  // The log carries the schemas of every battle event; no page needs them first.
  const { matchLogStorage } = await import('@/lib/p2p/matchLogStorage');
  const campaigns = new Map<string, ReturnType<typeof readMissions>>();
  const missionsOf = (campaignId: string): ReturnType<typeof readMissions> => {
    const missions = campaigns.get(campaignId) ?? readMissions(campaignId);
    campaigns.set(campaignId, missions);
    return missions;
  };

  const check = async ({
    matchId,
    lastActivity,
  }: {
    readonly matchId: string;
    readonly lastActivity: string;
  }): Promise<IUnfinishedBattle | null> => {
    const ends = await matchLogStorage.getFirstAndLastEvent(matchId);
    if (!ends) return null;
    const [first, last] = ends;
    if (
      first.type !== GameEventType.GameCreated ||
      last.type === GameEventType.GameEnded
    )
      return null;
    const created = first.payload as IGameCreatedPayload;
    const { encounterId, campaignId, contractId, scenarioId } = created.config;
    if (encounterIds && !encounterIds.includes(encounterId ?? '')) return null;
    if (encounterId) {
      if (!(await encounterRuns(encounterId, matchId))) return null;
      if (
        campaignId &&
        contractId &&
        !awaitsBattle(
          (await missionsOf(campaignId)).get(contractId),
          encounterId,
        )
      )
        return null;
    }
    const watched = (await matchLogStorage.getMatchMetadata(matchId))?.watched;
    return {
      id: matchId,
      name: battleName(created),
      turn: Math.max(last.turn, 1),
      phase: phaseName(created, last),
      lastPlayed: lastActivity,
      href: buildGameSessionRoute(
        matchId,
        { campaignId, contractId, scenarioId },
        watched,
      ),
      ...(encounterId ? { encounterId } : {}),
    };
  };

  const active = (await matchLogStorage.getActiveMatches()).filter(
    ({ matchId }) =>
      !(matchId.startsWith('p2p-') && isModeDisabled('p2p')) &&
      !isCoopMissionMatchId(matchId),
  );
  let incomplete = false;
  const found: IUnfinishedBattle[] = [];
  for (let at = 0; at < active.length && found.length < limit; at += BATCH) {
    const checked = await Promise.all(
      active.slice(at, at + BATCH).map((match) =>
        check(match).catch((error: unknown) => {
          logger.warn('An unfinished battle could not be checked', error);
          incomplete = true;
          return null;
        }),
      ),
    );
    found.push(...checked.filter((battle) => battle !== null));
  }
  return { battles: found.slice(0, limit), incomplete };
}
