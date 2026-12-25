/**
 * The stale-head lever at the HTTP boundary (finding
 * FN-u1d-stale-head-class-has-no-in-paths-lever).
 *
 * The pipeline has answered a stale head since umbrella task 8.4:
 * `ICampaignCommandRequest.expectedRevision` is the revision the client
 * believes it is writing against, and a command that names a superseded
 * one is refused BEFORE anything is derived or appended. The route never
 * forwarded the field, so the whole refusal was unreachable over HTTP -
 * a stale client's claim was silently dropped and its command committed
 * against a head it had never seen.
 *
 * What is pinned here is the OBSERVABLE contract, read off
 * `decideCampaignConflict` rather than assumed:
 *
 *   - absent               -> no claim; the command behaves as before
 *   - equal to the head    -> `at-head`; the command commits
 *   - above the head       -> `base-revision-unknown`, resync
 *   - below the head       -> `undeclared-field-set`, rebase
 *   - malformed            -> 400 at this route, journal untouched
 *
 * THE BELOW-HEAD ROW IS ONE ROW, NOT TWO, AND THAT IS DELIBERATE. The
 * decision checks the client's declared field set first, and this route
 * declares none, so a stale command whose fields collide with the
 * intervening ones and a stale command that is genuinely disjoint from
 * them get the SAME refusal. The field-level verdicts `same-field-stale`
 * and `revalidate` are not reachable from this boundary; both cases are
 * pinned below so that stays a measured fact rather than a belief.
 *
 * The refusal carries no `code`: `decideCampaignConflict` freezes
 * `code: 'STALE_REVISION'` onto every refusal, but the pipeline's
 * conflict result does not carry it forward, so it never reaches the
 * wire. What a client can actually read - the reason, the active branch
 * and revision, and what to do next - is what these tests assert.
 */

import type { Body } from 'node-mocks-http';

import type { ICampaignJournalEnvelope } from '@/lib/campaign/sync/JournalCampaignEventStore';
import type { ICampaignIntent } from '@/types/campaign/CampaignSync';

import { JournalCampaignEventStore } from '@/lib/campaign/sync/JournalCampaignEventStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import commandsHandler from '@/pages/api/campaigns/[id]/commands';
import { bindCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import { postCommand } from './campaignJournalEffectsFixture';
import { seedRow } from './campaignLifecycleGateFixture';
import {
  type IHolder,
  mintHolder,
  seedJournalCampaign,
  storedCampaign,
} from './campaignRouteFixture';

const CAMPAIGN_ID = 'campaign-command-stale-head';
const NOW = '3025-01-03T00:00:00.000Z';
/** What `seedJournalCampaign` starts the campaign with. */
const STARTING_BALANCE = 1_000_000;

/** Binds one durable seat on the campaign's co-op session. */
function seat(participantId: string): void {
  bindCampaignSessionParticipant({
    campaignId: CAMPAIGN_ID,
    sessionId: `session-${CAMPAIGN_ID}`,
    participantId,
    seat: 'player',
    boundAt: '2026-08-23T00:00:00.000Z',
  });
}

function spend(amount: number, intentId: string): ICampaignIntent {
  return {
    campaignId: CAMPAIGN_ID,
    intentId,
    kind: 'SpendFunds',
    payload: { amount, reason: 'repairs' },
  } as unknown as ICampaignIntent;
}

/** Touches `day`, so it is disjoint from anything a spend touches. */
function advanceDay(intentId: string): ICampaignIntent {
  return {
    campaignId: CAMPAIGN_ID,
    intentId,
    kind: 'AdvanceDay',
    payload: {},
  } as unknown as ICampaignIntent;
}

const post = (body: Body, wire: string) => postCommand(CAMPAIGN_ID, body, wire);

/**
 * The revision the pipeline itself compares `expectedRevision` against.
 *
 * Measured the same way the pipeline measures it - the length of the
 * campaign's journal event list - so a test that says "the head is at N"
 * is saying it in the units the refusal is decided in, not in a
 * neighbouring table's column that merely tends to agree.
 */
async function journalRevision(): Promise<number> {
  const journal = new SQLiteEventJournal<ICampaignJournalEnvelope>(
    getSQLiteService().getDatabase(),
    () => NOW,
  );
  const events = await new JournalCampaignEventStore(journal).getEvents(
    CAMPAIGN_ID,
    0,
  );
  return events.length;
}

/** Every value a client could send that is not a revision, plus an id slug. */
const MALFORMED_REVISIONS: ReadonlyArray<readonly [string, string, unknown]> = [
  ['a negative revision', 'negative', -1],
  ['a fractional revision', 'fractional', 1.5],
  ['a numeric string', 'numeric-string', '3'],
  ['an explicit null', 'null', null],
];

describe('campaign commands route: the expectedRevision stale-head lever', () => {
  let caller: IHolder;

  beforeEach(async () => {
    resetSQLiteService();
    getSQLiteService({ path: ':memory:' }).initialize();
    await seedJournalCampaign(CAMPAIGN_ID, NOW);
    // The route reads its session scope off this row.
    seedRow(storedCampaign(CAMPAIGN_ID));
    caller = await mintHolder('stale-head');
    seat(caller.playerId);
  });

  afterEach(() => {
    resetSQLiteService();
  });

  it('commits a command whose expectedRevision names the current head', async () => {
    const head = await journalRevision();

    const result = await post(
      {
        intent: spend(250_000, 'intent-at-head'),
        commandId: 'cmd-at-head',
        expectedRevision: head,
      },
      caller.wire,
    );

    // Naming the head you are actually on is not a conflict. A lever that
    // refused this would make the field unusable by an up-to-date client.
    expect(result.status).toBe(200);
    expect(result.json.kind).toBe('committed');
    expect((result.json.state as { balance: number }).balance).toBe(
      STARTING_BALANCE - 250_000,
    );
  });

  it('leaves a body with no expectedRevision exactly as it was', async () => {
    const result = await post(
      { intent: spend(250_000, 'intent-no-claim'), commandId: 'cmd-no-claim' },
      caller.wire,
    );

    // Absent means "I make no claim about the head". A client that never
    // learned the revision has to keep working.
    expect(result.status).toBe(200);
    expect(result.json.kind).toBe('committed');
    expect((result.json.state as { balance: number }).balance).toBe(
      STARTING_BALANCE - 250_000,
    );
  });

  it('refuses a stale expectedRevision whose command touches a field the newer events also touched', async () => {
    const base = await journalRevision();
    const intervening = await post(
      {
        intent: spend(100_000, 'intent-intervening'),
        commandId: 'cmd-intervening',
      },
      caller.wire,
    );
    expect(intervening.status).toBe(200);

    const head = await journalRevision();
    expect(head).toBeGreaterThan(base);

    const stale = await post(
      {
        intent: spend(50_000, 'intent-stale-same-field'),
        commandId: 'cmd-stale-same-field',
        expectedRevision: base,
      },
      caller.wire,
    );

    // 409 with the WHOLE conflict: where the head actually is, and what
    // to do about it. Before this lever the claim was dropped and this
    // spend committed against a balance the client had never seen.
    expect(stale.status).toBe(409);
    expect(stale.json).toMatchObject({
      kind: 'conflict',
      reason: 'undeclared-field-set',
      recoveryAction: 'rebase-onto-active-head',
      head: { branchId: 'root', revision: head },
      conflictingFields: [],
    });
    // Refused BEFORE anything was derived: the head did not move.
    expect(await journalRevision()).toBe(head);
  });

  it('refuses a stale expectedRevision even when the command is disjoint from the newer events', async () => {
    const base = await journalRevision();
    const intervening = await post(
      {
        intent: spend(100_000, 'intent-intervening-disjoint'),
        commandId: 'cmd-intervening-disjoint',
      },
      caller.wire,
    );
    expect(intervening.status).toBe(200);

    const head = await journalRevision();

    // `AdvanceDay` touches `day`; the intervening command touched
    // `balance`. The decision module would SERIALIZE this pair - but only
    // for a caller that declared its field set, and this route declares
    // none. The refusal below is the real contract at this boundary, not
    // a weaker stand-in for the field-level verdict.
    const stale = await post(
      {
        intent: advanceDay('intent-stale-disjoint'),
        commandId: 'cmd-stale-disjoint',
        expectedRevision: base,
      },
      caller.wire,
    );

    expect(stale.status).toBe(409);
    expect(stale.json).toMatchObject({
      kind: 'conflict',
      reason: 'undeclared-field-set',
      recoveryAction: 'rebase-onto-active-head',
      head: { branchId: 'root', revision: head },
      conflictingFields: [],
    });
    expect(await journalRevision()).toBe(head);
  });

  it('refuses an expectedRevision above the head and names the active head', async () => {
    const head = await journalRevision();

    const result = await post(
      {
        intent: spend(1_000, 'intent-ahead'),
        commandId: 'cmd-ahead',
        expectedRevision: head + 5,
      },
      caller.wire,
    );

    // A revision this stream never had is not a field-level question:
    // there is no base to reconstruct, so the client is told to resync
    // rather than to rebase.
    expect(result.status).toBe(409);
    expect(result.json).toMatchObject({
      kind: 'conflict',
      reason: 'base-revision-unknown',
      recoveryAction: 'resync-to-active-head',
      head: { branchId: 'root', revision: head },
      conflictingFields: [],
    });
    expect(await journalRevision()).toBe(head);
  });

  it.each(MALFORMED_REVISIONS)(
    'refuses %s at the route and appends nothing',
    async (_label, slug, value) => {
      const head = await journalRevision();

      const result = await post(
        {
          intent: spend(1_000, `intent-${slug}`),
          commandId: `cmd-${slug}`,
          expectedRevision: value,
        } as Body,
        caller.wire,
      );

      // REFUSED, never dropped. A client that sent "3" believing it had
      // pinned the head would otherwise have its claim ignored and its
      // overwrite serialized - which is the exact failure this lever
      // exists to end, wearing a more respectable shape.
      expect(result.status).toBe(400);
      expect(String(result.json.error)).toContain('expectedRevision');
      expect(await journalRevision()).toBe(head);
    },
  );
});
