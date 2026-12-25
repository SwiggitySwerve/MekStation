/**
 * The server's own save of a finished battle it ran. The caller passes its
 * stored events, never a client's upload, and decides whether they may be
 * shown.
 */
import type { IPvPReplayManifestEntry } from '@/lib/replay-library/types';
import type { ScenarioTemplateType } from '@/types/encounter';
import type { IEncounterMeta, IGameEvent, IGameState } from '@/types/gameplay';

import { replayLibraryImage } from '@/lib/events/replay/ReplayEventAcceptance';
import {
  replayBvTotal,
  replayTurnCount,
} from '@/lib/replay-library/eventMetadata';
import { GameSide, ReplaySource } from '@/types/gameplay';
import { serializeEvent } from '@/utils/gameplay/gameEvents/serialization';
import { itemAt } from '@/utils/indexed';

import { isReplayId } from './deleteReplay';
import { replayLibraryRoot } from './libraryRoot';
import { persistEncounterGame } from './persistEncounterGame';
import { shouldPersistToDisk } from './shouldPersistToDisk';

/**
 * The library keys entries by match id, so saving again keeps one entry. False
 * when this process writes no files. Throws when an event is unreadable or the
 * files cannot be written.
 */
export async function publishServerReplay(
  events: readonly IGameEvent[],
  state: IGameState,
  encounter: IEncounterMeta,
  endedAt?: string,
): Promise<boolean> {
  const { persisted } = await persistEncounterGame({
    ...encounter,
    // Both callers copy this from the encounter's own template.
    templateType: encounter.templateType as ScenarioTemplateType | null,
    gameId: itemAt(events, 0).gameId,
    events: events.map(replayLibraryImage),
    winner: state.result?.winner ?? null,
    createdAt: endedAt,
  });
  return persisted;
}

/**
 * The same save for a match between players: the recording goes to `pvp/` and
 * the entry names both sides. The entry is dated by the battle's last event.
 */
export async function publishPvPReplay(
  events: readonly IGameEvent[],
  state: IGameState,
  sides: Pick<
    IPvPReplayManifestEntry,
    'playerName' | 'opponentName' | 'winnerName'
  >,
): Promise<boolean> {
  if (!shouldPersistToDisk(false)) return false;
  const { gameId } = itemAt(events, 0);
  if (!isReplayId(gameId))
    throw new Error('The match id cannot name a replay file');
  const body = events
    .map((event) =>
      serializeEvent({
        replaySource: ReplaySource.PvP,
        ...replayLibraryImage(event),
      }),
    )
    .join('\n');

  const { mkdir, writeFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const { appendManifestEntry } =
    await import('@/lib/replay-library/index-writer');
  const folder = path.resolve(
    replayLibraryRoot(),
    'simulation-reports',
    ReplaySource.PvP,
  );
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, `${gameId}.jsonl`), body, 'utf-8');

  const winner = state.result?.winner;
  await appendManifestEntry({
    id: gameId,
    replaySource: ReplaySource.PvP,
    path: `${ReplaySource.PvP}/${gameId}.jsonl`,
    createdAt: itemAt(events, events.length - 1).timestamp,
    turns: replayTurnCount(events),
    winner:
      winner === GameSide.Player || winner === GameSide.Opponent
        ? winner
        : null,
    bvTotal: replayBvTotal(events[0]) ?? null,
    matchId: gameId,
    ...sides,
  });
  return true;
}
