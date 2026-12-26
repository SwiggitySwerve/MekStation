/**
 * Journal publication recovery: a command the store committed while the
 * combat journal mirror was unavailable.
 *
 * The client, host, GM rewind commit, restart recovery and both SQLite files
 * are real; only the sockets are in-process, and the outage is the store's
 * capability database reporting itself unavailable. Every case runs with
 * combat journal authority enabled and asserts that:
 *
 * - the live client keeps a committed order pending and retries it on the
 *   heartbeat until the journal returns, with or without a replacement;
 * - a failure before commit settles without a heartbeat retry;
 * - unmirrored events stay out of replays and heal for another seat after
 *   the author leaves;
 * - healing runs before a different seat's stale order is checked, and
 *   that seat never receives the author's private reply;
 * - a committed replacement command is protected before the journal
 *   mirrors it, on retry, restart and a disabled-mode restart.
 */

import { AuthorizedViewerResolver } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import { MembershipSourceUnavailableError } from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { GameEventType } from '@/types/gameplay';
import { HEARTBEAT_INTERVAL_MS } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

import * as opponent from '../CoopOpponentDriver';
import { recoverActiveMatches } from '../MatchRecovery';
import { CrewBattle, CREW_MATCH } from './coopUnitControl.test-helpers';
import { historyOf, joinObserver } from './generationRecovery.test-helpers';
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
  installWarmReconnectTimers,
  untilHostIdle,
} from './warmReconnectEnvironment.test-helpers';
import {
  commitRewind,
  WARM_RECONNECT_AT,
  WARM_RECONNECT_GM,
  WARM_RECONNECT_GUEST,
  WARM_RECONNECT_MATCH_ID,
  seatHost,
} from './warmReconnectMatch.test-helpers';
import { journalRevision } from './warmReconnectStorage.test-helpers';
import {
  createWarmReconnectWire,
  type ISentIntent,
} from './warmReconnectWire.test-helpers';

// Keep the production driver. Copy SWC's read-only exports so the test can
// observe when a healed command gives the opponent another turn.
jest.mock('../CoopOpponentDriver', () => ({
  __esModule: true,
  ...jest.requireActual<typeof import('../CoopOpponentDriver')>(
    '../CoopOpponentDriver',
  ),
}));

const MATCH_ID = WARM_RECONNECT_MATCH_ID;
const GM = WARM_RECONNECT_GM;
const GUEST = WARM_RECONNECT_GUEST;
const GM_CONNECTION = DUEL_GM_CONNECTION;

installWarmReconnectEnvironment();

jest.setTimeout(60000);

it('keeps the final team vote private and pending across a reconnect during a journal outage', async () => {
  installWarmReconnectTimers();
  const battle = await CrewBattle.open({
    teams: true,
    authority: true,
    neverJoined: ['rival'],
  });
  const { store, host } = battle;
  const voter = createWarmReconnectWire(host, {
    matchId: CREW_MATCH,
    playerId: 'rival',
    token: 'test-guest-token',
  });
  try {
    await voter.join();
    expect(
      await battle.order('guest', {
        kind: 'Concede',
        side: 'opponent',
        proposalOnly: true,
      }),
    ).toEqual([]);
    const original = issueLostOrder(voter, 'Concede');
    const forward = (order: ISentIntent) =>
      host.handleIntent(order, voter.latest().connectionKey, 'rival', 'socket');
    const warning = jest.spyOn(logger, 'warn');
    const offline = jest
      .spyOn(store, 'isCapabilityDbAvailable')
      .mockReturnValue(false);
    try {
      expect(await forward(original)).toMatchObject([
        {
          code: 'STORE_FAILURE',
          recoveryAction: 'retry-committed-order',
          intentId: original.intentId,
        },
      ]);
      voter.drop();
      await untilHostIdle(host);
      await voter.resume();
    } finally {
      offline.mockRestore();
    }
    expect(JSON.stringify(warning.mock.calls)).not.toContain(original.intentId);
    expect(voter.client.lifecycle().pendingIntentCount).toBe(1);
    expect(voter.sentIntents()).toEqual([original]);
    const saved = await store.getEvents(CREW_MATCH);
    expect(saved.at(-1)?.type).toBe(GameEventType.GameEnded);
    jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
    expect(voter.sentIntents()).toEqual([original, original]);
    await forward(voter.sentIntents()[1]);
    expect(voter.client.lifecycle().pendingIntentCount).toBe(0);
    expect(await store.getEvents(CREW_MATCH)).toEqual(saved);
    expect(host.getSessionForTests().events).toHaveLength(saved.length);
    expect(journalRevision(CREW_MATCH)).toBe(saved.length);
    expect((await store.getMatchMeta(CREW_MATCH)).status).toBe('completed');
  } finally {
    voter.close();
    await untilHostIdle(host);
    jest.useRealTimers();
    await battle.dispose();
    jest.restoreAllMocks();
  }
});

describe('ServerMatchHost stream generation across rewinds', () => {
  it.each([
    ['AdvancePhase', false],
    ['AdvancePhase', true],
    ['Concede', false],
    ['Concede', true],
  ] as const)(
    'retains a committed %s on the live client until the journal returns (replacement = %s)',
    async (kind, replace) => {
      await withDuel(async ({ files, host, targetRevision, openGuest }) => {
        const store = files.store();
        if (replace) await commitRewind(store, host, targetRevision);
        const guest = await openGuest();
        const before = await store.getEvents(MATCH_ID);
        const original = issueLostOrder(guest, kind);
        const forward = (order: ISentIntent) =>
          host.handleIntent(order, guest.latest().connectionKey, GUEST);
        const offline = jest
          .spyOn(store, 'isCapabilityDbAvailable')
          .mockReturnValue(false);
        let committed;
        const retrying = expect.objectContaining({
          kind: 'Error',
          code: 'STORE_FAILURE',
          intentId: original.intentId,
          recoveryAction: 'retry-committed-order',
        });
        try {
          const reply = await forward(original);
          committed = await store.getEvents(MATCH_ID);
          expect(committed.length).toBeGreaterThan(before.length);
          expect(guest.client.lifecycle().pendingIntentCount).toBe(1);
          expect(reply).toEqual([retrying]);
          expect(guest.sentIntents()).toEqual([original]);
          jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
          expect(guest.sentIntents()).toEqual([original, original]);
          expect(await forward(guest.sentIntents()[1])).toEqual([retrying]);
          expect(guest.client.lifecycle().pendingIntentCount).toBe(1);
          expect(host.getSessionForTests().events).toHaveLength(before.length);
          expect(journalRevision(MATCH_ID)).toBe(before.length);
          expect(guest.applied).toHaveLength(before.length);
        } finally {
          offline.mockRestore();
        }
        jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
        expect(guest.sentIntents()).toEqual([original, original, original]);
        await forward(guest.sentIntents()[2]);
        expect(guest.client.lifecycle().pendingIntentCount).toBe(0);
        expect(
          new Set(
            guest
              .latest()
              .reads.flatMap((frame) =>
                frame.kind === 'IntentAck' ? [frame.intentId] : [],
              ),
          ),
        ).toEqual(new Set([original.intentId]));
        expect(await store.getEvents(MATCH_ID)).toEqual(committed);
        expect(guest.applied).toEqual(committed.map((event) => event.type));
        expect(await counts(store, host)).toEqual(agreeing(committed.length));
        jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
        expect(guest.sentIntents()).toHaveLength(3);
        if (kind === 'Concede') {
          expect(committed.at(-1)?.type).toBe(GameEventType.GameEnded);
          expect((await store.getMatchMeta(MATCH_ID)).status).toBe('completed');
          return;
        }
        await createHostedTurnDriver(MATCH_ID).step(host, 'after-live-heal');
        const advanced = await store.getEvents(MATCH_ID);
        expect(advanced.length).toBeGreaterThan(committed.length);
        expect(await counts(store, host)).toEqual(agreeing(advanced.length));
      });
    },
  );

  it.each(['AdvancePhase', 'Concede'] as const)(
    'publishes a committed %s after reconnecting while the journal is offline',
    async (kind) => {
      await withDuel(async ({ files, host, openGuest }) => {
        const store = files.store();
        const guest = await openGuest();
        const original = issueLostOrder(guest, kind);
        const offline = jest
          .spyOn(store, 'isCapabilityDbAvailable')
          .mockReturnValue(false);
        try {
          const reply = await host.handleIntent(
            original,
            guest.latest().connectionKey,
            GUEST,
          );
          expect(reply).toMatchObject([
            {
              recoveryAction: 'retry-committed-order',
              intentId: original.intentId,
            },
          ]);
          guest.drop();
          await guest.resume();
          expect(guest.latest().reads).toContainEqual(
            expect.objectContaining({
              kind: 'OrderStatus',
              intentId: original.intentId,
              result: 'unconfirmed',
            }),
          );
          expect(guest.sentIntents()).toEqual([original]);
          expect(guest.client.lifecycle().pendingIntentCount).toBe(1);
        } finally {
          offline.mockRestore();
        }
        const committed = await store.getEvents(MATCH_ID);
        expect(host.getSessionForTests().events.length).toBeLessThan(
          committed.length,
        );
        jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
        await untilHostIdle(host);
        expect(guest.sentIntents()).toEqual([original, original]);
        await deliverResends(host, guest);
        jest.advanceTimersByTime(2 * HEARTBEAT_INTERVAL_MS);
        await untilHostIdle(host);
        expect(guest.sentIntents()).toEqual([original, original]);
        expect(guest.client.lifecycle().pendingIntentCount).toBe(0);
        expect(await counts(store, host)).toEqual(agreeing(committed.length));
        expect(await store.getEvents(MATCH_ID)).toEqual(committed);
        if (kind === 'Concede') {
          expect(committed.at(-1)?.type).toBe(GameEventType.GameEnded);
          expect((await store.getMatchMeta(MATCH_ID))?.status).toBe(
            'completed',
          );
        }
      });
    },
  );

  it('keeps a confirmed order through a temporary failure to verify membership', async () => {
    await withDuel(async ({ files, host, openGuest }) => {
      const store = files.store();
      const guest = await openGuest();
      const original = issueLostOrder(guest, 'AdvancePhase');
      const forward = (order: ISentIntent) =>
        host.handleIntent(order, guest.latest().connectionKey, GUEST);
      const offline = jest
        .spyOn(store, 'isCapabilityDbAvailable')
        .mockReturnValue(false);
      try {
        expect(await forward(original)).toEqual([
          expect.objectContaining({ recoveryAction: 'retry-committed-order' }),
        ]);
      } finally {
        offline.mockRestore();
      }
      const committed = await store.getEvents(MATCH_ID);
      const resolver = jest
        .spyOn(AuthorizedViewerResolver.prototype, 'resolve')
        .mockRejectedValueOnce(
          new MembershipSourceUnavailableError('private-source'),
        );
      try {
        jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
        const reply = await forward(guest.sentIntents()[1]);
        expect(reply).toEqual([
          expect.objectContaining({
            code: 'INTERNAL_ERROR',
            intentId: original.intentId,
          }),
        ]);
        expect(JSON.stringify(reply)).not.toContain('private-source');
        expect(guest.client.lifecycle().pendingIntentCount).toBe(1);
        expect(reply[0]).toHaveProperty(
          'recoveryAction',
          'retry-pending-admission',
        );
        expect(host.getSessionForTests().events.length).toBeLessThan(
          committed.length,
        );
      } finally {
        resolver.mockRestore();
      }
      jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
      expect(guest.sentIntents()).toEqual([original, original, original]);
      await forward(guest.sentIntents()[2]);
      expect(guest.client.lifecycle().pendingIntentCount).toBe(0);
      expect(await store.getEvents(MATCH_ID)).toEqual(committed);
      expect(await counts(store, host)).toEqual(agreeing(committed.length));
    });
  });

  it('settles a failure before commit without a heartbeat retry', async () => {
    await withDuel(async ({ files, host, openGuest }) => {
      const store = files.store();
      const guest = await openGuest();
      const before = await counts(store, host);
      const original = issueLostOrder(guest, 'AdvancePhase');
      const fail = jest
        .spyOn(store, 'appendCommandBatch')
        .mockRejectedValueOnce(new Error('pre-commit'));
      try {
        const reply = await host.handleIntent(
          original,
          guest.latest().connectionKey,
          GUEST,
        );
        expect(reply).toEqual([
          expect.objectContaining({ kind: 'Error', code: 'STORE_FAILURE' }),
        ]);
        expect(reply[0]).not.toHaveProperty('recoveryAction');
        expect(guest.client.lifecycle().pendingIntentCount).toBe(0);
        jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
        expect(guest.sentIntents()).toEqual([original]);
        expect(await counts(store, host)).toEqual(before);
        expect(
          await store.getCommandReceipt(MATCH_ID, original.intentId),
        ).toBeNull();
      } finally {
        fail.mockRestore();
      }
    });
  });

  it.each([false, true])(
    'keeps unmirrored events out of replays and heals for another seat after the author leaves (replacement = %s)',
    async (replace) => {
      await withDuel(async ({ files, host, targetRevision, openGuest }) => {
        const store = files.store();
        if (replace) await commitRewind(store, host, targetRevision);
        const guest = await openGuest();
        const before = await store.getEvents(MATCH_ID);
        const original = issueLostOrder(guest, 'AdvancePhase');
        const offline = jest
          .spyOn(store, 'isCapabilityDbAvailable')
          .mockReturnValue(false);
        try {
          await host.handleIntent(
            original,
            guest.latest().connectionKey,
            GUEST,
          );
          guest.drop();
          const observer = await joinObserver(host, MATCH_ID, GM, 'while-down');
          expect(historyOf(observer.latestReplay().events)).toEqual(
            historyOf(before),
          );
          expect(await host.getEventsFromSeq(before.length)).toEqual([]);
          expect((await store.getEvents(MATCH_ID)).length).toBeGreaterThan(
            before.length,
          );
          observer.detach(host);
        } finally {
          offline.mockRestore();
        }
        const committed = await store.getEvents(MATCH_ID);
        const observer = await joinObserver(host, MATCH_ID, GM, 'after-outage');
        expect(historyOf(observer.latestReplay().events)).toEqual(
          historyOf(committed),
        );
        expect(
          observer.frames.some((frame) => frame.kind === 'IntentAck'),
        ).toBe(false);
        expect(await counts(store, host)).toEqual(agreeing(committed.length));
        await guest.resume();
        await deliverResends(host, guest);
        expect(guest.client.lifecycle().pendingIntentCount).toBe(0);
        expect(guest.applied).toEqual(committed.map((event) => event.type));
        expect(await store.getEvents(MATCH_ID)).toEqual(committed);
      });
    },
  );

  it('heals before checking a different seat’s stale order and never sends it the author’s private reply', async () => {
    await withDuel(async ({ files, host, openGuest }) => {
      const store = files.store();
      const guest = await openGuest();
      const observer = await joinObserver(host, MATCH_ID, GM, GM_CONNECTION);
      const original = issueLostOrder(guest, 'AdvancePhase');
      const streamGeneration = observer.latestReplay().streamGeneration!;
      const fresh = {
        kind: 'Intent',
        matchId: MATCH_ID,
        playerId: GM,
        ts: WARM_RECONNECT_AT,
        intentId: 'other-seat',
        intent: { kind: 'Concede', side: 'player' },
        expectedHead: {
          streamGeneration,
          deliveryCursor: host.viewerIssued(GM) - 1,
        },
      } as const;
      const offline = jest
        .spyOn(store, 'isCapabilityDbAvailable')
        .mockReturnValue(false);
      try {
        await host.handleIntent(original, guest.latest().connectionKey, GUEST);
        const append = jest.spyOn(store, 'appendCommandBatch');
        try {
          const blocked = await host.handleIntent(fresh, GM_CONNECTION, GM);
          expect(blocked).toEqual([
            expect.objectContaining({
              kind: 'Error',
              code: 'STORE_FAILURE',
              intentId: fresh.intentId,
            }),
          ]);
          expect(blocked[0]).not.toHaveProperty('recoveryAction');
          expect(append).not.toHaveBeenCalled();
        } finally {
          append.mockRestore();
        }
      } finally {
        offline.mockRestore();
      }
      const committed = await store.getEvents(MATCH_ID);
      const drive = jest.spyOn(opponent, 'driveCoopOpponent');
      let after;
      try {
        after = await host.handleIntent(fresh, GM_CONNECTION, GM);
        // The recovered order may have handed control to an automated
        // opponent, even though the arriving order itself was refused.
        expect(drive).toHaveBeenCalledTimes(1);
      } finally {
        drive.mockRestore();
      }
      expect(after).toEqual([
        expect.objectContaining({
          kind: 'Error',
          code: 'STALE_BRANCH',
          intentId: fresh.intentId,
        }),
      ]);
      expect(
        observer.frames.filter((frame) => frame.kind === 'IntentAck'),
      ).toEqual([]);
      expect(
        observer.frames
          .filter((frame) => frame.kind === 'Error')
          .map((frame) => frame.intentId),
      ).toEqual([fresh.intentId, fresh.intentId]);
      expect(await counts(store, host)).toEqual(agreeing(committed.length));
      expect(
        await store.getCommandReceipt(MATCH_ID, fresh.intentId),
      ).toBeNull();
      expect(
        await host.handleIntent(original, guest.latest().connectionKey, GUEST),
      ).toEqual([]);
      expect(await store.getEvents(MATCH_ID)).toEqual(committed);
      expect(guest.latest().reads.at(-1)).toMatchObject({
        kind: 'IntentAck',
        intentId: original.intentId,
      });
    });
  });

  it.each(['retry', 'restart', 'disabled restart'] as const)(
    'protects a committed replacement command before the journal mirrors it on %s',
    async (recovery) => {
      await withDuel(async ({ files, host, targetRevision }) => {
        const store = files.store();
        await commitRewind(store, host, targetRevision);
        const branch = host.servedBranchId();
        const original = {
          kind: 'Intent',
          matchId: MATCH_ID,
          playerId: GM,
          ts: WARM_RECONNECT_AT,
          intentId: 'replacement-mirror-gap',
          intent: { kind: 'AdvancePhase' },
        } as const;
        const offline = jest
          .spyOn(store, 'isCapabilityDbAvailable')
          .mockReturnValue(false);
        const reply = await host.handleIntent(original, GM_CONNECTION, GM);
        offline.mockRestore();
        expect(reply).toEqual([
          expect.objectContaining({ kind: 'Error', code: 'STORE_FAILURE' }),
        ]);
        const committed = await store.getEvents(MATCH_ID);
        expect(
          committed.slice(targetRevision).map((event) => event.type),
        ).toEqual([GameEventType.InitiativeRolled]);
        expect(journalRevision(MATCH_ID)).toBe(targetRevision);
        expect(host.getSessionForTests().events).toHaveLength(targetRevision);
        if (recovery === 'retry') {
          const result = await host.handleIntent(original, GM_CONNECTION, GM);
          expect(result.filter((frame) => frame.kind === 'Error')).toEqual([]);
          expect(
            host.getSessionForTests().events.map((event) => event.id),
          ).toEqual(committed.map((event) => event.id));
          expect(await counts(store, host)).toEqual(agreeing(committed.length));
          expect(await host.handleIntent(original, GM_CONNECTION, GM)).toEqual(
            [],
          );
          return;
        }
        await untilHostIdle(host);
        const reopened = files.reopen();
        if (recovery === 'disabled restart') {
          // Rollback mode may not write the journal or archive evidence.
          _setCombatJournalAuthorityModeForTests('off');
          const stopped = await recoverActiveMatches(reopened);
          expect(stopped.hosts.has(MATCH_ID)).toBe(false);
          expect(stopped.failed).toContain(MATCH_ID);
          expect(await reopened.getEvents(MATCH_ID)).toEqual(committed);
          expect(journalRevision(MATCH_ID)).toBe(targetRevision);
          _setCombatJournalAuthorityModeForTests('enabled');
        }
        const recovered = await recoverActiveMatches(reopened);
        expect(recovered.failed).toEqual([]);
        const next = recovered.hosts.get(MATCH_ID);
        if (!next) throw new Error('Recovery built no host');
        seatHost(next);
        expect(next.servedBranchId()).toBe(branch);
        expect(await reopened.getEvents(MATCH_ID)).toEqual(committed);
        expect(await counts(reopened, next)).toEqual(
          agreeing(committed.length),
        );
        expect(await next.handleIntent(original, GM_CONNECTION, GM)).toEqual(
          [],
        );
        expect(await counts(reopened, next)).toEqual(
          agreeing(committed.length),
        );
      });
    },
  );
});
