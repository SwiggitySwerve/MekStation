import type Database from 'better-sqlite3';

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { campaignBranchSegmentReader } from '@/lib/campaign/rebuild/campaignBranchSegmentReader';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { digestReplayCheckpointState } from '@/lib/events/replay/ReplayCheckpointCompatibility';
import { ReplayProjector } from '@/lib/events/replay/ReplayProjectorRegistry';
import { SQLiteService } from '@/services/persistence/SQLiteService';

import type {
  IBranchSegmentReader,
  IResolvedBranchPath,
} from '../EventHistoryBranchResolver';
import type { IVerifiedCandidatePath } from '../EventHistoryCandidateVerification';

import {
  materializeBranchPath,
  resolveBranchPath,
} from '../EventHistoryBranchResolver';
import {
  digestBranchPath,
  verifyCandidatePath,
} from '../EventHistoryCandidateVerification';
import {
  registry,
  seedProbeStream,
  codeOfAsync,
} from './eventHistorySeed.test-helpers';

const STREAM = { streamType: 'match', streamId: 'stream-1' } as const;
const AT = '2026-09-02T00:00:00.000Z';

interface IProbeState {
  readonly damage: number;
  readonly seen: number;
}

type ProbePayload = { readonly amount: number };

const projector = (): ReplayProjector<IProbeState> =>
  new ReplayProjector<IProbeState>({
    projectorId: 'candidate.verification.probe',
    projectorVersion: 1,
    initialState: () => ({ damage: 0, seen: 0 }),
    decisions: [
      {
        eventType: 'probe_damage',
        decision: {
          kind: 'apply',
          apply: (state, event) => ({
            damage: state.damage + (event.payload as ProbePayload).amount,
            seen: state.seen + 1,
          }),
        },
      },
    ],
  });

describe('verifyCandidatePath', () => {
  let dir: string;
  let service: SQLiteService;
  let db: Database.Database;
  let head: IResolvedBranchPath;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'candidate-verification-'));
    service = new SQLiteService({ path: path.join(dir, 'verify.db') });
    service.initialize();
    db = service.getDatabase();
    await seedStream();
  });

  afterEach(async () => {
    service.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  function branches(): SQLiteEventHistoryBranchStore {
    return new SQLiteEventHistoryBranchStore(db);
  }

  function journal(): SQLiteEventJournal<ProbePayload> {
    return new SQLiteEventJournal<ProbePayload>(db, () => AT);
  }

  /** The seeded probe stream, resolved at its head. */
  async function seedStream(): Promise<void> {
    await seedProbeStream(db, AT);
    head = resolveBranchPath(branches(), STREAM, 'root', 4);
  }

  function reader(): ReturnType<
    typeof campaignBranchSegmentReader<ProbePayload>
  > {
    return campaignBranchSegmentReader(journal());
  }

  async function verify(): Promise<IVerifiedCandidatePath<IProbeState>> {
    return verifyCandidatePath(reader(), head, {
      registry,
      projector: projector(),
    });
  }

  it('verifies the candidate path and folds it to a state and digest', async () => {
    const verified = await verify();

    expect(verified.events.map((event) => event.eventId)).toEqual([
      'event-1',
      'event-2',
      'event-3',
      'event-4',
    ]);
    // 1 + 2 + 3 + 4, so the projector genuinely ran over every event.
    expect(verified.state).toEqual({ damage: 10, seen: 4 });
    expect(verified.stateDigest).toBe(
      digestReplayCheckpointState(verified.state),
    );
    expect(verified.pathDigest).toBe(digestBranchPath(verified.events));
  });

  it('digests the chain, not just the identities, so a relinked history differs', async () => {
    // Two histories with the SAME event ids, revisions and versions, whose
    // digest chain differs. If the path digest covered only identities
    // these would compare equal, and a candidate whose chain was relinked
    // underneath it would pass the determinism check unnoticed. Without
    // this row the digest-drops-the-chain mutant survives - every other
    // row varies the ids or the count as well.
    const base = await materializeBranchPath(reader(), head);
    const relinked = base.map((event) => ({
      ...event,
      eventDigest: `f${event.eventDigest.slice(1)}`,
      previousStreamEventDigest:
        event.previousStreamEventDigest === null
          ? null
          : `f${event.previousStreamEventDigest.slice(1)}`,
    }));

    expect(relinked.map((event) => event.eventId)).toEqual(
      base.map((event) => event.eventId),
    );
    expect(relinked.map((event) => event.streamRevision)).toEqual(
      base.map((event) => event.streamRevision),
    );
    expect(digestBranchPath(relinked)).not.toBe(digestBranchPath(base));
  });

  it('is deterministic: the same head verified twice is byte-identical', async () => {
    const first = await verify();
    const second = await verify();

    expect(second.pathDigest).toBe(first.pathDigest);
    expect(second.stateDigest).toBe(first.stateDigest);
    expect(second.events).toEqual(first.events);
    expect(second.state).toEqual(first.state);
  });

  it('refuses a reader that answers the same head differently twice', async () => {
    // Verification materialises TWICE and compares. A reader whose second
    // answer differs is not a slow reader, it is a reader that cannot be
    // replayed from - and a candidate built on it would activate history
    // nobody can reproduce.
    let call = 0;
    const flapping: IBranchSegmentReader<
      Awaited<ReturnType<ReturnType<typeof reader>['read']>>[number]
    > = {
      read: async (stream, segment) => {
        const events = await reader().read(stream, segment);
        call += 1;
        return call === 1 ? events : events.slice(0, -1);
      },
    };
    expect(
      await codeOfAsync(() =>
        verifyCandidatePath(flapping, head, {
          registry,
          projector: projector(),
        }),
      ),
    ).toBe('branch-integrity');
  });
});
