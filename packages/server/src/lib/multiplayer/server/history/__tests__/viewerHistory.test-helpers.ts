/** Journal appends for the viewer history suites. Not a test file. */
import type {
  IAppendEventBatch,
  IEventJournal,
  IStoredEvent,
} from '@/lib/events/journal/EventJournalContract';

import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';

/** Returns an append of one event to the given stream that yields its row. */
export function historyAppender(stream: {
  readonly streamType: string;
  readonly streamId: string;
  readonly principal: IAppendEventBatch['principal'];
  readonly occurredAt: string;
}) {
  return async (
    journal: IEventJournal,
    spec: {
      readonly expectedRevision: number;
      readonly eventType: string;
      readonly payload: { readonly [key: string]: string };
      readonly commandId: string;
    },
  ): Promise<IStoredEvent> => {
    const result = await journal.append({
      streamType: stream.streamType,
      streamId: stream.streamId,
      expectedBranchId: ROOT_EVENT_BRANCH_ID,
      expectedRevision: spec.expectedRevision,
      commandId: spec.commandId,
      principal: stream.principal,
      events: [
        {
          eventId: `${spec.commandId}-event`,
          eventType: spec.eventType,
          eventVersion: 1,
          correlationId: `correlation-${spec.commandId}`,
          causationEventIds: [],
          occurredAt: stream.occurredAt,
          payload: spec.payload,
          entityRefs: [],
        },
      ],
    });
    if (result.kind !== 'committed') {
      throw new Error(`expected committed append, got ${result.kind}`);
    }
    const stored = result.events[0];
    if (stored === undefined) throw new Error('append produced no event');
    return stored;
  };
}
