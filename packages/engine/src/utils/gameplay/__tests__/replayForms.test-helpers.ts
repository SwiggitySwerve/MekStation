import type { IGameEvent, IGameSession } from '@/types/gameplay';

import { hydrateGameSessionFromEvents } from '../gameSessionCore';
import { replayToSequence } from '../gameSessionReplay';

/** The session rebuilt from its events after a JSON round trip. */
export function rebuild(session: IGameSession, events = session.events) {
  return hydrateGameSessionFromEvents(
    session.id,
    JSON.parse(JSON.stringify(events)) as IGameEvent[],
  );
}

/** The live session, its JSON rebuild and its replay to the last event. */
export function replayForms(
  session: IGameSession,
  missingLog: string,
): IGameSession[] {
  const last = session.events.at(-1);
  if (!last) throw new Error(missingLog);
  return [
    session,
    rebuild(session),
    { ...session, currentState: replayToSequence(session, last.sequence) },
  ];
}
