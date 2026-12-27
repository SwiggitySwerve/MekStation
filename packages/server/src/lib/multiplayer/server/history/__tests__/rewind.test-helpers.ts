/**
 * The journal the rewind preview and commit suites share: four probe events,
 * as two orders of two, in a migrated SQLite. Not a test file.
 */
import type Database from 'better-sqlite3';

import type { IGmAuthorityContext } from '@/types/interventions';

import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { ReplayProjector } from '@/lib/events/replay/ReplayProjectorRegistry';
import { ReplaySchemaRegistry } from '@/lib/events/replay/ReplaySchemaRegistry';

export const MATCH_ID = 'stream-1';
export const STREAM = { streamType: 'match', streamId: MATCH_ID } as const;
export const AT = '2026-09-02T00:00:00.000Z';
export const HEAD_REVISION = 4;
export const TARGET_REVISION = 2;
export const TTL_MS = 30_000;
export const VIEWERS = ['gm', 'player-1', 'player-2'] as const;

export type ProbePayload = { readonly amount: number };
export interface IProbeState {
  readonly damage: number;
}

export const REGISTRY = new ReplaySchemaRegistry({
  events: [
    {
      eventType: 'probe_damage',
      targetSchemaVersion: 1,
      schemas: [
        {
          schemaVersion: 1,
          schemaId: 'probe.damage.v1',
          parse: (payload: unknown) => payload,
        },
      ],
      transitions: [],
    },
  ],
});

export const projector = (): ReplayProjector<IProbeState> =>
  new ReplayProjector<IProbeState>({
    projectorId: 'rewind.probe',
    projectorVersion: 1,
    initialState: () => ({ damage: 0 }),
    decisions: [
      {
        eventType: 'probe_damage',
        decision: {
          kind: 'apply',
          apply: (state, event) => ({
            damage: state.damage + (event.payload as ProbePayload).amount,
          }),
        },
      },
    ],
  });

export function gmAuthority(
  role: IGmAuthorityContext['role'] = 'gm',
  actorId = 'gm-1',
): IGmAuthorityContext {
  return {
    actorId,
    role,
    gameId: MATCH_ID,
    ownedStateRefs: [`game:${MATCH_ID}`],
  };
}

/** The stores over the database `database` returns at the time of each call. */
export function rewindStores(database: () => Database.Database) {
  const branches = (): SQLiteEventHistoryBranchStore =>
    new SQLiteEventHistoryBranchStore(database());
  const journal = (): SQLiteEventJournal<ProbePayload> =>
    new SQLiteEventJournal<ProbePayload>(database(), () => AT);

  /**
   * Appends the four events through the shipped writer and asserts the first
   * append installed exactly one effective genesis branch and one effective
   * head, without a global backfill.
   */
  async function seedJournal(): Promise<void> {
    // Two orders, the first ending at the revision the rows rewind to.
    for (const [commandId, indexes] of [
      ['command-1', [1, 2]],
      ['command-2', [3, 4]],
    ] as const) {
      const result = await journal().append({
        ...STREAM,
        expectedBranchId: 'root',
        expectedRevision: indexes[0] - 1,
        commandId,
        principal: {
          actorKind: 'human',
          actorId: 'player-1',
          authorityType: 'host',
          authorityId: 'host-1',
        },
        events: indexes.map((index) => ({
          eventId: `event-${index}`,
          eventType: 'probe_damage',
          eventVersion: 1,
          correlationId: 'correlation-1',
          causationEventIds: [],
          occurredAt: AT,
          payload: { amount: index },
          entityRefs: [
            { entityType: 'unit', entityId: 'unit-a', role: 'subject' },
          ],
        })),
      });
      expect(result.kind).toBe('committed');
    }
    expect(branches().listBranches(STREAM)).toMatchObject([
      { branchId: 'root', ancestorDepth: 0, status: 'effective' },
    ]);
    expect(branches().readEffectiveHead(STREAM)).toMatchObject({
      branchId: 'root',
      effectiveGeneration: 1,
    });
  }

  function headDigest(revision: number): string {
    return (
      database()
        .prepare(
          `SELECT event_digest AS digest FROM event_journal_events
            WHERE stream_id = ? AND stream_revision = ?`,
        )
        .get(MATCH_ID, revision) as { readonly digest: string }
    ).digest;
  }

  return { branches, journal, seedJournal, headDigest };
}
