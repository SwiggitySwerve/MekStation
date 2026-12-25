/**
 * U98 equivalence row: what a live grant session delivers
 * is byte-identical to a fresh full projection of the journal.
 *
 * The U89 harness setup (real SQLite on a temp file, a journal-native
 * campaign, the co-op host in the shared registry, the GM and a grantee
 * bound as server.js binds them, the grantee by grant token). The live
 * session's delivery pages are read off the grantee's socket. After
 * each step the captured items must serialise exactly as the items a fresh
 * projectCampaignStreamForGrant (no kept position, a null cursor)
 * returns. The steps: a batch of
 * 600 events committed at once (a read of it crosses the 500-row page
 * boundary), a checkpoint adoption through the host PUT, a participant
 * removal committed with a gm-scoped fact the guest may not see, and a
 * second adoption.
 */

import type { UnsequencedCampaignEvent } from '@/lib/multiplayer/server/CampaignMatchHostIntent';

import {
  createJournalNative,
  useTempCampaignDatabase,
} from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { projectCampaignStreamForGrant } from '@/lib/campaign/delivery/projectCampaignStreamForGrant';
import { mintVerifiedPrincipal } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import { createCampaignGrantChannelDepsFromSqlite } from '@/lib/multiplayer/server/campaignGrantChannelDeps';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { nowIso } from '@/types/multiplayer/Protocol';

import {
  GRANTEE,
  HOST,
  MATCH_ID,
  ROOM,
  clearMeasurement,
  hostPut,
  joined,
  joinedByGrant,
  seed,
} from './campaignHostIntentServerTime.test-helpers';

/** Resolves once `read()` answered the same value for 500 ms (20 ms polls), or after 20 s. */
async function quiet(read: () => number): Promise<void> {
  const deadline = Date.now() + 20_000;
  let last = read();
  let stable = 0;
  while (stable < 25 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    const value = read();
    stable = value === last ? stable + 1 : 0;
    last = value;
  }
}

/** `size` FundsChanged events of +1/-1 from `balance`. */
function fundsBatch(
  campaignId: string,
  balance: number,
  size: number,
): UnsequencedCampaignEvent[] {
  return Array.from({ length: size }, (_, index) => ({
    type: 'FundsChanged' as const,
    campaignId,
    authorPlayerId: HOST,
    ts: nowIso(),
    scope: 'campaign' as const,
    payload: {
      delta: index % 2 === 0 ? 1 : -1,
      reason: 'u98 batch',
      balance: balance + (index % 2 === 0 ? 1 : 0),
    },
  }));
}

describe('U98 grant wake: the live session equals a fresh full projection', () => {
  useTempCampaignDatabase('u98-grant-equivalence-');

  afterEach(() => {
    clearMeasurement();
    _resetCampaignHostRegistry();
  });

  it('after a 600-event batch, an adoption, a removal and a second adoption', async () => {
    const id = 'u98-equivalence';
    const { record } = await createJournalNative(id);
    const entry = await getCampaignHostRegistry().register(MATCH_ID, {
      campaignId: id,
      hostPlayerId: HOST,
      roomCode: ROOM,
      state: authoritativeStateFromSerializedCampaign(record),
    });
    await seed(entry, 20);
    await joined(HOST, 'host');
    const { socket, grantId } = await joinedByGrant(id);
    /** Every item the live session sent, in order. */
    const delivered = () =>
      socket.sent.flatMap(({ frame }) =>
        frame.kind === 'CampaignGrantDelivery' ? frame.items : [],
      );

    const channel = createCampaignGrantChannelDepsFromSqlite({
      clock: nowIso,
      nowMs: () => Date.parse(nowIso()),
      nowIso,
    });

    const steps: Record<string, unknown>[] = [];
    const compare = async (step: string): Promise<void> => {
      await quiet(() => delivered().length);
      const full = await projectCampaignStreamForGrant(channel.projectDeps, {
        principal: mintVerifiedPrincipal(GRANTEE),
        grantId,
        cursor: null,
      });
      if (full.kind !== 'page') throw new Error(full.kind);
      steps.push({ step, delivered: delivered().length });
      expect({ step, items: JSON.stringify(delivered()) }).toEqual({
        step,
        items: JSON.stringify(full.items),
      });
    };

    await entry.host._commitEventsForTests(
      fundsBatch(id, entry.host.getState().balance, 600),
    );
    await compare('batch of 600');

    expect((await hostPut(id)).putStatus).toBe(200);
    await compare('checkpoint adoption');

    await entry.host._commitEventsForTests([
      {
        type: 'ParticipantRemoved',
        campaignId: id,
        authorPlayerId: HOST,
        ts: nowIso(),
        scope: 'campaign',
        payload: { participantId: 'pid_removed', reason: 'u98 removal' },
      },
      {
        type: 'SalvageAllocated',
        campaignId: id,
        authorPlayerId: HOST,
        ts: nowIso(),
        scope: 'gm',
        payload: {
          value: 0,
          poolRemaining: entry.host.getState().salvagePool,
        },
      },
    ]);
    await compare('participant removal');

    expect((await hostPut(id)).putStatus).toBe(200);
    await compare('second checkpoint adoption');

    // Recorded for the receipt when the rows directory is set.
    if (process.env.U98_EQUIVALENCE_OUT) {
      const { writeFile } = await import('node:fs/promises');
      await writeFile(
        process.env.U98_EQUIVALENCE_OUT,
        JSON.stringify({ steps }, null, 2),
      );
    }
    expect(delivered().length).toBeGreaterThan(600);
  }, 120_000);
});
