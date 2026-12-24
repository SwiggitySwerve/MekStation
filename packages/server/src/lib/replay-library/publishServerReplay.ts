/**
 * The server's own save of a finished battle it ran. The caller passes its
 * stored events, never a client's upload, and decides whether they may be
 * shown.
 */
import type { ScenarioTemplateType } from '@/types/encounter';
import type { IEncounterMeta, IGameEvent, IGameState } from '@/types/gameplay';

import { replayLibraryImage } from '@/lib/events/replay/ReplayEventAcceptance';
import { itemAt } from '@/utils/indexed';

import { persistEncounterGame } from './persistEncounterGame';

/**
 * The library keys entries by match id, so saving again keeps one entry.
 * Throws when an event is unreadable or the files cannot be written.
 */
export async function publishServerReplay(
  events: readonly IGameEvent[],
  state: IGameState,
  encounter: IEncounterMeta,
): Promise<void> {
  await persistEncounterGame({
    ...encounter,
    // Both callers copy this from the encounter's own template.
    templateType: encounter.templateType as ScenarioTemplateType | null,
    gameId: itemAt(events, 0).gameId,
    events: events.map(replayLibraryImage),
    winner: state.result?.winner ?? null,
  });
}
