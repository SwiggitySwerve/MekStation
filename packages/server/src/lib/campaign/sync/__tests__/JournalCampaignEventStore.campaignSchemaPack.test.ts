/**
 * The roster unit each production producer writes (the genesis snapshot, the
 * co-op host's baseline snapshot, the combat outcome's RosterUnitChanged),
 * carrying `sourceVersion`, parses with the engine's campaign schema pack.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { appendCampaignGenesis } from '@/lib/campaign/authority/campaignSourceGenesis';
import { buildCampaignAuthoritativeState } from '@/lib/campaign/coop/campaignAuthoritativeState';
import { reconcileCoopBattle } from '@/lib/campaign/coop/reconcileCoopBattle';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import {
  JournalCampaignEventStore,
  type ICampaignJournalEnvelope,
} from '@/lib/campaign/sync/JournalCampaignEventStore';
import { InMemoryEventJournal } from '@/lib/events/journal/InMemoryEventJournal';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { refusal } from '@/lib/events/replay/__tests__/CampaignBaselineSchemaPack.test-helpers';
import { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

/** The library version pin the producer rows put on every roster unit. */
const SOURCE_VERSION = 3;
const NOW = '3025-01-03T00:00:00.000Z';

/**
 * The shared populated campaign with each force re-mapped to its own unit,
 * because both roster builders refuse a unit claimed by two forces.
 */
function disjointCampaign(): ICampaign {
  const campaign = buildPopulatedCampaign();
  const forces = new Map(
    Array.from(campaign.forces.values()).map((force, index) => [
      force.id,
      { ...force, unitIds: [`unit-${index}`] },
    ]),
  );
  return { ...campaign, forces };
}

/** One canonical roster unit per force unit, each pinned at SOURCE_VERSION. */
function pinnedRosterUnits(
  campaign: ICampaign,
): readonly IRosterUnitProjection[] {
  return Array.from(campaign.forces.values())
    .flatMap((force) => force.unitIds)
    .map(
      (unitId, index): IRosterUnitProjection => ({
        unitId,
        unitRef: 'atlas-as7-d',
        unitSource: 'canonical',
        sourceVersion: SOURCE_VERSION,
        unitName: `Unit ${index}`,
        chassisVariant: 'AS7-D',
        readiness: 'Ready',
      }),
    );
}

/** The sourceVersion of each roster unit in a snapshot event's state. */
function snapshotSourceVersions(
  event: ICampaignEvent | undefined,
): readonly (number | undefined)[] {
  if (event?.type !== 'CampaignSnapshotPublished') {
    throw new Error('Expected a CampaignSnapshotPublished event');
  }
  return Object.values(event.payload.state.rosterUnits).map(
    (unit) => unit.sourceVersion,
  );
}

describe('campaign baseline schema pack: roster units production writes', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'campaign-pack-roster-unit-'));
    resetSQLiteService();
  });

  afterEach(async () => {
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  /**
   * Opens a co-op host over the SQLite journal store, seeded with the co-op
   * builder's state for a campaign whose roster units carry sourceVersion;
   * `open` commits the host's baseline snapshot.
   */
  async function openCoopHost(): Promise<{
    readonly campaign: ICampaign;
    readonly host: CampaignMatchHost;
    readonly store: JournalCampaignEventStore;
  }> {
    const campaign = disjointCampaign();
    getSQLiteService({ path: path.join(dir, 'campaign.db') }).initialize();
    const store = new JournalCampaignEventStore(
      new SQLiteEventJournal<ICampaignJournalEnvelope>(
        getSQLiteService().getDatabase(),
        () => NOW,
      ),
    );
    const host = new CampaignMatchHost({
      campaignId: campaign.id,
      hostPlayerId: 'host-roster-unit',
      eventStore: store,
      initialState: buildCampaignAuthoritativeState(
        campaign,
        pinnedRosterUnits(campaign),
      ),
    });
    await host.open();
    return { campaign, host, store };
  }

  it('parses the genesis snapshot the campaign source journals', async () => {
    const campaign = disjointCampaign();
    const journal = new InMemoryEventJournal<ICampaignJournalEnvelope>(
      () => NOW,
    );
    const genesis = await appendCampaignGenesis(journal, () => undefined, {
      envelope: buildSerializedCampaign(campaign, 'device-roster-unit', 1, {
        campaignId: campaign.id,
        units: pinnedRosterUnits(campaign),
        pilots: [],
        missions: [],
        activeMissionId: null,
        missionCount: 0,
      }),
      occurredAt: NOW,
    });
    expect(genesis.kind).toBe('genesis-appended');

    const [snapshot] = await new JournalCampaignEventStore(journal).getEvents(
      campaign.id,
    );
    expect(snapshotSourceVersions(snapshot)).toEqual([
      SOURCE_VERSION,
      SOURCE_VERSION,
    ]);
    expect(refusal('CampaignSnapshotPublished', snapshot?.payload)).toBeNull();
  });

  it('parses the baseline snapshot the co-op host commits on open', async () => {
    const { campaign, store } = await openCoopHost();

    const [snapshot] = await store.getEvents(campaign.id);
    expect(snapshotSourceVersions(snapshot)).toEqual([
      SOURCE_VERSION,
      SOURCE_VERSION,
    ]);
    expect(refusal('CampaignSnapshotPublished', snapshot?.payload)).toBeNull();
  });

  it('parses the RosterUnitChanged events a combat outcome commits', async () => {
    const { campaign, host } = await openCoopHost();

    const outcome = await reconcileCoopBattle(host, {
      campaignId: campaign.id,
      matchId: 'match-roster-unit',
      fundsDelta: 0,
      fundsReason: 'No payout',
      salvageValue: 0,
      rosterChanges: [
        { unitId: 'unit-0', designation: 'Unit 0', status: 'destroyed' },
        { unitId: 'unit-1', designation: 'Unit 1', status: 'damaged' },
      ],
    });
    expect(outcome.ok).toBe(true);
    const changes = outcome.events.flatMap((event) =>
      event.type === 'RosterUnitChanged' ? [event.payload] : [],
    );
    expect(changes.map((change) => change.unit.sourceVersion)).toEqual([
      SOURCE_VERSION,
      SOURCE_VERSION,
    ]);
    expect(
      changes.map((change) => refusal('RosterUnitChanged', change)),
    ).toEqual([null, null]);
  });
});
