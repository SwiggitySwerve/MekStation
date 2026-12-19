/**
 * Stream generations across GM rewinds, restarts and second sockets.
 *
 * Follow-up to the warm-reconnect suite for the 2026-12-18 TLA-ts audit
 * (docs/audits/2026-12-18-tla-ts.md, "What to change" items 2 and 5).
 * The client, host, GM rewind commit, restart recovery and both SQLite
 * files are real; only the sockets are in-process. Every case runs with
 * combat journal authority enabled and asserts the desired outcome:
 *
 * - a replacement that later grows is replayed whole to a late joiner,
 *   with no superseded tail and the replacement's stream generation;
 * - a warm client offline through rewind and server restart receives the
 *   replacement, discards its old history and its stale order, and then
 *   follows new orders without a sequence collision;
 * - two successive rewinds leave the offline client on the second
 *   replacement;
 * - another socket of the same viewer that joins first does not use up
 *   the warm client's resync.
 *
 * Journal mirror interruption, healing, offline and replacement restart
 * cases live in ServerMatchHost.journalPublicationRecovery.test.ts.
 *
 * Each case gathers its facts into one object and compares it with the
 * expected object, so a failure prints every diverging fact at once.
 * @spec openspec/specs/multiplayer-server/spec.md
 * @spec openspec/changes/adopt-combat-journal-cutover-and-gm-rewind/specs/gm-combat-interventions/spec.md
 */

import { GameEventType } from '@/types/gameplay';

import type { DurableMatchStore } from '../DurableMatchStore';
import type { ServerMatchHost } from '../ServerMatchHost';

import { recoverActiveMatches } from '../MatchRecovery';
import {
  createSwitchableHost,
  historyOf,
  joinObserver,
  replaysIn,
} from './generationRecovery.test-helpers';
import { createHostedTurnDriver } from './hostedRecoveryTurn.test-helpers';
import {
  agreeing,
  counts,
  deliverResends,
  DUEL_GM_CONNECTION,
  issueLostOrder,
  withDuel,
} from './recoveryDuel.test-helpers';
import {
  installWarmReconnectEnvironment,
  untilHostIdle,
} from './warmReconnectEnvironment.test-helpers';
import {
  commitRewind,
  intentStampOf,
  WARM_RECONNECT_AT,
  WARM_RECONNECT_GM,
  WARM_RECONNECT_GUEST,
  WARM_RECONNECT_MATCH_ID,
} from './warmReconnectMatch.test-helpers';
import { type IWarmReconnectWire } from './warmReconnectWire.test-helpers';

const MATCH_ID = WARM_RECONNECT_MATCH_ID;
const GM = WARM_RECONNECT_GM;
const GUEST = WARM_RECONNECT_GUEST;
const GM_CONNECTION = DUEL_GM_CONNECTION;
const GENERATION = expect.stringMatching(/^[0-9a-f]{32}$/);

installWarmReconnectEnvironment();

jest.setTimeout(60000);

/** A fresh AdvancePhase by the GM seat on the stream it serves now. */
async function gmAdvance(host: ServerMatchHost, intentId: string) {
  const frames = await host.handleIntent(
    {
      kind: 'Intent',
      playerId: GM,
      ts: WARM_RECONNECT_AT,
      matchId: MATCH_ID,
      intentId,
      intent: { kind: 'AdvancePhase' },
    },
    GM_CONNECTION,
    GM,
  );
  expect(frames.filter((frame) => frame.kind === 'Error')).toEqual([]);
  expect(frames.some((frame) => frame.kind === 'Event')).toBe(true);
}

/** Stream generation of the newest replay the guest client was sent. */
function guestGeneration(wire: IWarmReconnectWire): string | undefined {
  return replaysIn(wire.sockets.flatMap((socket) => socket.reads)).at(-1)
    ?.streamGeneration;
}

async function typesIn(store: DurableMatchStore): Promise<string[]> {
  return (await store.getEvents(MATCH_ID)).map((event) => event.type);
}

async function stampCommitted(
  store: DurableMatchStore,
  intentId: string,
): Promise<boolean> {
  return (await store.getEvents(MATCH_ID)).some(
    (event) => intentStampOf(event) === intentId,
  );
}

describe('ServerMatchHost stream generation across rewinds', () => {
  it('replays a replacement extended after the rewind, whole, to a later join', async () => {
    await withDuel(async ({ files, host, targetRevision, openGuest }) => {
      const store = files.store();
      const guest = await openGuest();
      const gm = await joinObserver(host, MATCH_ID, GM, 'gm-before');
      const original = gm.latestReplay();

      await commitRewind(store, host, targetRevision);
      const replacement = gm.latestReplay();
      const guestReplacement = guestGeneration(guest);
      expect(guestReplacement).toEqual(GENERATION);
      expect(guestReplacement).not.toEqual(replacement.streamGeneration);
      guest.client.send({ kind: 'AdvancePhase' });
      const order = guest.sentIntents().at(-1);
      if (!order) throw new Error('The guest stamped no intent');
      await host.handleIntent(order, guest.latest().connectionKey, GUEST);
      const extended = await store.getEvents(MATCH_ID);

      const late = await joinObserver(host, MATCH_ID, GM, 'gm-late');
      // The guest saw the replacement and ordered on it: its rejoin must
      // keep that history and settle nothing twice.
      guest.drop();
      await guest.resume();
      const rejoinResends = await deliverResends(host, guest);

      const facts = {
        replacementGeneration: replacement.streamGeneration,
        replacementMarked: replacement.replacesStream,
        generationChanged:
          original.streamGeneration !== replacement.streamGeneration,
        extension: extended.slice(targetRevision).map((event) => event.type),
        extensionCarriesOrder: extended
          .slice(targetRevision)
          .some((event) => intentStampOf(event) === order.intentId),
        late: {
          generation: late.latestReplay().streamGeneration,
          history: historyOf(late.latestReplay().events),
        },
        guest: {
          generation: guestGeneration(guest),
          applied: [...guest.applied],
          pending: guest.client.lifecycle().pendingIntentCount,
          rejoinResends: rejoinResends.count,
          blocked: guest.client.lifecycle().blockedBySequenceCollision,
        },
        counts: await counts(store, host),
      };
      expect(facts).toEqual({
        replacementGeneration: GENERATION,
        replacementMarked: true,
        generationChanged: true,
        extension: [GameEventType.InitiativeRolled],
        extensionCarriesOrder: true,
        late: {
          generation: replacement.streamGeneration,
          history: historyOf(extended),
        },
        guest: {
          generation: guestReplacement,
          applied: extended.map((event) => event.type),
          pending: 0,
          rejoinResends: 0,
          blocked: false,
        },
        counts: agreeing(extended.length),
      });
    });
  });

  it('resets a warm client offline through a rewind and a server restart', async () => {
    await withDuel(async ({ files, host, targetRevision, openGuest }) => {
      const switchable = createSwitchableHost(host);
      const guest = await openGuest(switchable.host);
      const held = guestGeneration(guest);
      const stale = issueLostOrder(guest, 'AdvancePhase');
      guest.drop();
      await commitRewind(files.store(), host, targetRevision);
      const beforeRestart = await joinObserver(
        host,
        MATCH_ID,
        GM,
        'gm-before-restart',
      );
      const gmGeneration = beforeRestart.latestReplay().streamGeneration;

      // Restart: both files close and reopen; recovery builds a new host.
      await untilHostIdle(host);
      const store = files.reopen();
      const recovery = await recoverActiveMatches(store);
      const recovered = recovery.hosts.get(MATCH_ID);
      if (!recovered) throw new Error('Recovery built no host');
      switchable.use(recovered);

      await guest.resume();
      const resends = await deliverResends(recovered, guest);
      const appliedOnRejoin = [...guest.applied];
      const rejoinTypes = await typesIn(store);
      const gm = await joinObserver(recovered, MATCH_ID, GM, 'gm-restart');
      const storeBeforeOrder = (await store.getEvents(MATCH_ID)).length;
      await gmAdvance(recovered, 'fresh-after-restart');
      const events = await store.getEvents(MATCH_ID);

      const facts = {
        recovery: {
          journalAuthority: recovered.isJournalAuthorityEnabled(),
          failed: recovery.failed.length,
          blocked: recovery.blocked.map((entry) => entry.reason),
        },
        generation: {
          replaced: held !== guestGeneration(guest),
          guest: guestGeneration(guest),
        },
        rejoin: {
          applied: appliedOnRejoin,
          storeLength: rejoinTypes.length,
          staleResendRefused: resends.frames.every(
            (frame) => frame.kind !== 'Event',
          ),
        },
        staleCommitted: await stampCommitted(store, stale.intentId),
        appended: events.slice(storeBeforeOrder).map((event) => event.type),
        guest: {
          applied: [...guest.applied],
          pending: guest.client.lifecycle().pendingIntentCount,
          blocked: guest.client.lifecycle().blockedBySequenceCollision,
        },
        counts: await counts(store, recovered),
      };
      expect(facts).toEqual({
        recovery: { journalAuthority: true, failed: 0, blocked: [] },
        generation: {
          replaced: true,
          guest: GENERATION,
        },
        rejoin: {
          applied: rejoinTypes,
          storeLength: targetRevision,
          staleResendRefused: true,
        },
        staleCommitted: false,
        appended: [GameEventType.InitiativeRolled],
        guest: {
          applied: events.map((event) => event.type),
          pending: 0,
          blocked: false,
        },
        counts: agreeing(events.length),
      });
      expect(gmGeneration).toEqual(GENERATION);
      expect(gm.latestReplay().streamGeneration).toBe(gmGeneration);
    });
  });

  it.each([false, true])(
    'rebuilds lost delivery numbering on unchanged history and preserves pending work (committed = %s)',
    async (committed) => {
      await withDuel(async ({ files, host, openGuest }) => {
        const switchable = createSwitchableHost(host);
        const guest = await openGuest(switchable.host);
        const generation = guestGeneration(guest);
        const original = issueLostOrder(guest, 'AdvancePhase');
        const before = await typesIn(files.store());
        if (committed) {
          await guest.withLostReplies(() =>
            host.handleIntent(original, guest.latest().connectionKey, GUEST),
          );
        }
        guest.drop();
        const store = files.reopen();
        // Persisting the delivery map is best effort. The event log and
        // command receipts remain intact when this optional read fails.
        const lostRows = jest
          .spyOn(store, 'listViewerDeliveryRecords')
          .mockResolvedValueOnce([]);
        const recovered = (await recoverActiveMatches(store)).hosts.get(
          MATCH_ID,
        );
        expect(lostRows).toHaveBeenCalledWith(MATCH_ID);
        lostRows.mockRestore();
        if (!recovered) throw new Error('Recovery built no host');
        switchable.use(recovered);
        await guest.resume();
        const [replay] = replaysIn(guest.latest().reads);
        expect(replay).toMatchObject({
          streamGeneration: generation,
          replacesStream: true,
        });
        expect(guest.sentIntents()).toEqual([original, original]);
        const result = await deliverResends(recovered, guest);
        expect(result.frames.filter((frame) => frame.kind === 'Error')).toEqual(
          [],
        );
        expect(
          guest.latest().reads.filter((frame) => frame.kind === 'IntentAck'),
        ).toHaveLength(committed ? 1 : 0);
        const after = await typesIn(store);
        expect(after).toEqual([...before, GameEventType.PhaseChanged]);
        expect(guest.applied).toEqual(after);
        expect(guest.client.lifecycle()).toMatchObject({
          pendingIntentCount: 0,
          blockedBySequenceCollision: false,
        });
        expect(await counts(store, recovered)).toEqual(agreeing(after.length));
      });
    },
  );

  it.each([0, 1])(
    'recovers an offline guest after a second rewind to the branch base plus %i',
    async (retained) => {
      await withDuel(async ({ files, host, targetRevision, openGuest }) => {
        const store = files.store();
        const guest = await openGuest();
        const gm = await joinObserver(host, MATCH_ID, GM, 'gm-watch');
        const stale = issueLostOrder(guest, 'Concede');
        guest.drop();

        await commitRewind(store, host, targetRevision);
        // Keep this client offline. A second tab of the same seat unpauses
        // play and provides an independent marker for each replacement.
        const otherTab = await joinObserver(
          host,
          MATCH_ID,
          GUEST,
          'second-guest',
        );
        await gmAdvance(host, 'fresh-on-first-replacement');
        // Retain either the inherited branch anchor or the first new event.
        const secondTarget = targetRevision + retained;
        const turns = createHostedTurnDriver(MATCH_ID);
        if (retained) await turns.step(host, 'first-branch');
        const firstReplacement = await typesIn(store);
        expect(firstReplacement.length).toBeGreaterThan(secondTarget);
        await commitRewind(store, host, secondTarget);

        await guest.resume();
        await deliverResends(host, guest);
        const appliedOnRejoin = [...guest.applied];
        const rejoinTypes = await typesIn(store);
        const storeBeforeOrder = rejoinTypes.length;
        await turns.step(host, 'second-branch');
        const events = await store.getEvents(MATCH_ID);
        const watched = gm.replays();

        const facts = {
          firstReplacement: firstReplacement.slice(
            targetRevision,
            targetRevision + 1,
          ),
          generations: {
            distinct: new Set(watched.map((replay) => replay.streamGeneration))
              .size,
            replaces: watched.map((replay) => replay.replacesStream),
            guest: guestGeneration(guest),
          },
          rejoin: { applied: appliedOnRejoin, storeLength: storeBeforeOrder },
          staleCommitted:
            (await stampCommitted(store, stale.intentId)) ||
            events.some((event) => event.type === GameEventType.GameEnded),
          appended: events.slice(storeBeforeOrder).map((event) => event.type),
          guest: {
            applied: [...guest.applied],
            pending: guest.client.lifecycle().pendingIntentCount,
            blocked: guest.client.lifecycle().blockedBySequenceCollision,
          },
          counts: await counts(store, host),
        };
        expect(facts).toEqual({
          firstReplacement: [GameEventType.InitiativeRolled],
          generations: {
            distinct: 3,
            replaces: [false, true, true],
            guest: otherTab.latestReplay().streamGeneration,
          },
          rejoin: {
            applied: firstReplacement.slice(0, secondTarget),
            storeLength: secondTarget,
          },
          staleCommitted: false,
          appended: firstReplacement.slice(secondTarget),
          guest: {
            applied: events.map((event) => event.type),
            pending: 0,
            blocked: false,
          },
          counts: agreeing(events.length),
        });
        expect(watched.at(-1)?.streamGeneration).toEqual(GENERATION);
      });
    },
  );

  it('resets a warm client after another socket of the same viewer joined first', async () => {
    await withDuel(async ({ files, host, targetRevision, openGuest }) => {
      const store = files.store();
      const guest = await openGuest();
      const stale = issueLostOrder(guest, 'AdvancePhase');
      guest.drop();
      await commitRewind(store, host, targetRevision);

      // A second tab of the same player joins first and takes any
      // one-shot resync mark the rewind left for this viewer.
      const otherTab = await joinObserver(host, MATCH_ID, GUEST, 'guest-tab-b');
      await guest.resume();
      const resends = await deliverResends(host, guest);
      const appliedOnRejoin = [...guest.applied];
      const rejoinTypes = await typesIn(store);
      const storeBeforeOrder = rejoinTypes.length;
      await gmAdvance(host, 'fresh-after-second-tab');
      const events = await store.getEvents(MATCH_ID);

      const facts = {
        otherTab: {
          generation: otherTab.latestReplay().streamGeneration,
          types: historyOf(otherTab.latestReplay().events).map(
            (entry) => entry.type,
          ),
        },
        guestGeneration: guestGeneration(guest),
        rejoin: {
          applied: appliedOnRejoin,
          storeLength: storeBeforeOrder,
          staleResendRefused: resends.frames.every(
            (frame) => frame.kind !== 'Event',
          ),
        },
        staleCommitted: await stampCommitted(store, stale.intentId),
        appended: events.slice(storeBeforeOrder).map((event) => event.type),
        guest: {
          applied: [...guest.applied],
          pending: guest.client.lifecycle().pendingIntentCount,
          blocked: guest.client.lifecycle().blockedBySequenceCollision,
        },
        counts: await counts(store, host),
      };
      expect(facts).toEqual({
        otherTab: { generation: GENERATION, types: rejoinTypes },
        guestGeneration: otherTab.latestReplay().streamGeneration,
        rejoin: {
          applied: rejoinTypes,
          storeLength: targetRevision,
          staleResendRefused: true,
        },
        staleCommitted: false,
        appended: [GameEventType.InitiativeRolled],
        guest: {
          applied: events.map((event) => event.type),
          pending: 0,
          blocked: false,
        },
        counts: agreeing(events.length),
      });
    });
  });
});
