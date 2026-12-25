/**
 * What the home door tells a friend's own MekStation about its game: the
 * build and the signing key, which battles there are, and their records.
 */

import type {
  DoorRecordAnswer,
  IDoorGameInfo,
} from '@/lib/multiplayer/homeDoorGame';

import {
  APP_VERSION,
  catalogFingerprint,
  rulesFingerprint,
} from '@/constants/appVersion';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';

import type { IDoorGame } from './homeDoorPolicy';

const RECORD = /^\/api\/door\/record\/([\w-]+)\/(\d{1,7})$/;

/** Whether this match is the battle, or one of the campaign's battles. */
export async function isGameBattle(
  matchId: string,
  game: IDoorGame,
): Promise<boolean> {
  if (!game.campaignId) return matchId === game.matchId;
  const meta = await getDefaultMatchStore()
    .getMatchMeta(matchId)
    .catch(() => null);
  return meta?.coopMission?.sessionId === game.matchId;
}

export async function doorGameInfo(game: IDoorGame): Promise<IDoorGameInfo> {
  const store = getDefaultMatchStore();
  const battles = game.campaignId
    ? (await store.listMatches())
        .filter(({ coopMission }) => coopMission?.sessionId === game.matchId)
        .map(({ matchId }) => matchId)
    : [game.matchId];
  return {
    kind: game.campaignId ? 'campaign' : 'battle',
    matchId: game.matchId,
    roomCode: game.roomCode,
    campaignId: game.campaignId ?? null,
    build: {
      appVersion: APP_VERSION,
      rulesFingerprint: rulesFingerprint() ?? null,
      catalogFingerprint: catalogFingerprint() ?? null,
    },
    recordKey: store.recordKey?.() ?? null,
    battles,
  };
}

/** The page of the record this path names, or null when it names no battle of the game. */
export async function doorRecord(
  path: string,
  game: IDoorGame,
): Promise<DoorRecordAnswer | null> {
  const [, matchId, from] = RECORD.exec(path) ?? [];
  if (!matchId || !(await isGameBattle(matchId, game))) return null;
  return (
    getDefaultMatchStore().matchRecordPage?.(matchId, Number(from)) ?? {
      kind: 'refused',
      reason: 'not-held',
      sequence: null,
      message: 'This computer keeps no signed record of the battle.',
    }
  );
}

/** Whether the path asks for a record at all; which one is judged later. */
export const isRecordPath = (path: string): boolean => RECORD.test(path);
