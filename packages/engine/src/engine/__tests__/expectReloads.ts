/** The battle's events read back as a saved log and folded again. */
import type { IGameEvent, IGameSession } from '@/types/gameplay';

import { acceptAttributedReplayEvent } from '@/lib/events/replay/ReplayEventAcceptance';
import { bindLegacyJsonImage } from '@/lib/events/replay/ReplayLegacySourceAdapters';
import { prepareEventForSerialization } from '@/utils/gameplay/gameEvents/serialization';
import { deriveState } from '@/utils/gameplay/gameState';

export function expectReloads(session: IGameSession): void {
  const { id, events, currentState } = session;
  const stored = events.map(
    (event) =>
      JSON.parse(
        JSON.stringify(prepareEventForSerialization(event)),
      ) as IGameEvent,
  );
  expect(deriveState(id, stored)).toEqual(currentState);
  for (const event of stored) {
    expect(() =>
      acceptAttributedReplayEvent(
        bindLegacyJsonImage('match-log-idb', 2, event),
        'match-log-idb',
      ),
    ).not.toThrow();
  }
}
