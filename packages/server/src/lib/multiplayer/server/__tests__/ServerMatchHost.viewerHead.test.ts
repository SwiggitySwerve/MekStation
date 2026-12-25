/**
 * Viewer-head admission on a journal-authoritative hosted match.
 *
 * An intent on an admitted socket
 * names the history its viewer saw, as an `expectedHead` of the viewer's
 * own `streamGeneration` (issued on `ReplayStart`) and the last delivery
 * index issued to it on that generation (-1 before any). The host checks
 * that head before any mutation:
 *
 * - a missing head, a generation this viewer does not hold (a foreign or
 *   borrowed one, or the one a rewind replaced) and a delivery cursor
 *   other than the last one issued are `STALE_BRANCH` with the resync
 *   `recoveryAction`, append nothing, and carry no branch or authority
 *   field;
 * - an order committed on history a rewind archived stays `STALE_BRANCH`
 *   even when its retry quotes the viewer's current head;
 * - an exact retry of a committed order is answered with a private
 *   `IntentAck` on the submitting socket alone, even after the revision
 *   moved on, and appends nothing;
 * - the same `intentId` with a different payload, from another actor or
 *   under a borrowed generation gets no acknowledgement and mutates
 *   nothing.
 *
 * The match, host, GM rewind commit and both SQLite files are real; each
 * socket goes through `admitSocket` with a connection key and a real
 * `handleSessionJoin`. Every frame the host sends is recorded as raw
 * JSON. Fog is off in this duel, so concealment is checked only as the
 * absence of authority fields on refusals and acknowledgements.
 */

import type { IIntent } from '@/types/multiplayer/Protocol';

import { GameEventType } from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';

import type { IAdmittedViewer, IViewerHead } from './viewerHead.test-helpers';

import { createHostedTurnDriver } from './hostedRecoveryTurn.test-helpers';
import { replayStarts } from './viewerHead.test-helpers';
import {
  appendedSince,
  commitGuestAdvance,
  counts,
  current,
  expectCommitted,
  expectNoAckNoMutation,
  expectNoAuthorityFields,
  expectPrivateRetryAck,
  expectStaleBeforeMutation,
  guestAdvance,
  MATCH_ID,
  registerViewerHeadMatch,
} from './viewerHeadMatch.test-helpers';
import { commitRewind } from './warmReconnectMatch.test-helpers';

const GENERATION = /^[0-9a-f]{32}$/;
const FOREIGN_GENERATION = 'f'.repeat(32);

registerViewerHeadMatch();

/** The guest's fresh AdvancePhase on its current head commits. */
async function expectFreshOrderCommits(
  intentId: string,
  appended: GameEventType,
): Promise<void> {
  const { guest } = current();
  await expectCommitted(guest, guestAdvance(intentId, guest.head()), appended);
}

/** Move the match on with a real command the guest did not send. */
async function advanceRevisionElsewhere(): Promise<void> {
  const before = await counts();
  await createHostedTurnDriver(MATCH_ID).step(current().host, 'elsewhere');
  expect((await counts()).store).toBeGreaterThan(before.store);
}

/** Drop the guest, rewind to the prepared target, and rejoin it. */
async function rewindWhileGuestOffline(): Promise<void> {
  const { guest, store, host, targetRevision } = current();
  guest.drop();
  await commitRewind(store, host, targetRevision);
  await guest.join(true);
}

describe('ServerMatchHost viewer head: stream generation', () => {
  it('issues each admitted viewer its own 32-hex generation on ReplayStart', () => {
    const { guest, gm } = current();
    const guestHead = guest.head();
    const gmHead = gm.head();

    expect(guestHead.streamGeneration).toMatch(GENERATION);
    expect(gmHead.streamGeneration).toMatch(GENERATION);
    expect(guestHead.streamGeneration).not.toBe(gmHead.streamGeneration);
    expect(guestHead.deliveryCursor).toBeGreaterThanOrEqual(0);
    expectNoAuthorityFields(replayStarts(guest.allFrames()));
  });

  it('keeps the viewer generation when serving a replay directly', async () => {
    const { guest, host } = current();
    const { streamGeneration } = guest.head();
    const { socket, frames } = guest.latest();
    const start = frames.length;
    await host.sendReplay(socket, 0, guest.playerId);
    expect(replayStarts(frames.slice(start))).toEqual([
      expect.objectContaining({ streamGeneration }),
    ]);
  });

  it('replaces an unmarked delivery cursor rather than trusting its numbering', async () => {
    const { guest, host } = current();
    const { streamGeneration, deliveryCursor } = guest.head();
    const { socket, frames } = guest.latest();
    const start = frames.length;
    await host.handleSessionJoin(
      socket,
      guest.playerId,
      undefined,
      MATCH_ID,
      deliveryCursor,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    const replay = frames.slice(start);
    expect(replayStarts(replay)).toEqual([
      expect.objectContaining({ replacesStream: true, streamGeneration }),
    ]);
    expect(
      replay.find((frame) => frame.kind === 'ReplayChunk')?.deliverySequences,
    ).toContain(0);
  });

  it('ignores acknowledgements with an absent, foreign or unissued delivery position', async () => {
    const { guest, gm, host, store } = current();
    const previous = guest.head().deliveryCursor;
    await commitGuestAdvance('advance-before-ack');
    const { deliveryCursor, streamGeneration } = guest.head();
    expect(deliveryCursor).toBeGreaterThan(previous);
    const ack = () =>
      store.getViewerDeliveryAcknowledgement(MATCH_ID, guest.playerId);
    for (const [cursor, generation] of [
      [deliveryCursor, undefined],
      [deliveryCursor, gm.head().streamGeneration],
      [deliveryCursor + 1, streamGeneration],
    ] as const) {
      await host.handleDeliveryAck(guest.playerId, cursor, generation);
      expect(await ack()).toMatchObject({ deliverySequence: previous });
      expect(host.viewerUnacked(guest.playerId)).toBe(
        deliveryCursor - previous,
      );
    }
    await host.handleDeliveryAck(
      guest.playerId,
      deliveryCursor,
      streamGeneration,
    );
    expect(await ack()).toMatchObject({ deliverySequence: deliveryCursor });
    expect(host.viewerUnacked(guest.playerId)).toBe(0);
  });
});

describe('ServerMatchHost viewer head: stale heads refused before mutation', () => {
  it('refuses an admitted intent with no expected head', async () => {
    const { guest } = current();
    await expectStaleBeforeMutation(guest, guestAdvance('no-head'));
    await expectFreshOrderCommits('after-no-head', GameEventType.PhaseChanged);
  });

  it.each([
    ['a generation never issued', () => FOREIGN_GENERATION],
    ["the GM's generation", () => current().gm.head().streamGeneration],
  ])('refuses %s', async (_label, generation) => {
    const { guest } = current();
    const borrowed: IViewerHead = {
      ...guest.head(),
      streamGeneration: generation(),
    };
    await expectStaleBeforeMutation(guest, guestAdvance('wrong-gen', borrowed));
    await expectFreshOrderCommits(
      'after-wrong-gen',
      GameEventType.PhaseChanged,
    );
  });

  it('refuses a delivery cursor other than the last one issued on this generation', async () => {
    const { guest } = current();
    const head = guest.head();
    expect(head.deliveryCursor).toBeGreaterThan(0);
    const wrongCursors = [head.deliveryCursor - 1, head.deliveryCursor + 1, -1];

    for (const [index, deliveryCursor] of wrongCursors.entries())
      await expectStaleBeforeMutation(
        guest,
        guestAdvance(`stale-cursor-${index}`, { ...head, deliveryCursor }),
      );
    expect(guest.head()).toEqual(head);
    await expectFreshOrderCommits('after-cursor', GameEventType.PhaseChanged);
  });

  it('does not reinterpret a second order after the first order advanced the phase', async () => {
    const { guest } = current();
    const captured = guest.head();
    const second = guestAdvance('second-order', captured);
    await commitGuestAdvance('first-order');
    expect(guest.head().deliveryCursor).toBeGreaterThan(
      captured.deliveryCursor,
    );
    await expectStaleBeforeMutation(guest, second);
  });

  it('answers the second of two players who end the same phase at once', async () => {
    const { guest, gm, host } = current();
    const { turn, phase } = host.getSessionForTests().currentState;
    const endPhase = { kind: 'AdvancePhase', from: { turn, phase } } as const;
    const pressed = guest.envelope('second-press', endPhase, guest.head());
    await gm.submit(gm.envelope('first-press', endPhase, gm.head()));
    expect(host.getSessionForTests().currentState.phase).not.toBe(phase);

    const before = await counts();
    const { returned } = await guest.submit(pressed);
    expect(returned).toEqual([
      expect.objectContaining({ kind: 'IntentAck', intentId: 'second-press' }),
    ]);
    expect(await counts()).toEqual(before);
  });

  it('refuses an order captured on the prior generation that lands after an attached rewind', async () => {
    const { guest, gm, store, host, targetRevision } = current();
    const prior = guest.head();
    const startsBefore = replayStarts(guest.latest().frames).length;

    await commitRewind(store, host, targetRevision);

    const replacement = replayStarts(guest.latest().frames).slice(startsBefore);
    expect(replacement).toHaveLength(1);
    expect(replacement[0]).toMatchObject({ replacesStream: true });
    expect(guest.head().streamGeneration).toMatch(GENERATION);
    expect(guest.head().streamGeneration).not.toBe(prior.streamGeneration);
    expect(gm.head().streamGeneration).not.toBe(guest.head().streamGeneration);

    await expectStaleBeforeMutation(guest, guestAdvance('in-flight', prior));
    expect((await counts()).store).toBe(targetRevision);
    await expectFreshOrderCommits(
      'after-attached-rewind',
      GameEventType.InitiativeRolled,
    );
  });

  it('refuses the prior generation after an offline guest rejoins a rewound match', async () => {
    const { guest, targetRevision } = current();
    const prior = guest.head();

    await rewindWhileGuestOffline();

    expect(replayStarts(guest.latest().frames)[0]).toMatchObject({
      replacesStream: true,
    });
    expect(guest.head().streamGeneration).toMatch(GENERATION);
    expect(guest.head().streamGeneration).not.toBe(prior.streamGeneration);

    await expectStaleBeforeMutation(
      guest,
      guestAdvance('offline-order', prior),
    );
    expect((await counts()).store).toBe(targetRevision);
    await expectFreshOrderCommits(
      'after-offline-rewind',
      GameEventType.InitiativeRolled,
    );
  });

  it('refuses a retry of an order committed on the superseded generation', async () => {
    const { guest, targetRevision } = current();
    const original = await commitGuestAdvance('committed-then-rewound');

    await rewindWhileGuestOffline();

    await expectStaleBeforeMutation(guest, original);
    expect((await counts()).store).toBe(targetRevision);
  });

  it('refuses a rewound order resubmitted under the current generation and cursor', async () => {
    const { guest, targetRevision } = current();
    const original = await commitGuestAdvance('rewound-then-forged');
    const committedHead = original.expectedHead;

    await rewindWhileGuestOffline();

    // Same id and payload, but quoting the head the guest holds now, so
    // the generation and cursor checks both pass; only the archived
    // receipt can tell this order belongs to the abandoned history.
    const forged: IIntent = { ...original, expectedHead: guest.head() };
    expect(forged.expectedHead?.streamGeneration).not.toBe(
      committedHead?.streamGeneration,
    );
    expect(forged.intent).toEqual(original.intent);

    await expectStaleBeforeMutation(guest, forged);
    expect((await counts()).store).toBe(targetRevision);
    await expectFreshOrderCommits(
      'after-forged-head',
      GameEventType.InitiativeRolled,
    );
  });
});

describe('ServerMatchHost viewer head: exact retry', () => {
  it('acknowledges an order committed on the replacement branch without repeating it', async () => {
    await rewindWhileGuestOffline();
    const { guest } = current();
    const original = guestAdvance('after-rewind-lost-ack', guest.head());
    await expectCommitted(guest, original, GameEventType.InitiativeRolled);
    await expectPrivateRetryAck(guest, original);
  });

  it('acknowledges an exact retry on the submitting socket alone after the revision moved on', async () => {
    const { guest } = current();
    const original = await commitGuestAdvance('retry-same-socket');
    await advanceRevisionElsewhere();
    expect(guest.head()).not.toEqual(original.expectedHead);

    await expectPrivateRetryAck(guest, original);
  });

  it('never confirms a retry from a pre-upgrade receipt without request identity', async () => {
    const { store, guest } = current();
    const original = await commitGuestAdvance('pre-upgrade');
    const receipt = await store.getCommandReceipt(MATCH_ID, 'pre-upgrade');
    if (!receipt?.intentFingerprint) throw new Error('Missing control receipt');
    // Keep the real range, actor and state digest. Older rows cannot prove
    // which client payload was submitted, even when the order id matches.
    const read = jest.spyOn(store, 'getCommandReceipt').mockResolvedValue({
      ...receipt,
      intentFingerprint: undefined,
    });
    try {
      await expectNoAckNoMutation(guest, original, 'DUPLICATE_INTENT');
      await expectNoAckNoMutation(
        guest,
        {
          ...original,
          intent: { kind: 'Concede', side: 'opponent' },
        },
        'DUPLICATE_INTENT',
      );
    } finally {
      read.mockRestore();
    }
    await expectPrivateRetryAck(guest, original);
  });

  it('acknowledges a lost-reply retry on the new socket and nowhere else', async () => {
    const { guest } = current();
    const original = await commitGuestAdvance('retry-new-socket');
    // A missing seat pauses the match. Move the head before disconnect.
    await advanceRevisionElsewhere();
    guest.drop();

    const rejoined = await guest.join(true);
    expect(replayStarts(rejoined.frames)[0]).not.toHaveProperty(
      'replacesStream',
    );

    // The old socket is still marked, so an ack there would fail this.
    await expectPrivateRetryAck(guest, original);
  });
});

describe('ServerMatchHost viewer head: conflicting reuse of an intent id', () => {
  const REUSED = 'reused-id';

  it.each<{
    readonly label: string;
    readonly code?: string;
    readonly viewer: () => IAdmittedViewer;
    readonly envelope: (original: IIntent) => IIntent;
  }>([
    {
      label: 'the same id with a different payload',
      code: 'INVALID_INTENT',
      viewer: () => current().guest,
      envelope: (original) => ({
        ...original,
        intent: { kind: 'Concede', side: 'opponent' },
      }),
    },
    {
      label: 'the same envelope under a borrowed generation',
      viewer: () => current().guest,
      envelope: (original) => ({
        ...original,
        expectedHead: {
          streamGeneration: current().gm.head().streamGeneration,
          deliveryCursor: original.expectedHead?.deliveryCursor ?? -1,
        },
      }),
    },
    {
      label: "the guest's exact envelope sent on the GM's socket",
      viewer: () => current().gm,
      envelope: (original) => original,
    },
    {
      label: 'the same id and payload from another actor on its own head',
      viewer: () => current().gm,
      envelope: (original) =>
        current().gm.envelope(REUSED, original.intent, current().gm.head()),
    },
  ])('$label gets no acknowledgement and mutates nothing', async (row) => {
    const original = await commitGuestAdvance(REUSED);
    const settled = await counts();

    await expectNoAckNoMutation(row.viewer(), row.envelope(original), row.code);
    expect(await appendedSince(settled.store)).toEqual([]);

    // The receipt is not poisoned: the real retry is still acknowledged.
    await expectPrivateRetryAck(current().guest, original);
    expect(await counts()).toEqual(settled);
  });
});
