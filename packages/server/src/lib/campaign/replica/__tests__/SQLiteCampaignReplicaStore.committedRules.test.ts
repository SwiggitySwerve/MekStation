/**
 * Replica-owned committed-rules facts.
 *
 * A fact records the public committed rules a delivered page carried at the
 * stored head, in the grant's own rules stream. It never touches the item
 * stream, never outruns the stored items, is skipped when the reader would
 * already answer it, holds only rules the strict committed-rules schema
 * accepts, survives a restart, and reaches only a reader that asks for it.
 * @spec openspec/specs/campaign-replication/spec.md
 */

import type { ICampaignGrantDeliveryItem } from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type { ICampaignReplicaCommittedRules } from '@/lib/campaign/replica/campaignReplicaTypes';
import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';

import { foldCampaignGrantDeliveryItems } from '@/lib/campaign/delivery/foldCampaignGrantDelivery';
import {
  campaignReplicaRulesStreamId,
  latestCampaignReplicaRules,
} from '@/lib/campaign/replica/campaignReplicaCommittedRules';
import { CAMPAIGN_REPLICA_STREAM_TYPE } from '@/lib/campaign/replica/campaignReplicaTypes';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import {
  CAMPAIGN_ID,
  EPOCH_A,
  EPOCH_B,
  GRANT_ID,
  REPLICA_EVENT_TS,
  closeCampaignReplicaHarness,
  countJournalStream,
  openCampaignReplicaHarness,
  replicaFundsPage,
  restartCampaignReplicaHarness,
  type ICampaignReplicaHarness,
} from './replicaTestHarness';

function rules(revision: number): CampaignHouseRules {
  return {
    baseId: 'mekstation',
    baseVersion: 1,
    revision,
    overrides: { rangedPenaltyPerWound: 0 },
  };
}

function fact(
  throughDeliverySequence: number,
  houseRules: CampaignHouseRules | undefined,
  deliveryEpochId = EPOCH_A,
): ICampaignReplicaCommittedRules {
  return { deliveryEpochId, throughDeliverySequence, houseRules };
}

function snapshotItem(
  deliverySequence: number,
  houseRules: CampaignHouseRules,
): ICampaignGrantDeliveryItem {
  return {
    deliverySequence,
    event: {
      type: 'CampaignSnapshotPublished',
      campaignId: CAMPAIGN_ID,
      ts: REPLICA_EVENT_TS,
      authorPlayerId: 'pid-host',
      scope: 'campaign',
      payload: {
        state: { ...createEmptyCampaignState(CAMPAIGN_ID), houseRules },
      },
    },
  };
}

const RULES_STREAM = campaignReplicaRulesStreamId(CAMPAIGN_ID, GRANT_ID);
const ITEM_STREAM = `${CAMPAIGN_ID}#${GRANT_ID}`;

/** Stored item rows (bytes and digests), to prove facts never touch them. */
function itemRows(): readonly unknown[] {
  return getSQLiteService()
    .getDatabase()
    .prepare(
      `SELECT stream_revision, payload_json, event_digest
       FROM event_journal_events
       WHERE stream_type = ? AND stream_id = ?
       ORDER BY stream_revision`,
    )
    .all(CAMPAIGN_REPLICA_STREAM_TYPE, ITEM_STREAM);
}

/** The fact a reader is handed, captured through a recording fold. */
async function readFact(
  harness: ICampaignReplicaHarness,
): Promise<ICampaignReplicaCommittedRules | undefined> {
  let seen: ICampaignReplicaCommittedRules | undefined;
  await harness.store.readReplicaState(
    CAMPAIGN_ID,
    GRANT_ID,
    function (campaignId, items, committedRules) {
      seen = committedRules;
      return foldCampaignGrantDeliveryItems(campaignId, items);
    },
  );
  return seen;
}

describe('SQLiteCampaignReplicaStore committed-rules facts', () => {
  let harness: ICampaignReplicaHarness;

  beforeEach(async () => {
    harness = await openCampaignReplicaHarness();
    await harness.store.ingest(CAMPAIGN_ID, GRANT_ID, {
      deliveryEpochId: EPOCH_A,
      items: replicaFundsPage(CAMPAIGN_ID, 1, 2),
    });
  });

  afterEach(async () => {
    await closeCampaignReplicaHarness(harness);
  });

  it('records at the stored head in its own stream and leaves items alone', async () => {
    const before = itemRows();
    const plain = await harness.store.readReplicaState(CAMPAIGN_ID, GRANT_ID);

    await expect(
      harness.store.recordCommittedRules(
        CAMPAIGN_ID,
        GRANT_ID,
        fact(2, rules(3)),
      ),
    ).resolves.toEqual({ kind: 'recorded' });

    expect(itemRows()).toEqual(before);
    expect(countJournalStream(CAMPAIGN_REPLICA_STREAM_TYPE, RULES_STREAM)).toBe(
      1,
    );
    await expect(readFact(harness)).resolves.toEqual(fact(2, rules(3)));
    // The plain fold ignores the fact: generic readers are unchanged.
    await expect(
      harness.store.readReplicaState(CAMPAIGN_ID, GRANT_ID),
    ).resolves.toEqual(plain);
    await expect(
      harness.store.verifyChain(CAMPAIGN_ID, GRANT_ID),
    ).resolves.toEqual({ kind: 'valid', eventCount: 2 });
    await expect(
      harness.store.lastCursor(CAMPAIGN_ID, GRANT_ID),
    ).resolves.toEqual({ deliveryEpochId: EPOCH_A, afterSequence: 2 });
  });

  it('refuses a fact that does not name the stored head', async () => {
    for (const refused of [
      fact(1, rules(3)),
      fact(3, rules(3)),
      fact(2, rules(3), EPOCH_B),
    ]) {
      await expect(
        harness.store.recordCommittedRules(CAMPAIGN_ID, GRANT_ID, refused),
      ).resolves.toEqual({ kind: 'not-at-head' });
    }
    expect(countJournalStream(CAMPAIGN_REPLICA_STREAM_TYPE, RULES_STREAM)).toBe(
      0,
    );
    await expect(readFact(harness)).resolves.toBeUndefined();
  });

  it('skips rules the reader already answers and records a change or clear', async () => {
    const store = harness.store;
    await store.recordCommittedRules(CAMPAIGN_ID, GRANT_ID, fact(2, rules(3)));
    await expect(
      store.recordCommittedRules(CAMPAIGN_ID, GRANT_ID, fact(2, rules(3))),
    ).resolves.toEqual({ kind: 'unchanged' });

    await store.ingest(CAMPAIGN_ID, GRANT_ID, {
      deliveryEpochId: EPOCH_A,
      items: replicaFundsPage(CAMPAIGN_ID, 3, 1),
    });
    await expect(
      store.recordCommittedRules(CAMPAIGN_ID, GRANT_ID, fact(3, rules(3))),
    ).resolves.toEqual({ kind: 'unchanged' });

    await expect(
      store.recordCommittedRules(CAMPAIGN_ID, GRANT_ID, fact(3, undefined)),
    ).resolves.toEqual({ kind: 'recorded' });
    await expect(readFact(harness)).resolves.toEqual(fact(3, undefined));
    expect(countJournalStream(CAMPAIGN_REPLICA_STREAM_TYPE, RULES_STREAM)).toBe(
      2,
    );
  });

  it('re-anchors equal rules after a snapshot row stored past the fact', async () => {
    const store = harness.store;
    await store.recordCommittedRules(CAMPAIGN_ID, GRANT_ID, fact(2, rules(3)));
    await store.ingest(CAMPAIGN_ID, GRANT_ID, {
      deliveryEpochId: EPOCH_A,
      items: [snapshotItem(3, rules(5))],
    });
    // The snapshot row would otherwise decide the reader's answer.
    await expect(
      store.recordCommittedRules(CAMPAIGN_ID, GRANT_ID, fact(3, rules(3))),
    ).resolves.toEqual({ kind: 'recorded' });
    await expect(readFact(harness)).resolves.toEqual(fact(3, rules(3)));
  });

  it('holds only rules the strict committed-rules schema accepts', async () => {
    const draft = { ...rules(3), preset: 'secret-draft' } as CampaignHouseRules;
    await expect(
      harness.store.recordCommittedRules(CAMPAIGN_ID, GRANT_ID, fact(2, draft)),
    ).rejects.toThrow();
    expect(countJournalStream(CAMPAIGN_REPLICA_STREAM_TYPE, RULES_STREAM)).toBe(
      0,
    );
  });

  it('survives a restart', async () => {
    await harness.store.recordCommittedRules(
      CAMPAIGN_ID,
      GRANT_ID,
      fact(2, rules(4)),
    );
    await restartCampaignReplicaHarness(harness);
    await expect(readFact(harness)).resolves.toEqual(fact(2, rules(4)));
    await expect(
      harness.store.recordCommittedRules(
        CAMPAIGN_ID,
        GRANT_ID,
        fact(2, rules(4)),
      ),
    ).resolves.toEqual({ kind: 'unchanged' });
  });
});

describe('latestCampaignReplicaRules', () => {
  const stored = { deliveryEpochId: EPOCH_A, lastAppliedSequence: 4 };

  it('takes the fact at the highest stored row, the later one on a tie', () => {
    expect(
      latestCampaignReplicaRules(
        [fact(4, rules(1)), fact(2, rules(2)), fact(4, rules(3))],
        stored,
      ),
    ).toEqual(fact(4, rules(3)));
  });

  it('ignores a fact past the stored head or from another epoch', () => {
    expect(
      latestCampaignReplicaRules(
        [fact(3, rules(1)), fact(5, rules(2)), fact(4, rules(3), EPOCH_B)],
        stored,
      ),
    ).toEqual(fact(3, rules(1)));
    expect(latestCampaignReplicaRules([fact(5, rules(2))], stored)).toBe(
      undefined,
    );
  });
});
