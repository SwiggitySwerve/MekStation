import type {
  IEncounterReplayManifestEntry,
  IQuickReplayManifestEntry,
  IReplayManifestEntry,
  ISwarmReplayManifestEntry,
} from '@/lib/replay-library/types';
import type { ScenarioTemplateType } from '@/types/encounter/EncounterInterfaces';

import { replayCampaignLink } from '@/lib/replay-library/eventMetadata';
import { recordedForceSummaries } from '@/lib/replay-library/forceSummary';
import { GameSide, ReplaySource } from '@/types/gameplay';
import { logger } from '@/utils/logger';

import type { IDerivedBaseFields, IFileSummary } from './backfill-scan.types';

export function buildSwarmEntry(
  gameId: string,
  baseFields: IDerivedBaseFields,
): ISwarmReplayManifestEntry {
  return {
    id: gameId,
    replaySource: ReplaySource.Swarm,
    path: baseFields.path,
    createdAt: baseFields.createdAt,
    turns: baseFields.turns,
    winner: baseFields.winner,
    bvTotal: baseFields.bvTotal,
    configName: '',
    seed: 0,
    batchTimestamp: baseFields.createdAt,
  };
}

export function buildQuickEntry(
  gameId: string,
  baseFields: IDerivedBaseFields,
): IQuickReplayManifestEntry {
  return {
    id: gameId,
    replaySource: ReplaySource.Quick,
    path: baseFields.path,
    createdAt: baseFields.createdAt,
    turns: baseFields.turns,
    winner: baseFields.winner,
    bvTotal: baseFields.bvTotal,
    playerSide: GameSide.Player,
    aiVariant: 'unknown',
  };
}

export function buildEncounterEntry(
  gameId: string,
  baseFields: IDerivedBaseFields,
  summary: IFileSummary,
): IEncounterReplayManifestEntry {
  const created = summary.gameCreated;
  const meta = (created?.payload as { encounterMeta?: unknown } | undefined)
    ?.encounterMeta as
    | {
        encounterId?: string;
        encounterName?: string;
        templateType?: ScenarioTemplateType | null;
        playerForceSummary?: string;
        opponentSummary?: string;
      }
    | undefined;
  if (!meta) {
    logger.debug(
      '[replay-library] backfill encounter entry missing encounterMeta - using fallbacks',
      { gameId },
    );
  }
  const campaign = replayCampaignLink(created);
  return {
    id: gameId,
    replaySource: ReplaySource.Encounter,
    path: baseFields.path,
    createdAt: baseFields.createdAt,
    turns: baseFields.turns,
    winner: baseFields.winner,
    bvTotal: baseFields.bvTotal,
    encounterId: meta?.encounterId ?? '',
    encounterName: meta?.encounterName ?? '',
    templateType: meta?.templateType === undefined ? null : meta.templateType,
    ...recordedForceSummaries(created, meta),
    ...(campaign ? { campaign } : {}),
  };
}

export function buildPlaceholderEntry(
  gameId: string,
  source: ReplaySource.PvP | ReplaySource.Campaign,
  baseFields: IDerivedBaseFields,
): IReplayManifestEntry {
  if (source === ReplaySource.PvP) {
    return {
      id: gameId,
      replaySource: ReplaySource.PvP,
      path: baseFields.path,
      createdAt: baseFields.createdAt,
      turns: baseFields.turns,
      winner: baseFields.winner,
      bvTotal: baseFields.bvTotal,
      opponentName: '',
      matchId: '',
    };
  }
  return {
    id: gameId,
    replaySource: ReplaySource.Campaign,
    path: baseFields.path,
    createdAt: baseFields.createdAt,
    turns: baseFields.turns,
    winner: baseFields.winner,
    bvTotal: baseFields.bvTotal,
    campaignId: '',
    missionId: '',
    difficulty: '',
  };
}
