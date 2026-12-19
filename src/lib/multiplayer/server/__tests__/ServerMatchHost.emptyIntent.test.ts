/**
 * A fresh combat order the engine accepts but that changes nothing.
 *
 * TLA-ts audit (docs/audits/2026-12-18-tla-ts.md): a second `Withdraw`
 * for a unit that is already withdrawing is a sticky no-op in the engine
 * (`declarePlayerWithdrawal` returns the session unchanged), so the host
 * decides an empty batch. Before the fix neither the journal-authority
 * path nor the legacy path answered it: the client kept the order pending
 * forever and resent it on every reconnect.
 *
 * Desired outcome, with journal authority off and on: the submitter alone
 * gets one `INVALID_INTENT` correlated by the new `intentId`; nobody gets
 * an event or acknowledgement; store, host and journal do not move; no
 * receipt is written; and the real client settles the order, so it has
 * nothing pending and resends nothing after a reconnect.
 *
 * The client, host and both SQLite files are real; only the socket is
 * in-process. The order carries a new id and the client's own current
 * head, so a refusal cannot be a duplicate or a stale-head refusal.
 * @spec openspec/specs/multiplayer-server/spec.md
 */

import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { GameEventType, GameSide } from '@/types/gameplay';

import { _setCombatJournalAuthorityModeForTests } from '../matchJournalAuthority';
import { counts } from './recoveryDuel.test-helpers';
import { headOf } from './viewerHead.test-helpers';
import {
  endWarmReconnectCase,
  installWarmReconnectEnvironment,
  installWarmReconnectTimers,
} from './warmReconnectEnvironment.test-helpers';
import {
  startRewindableDuel,
  WARM_RECONNECT_GM,
  WARM_RECONNECT_GUEST,
  WARM_RECONNECT_MATCH_ID,
} from './warmReconnectMatch.test-helpers';
import { createWarmReconnectFiles } from './warmReconnectStorage.test-helpers';
import {
  createWarmReconnectWire,
  type ISentIntent,
  type IWarmReconnectWire,
} from './warmReconnectWire.test-helpers';

const MATCH_ID = WARM_RECONNECT_MATCH_ID;

jest.setTimeout(30000);
installWarmReconnectEnvironment();

function framesOfKind(
  frames: readonly IServerMessage[],
  kind: IServerMessage['kind'],
): IServerMessage[] {
  return frames.filter((frame) => frame.kind === kind);
}

/** The newest intent the client wrote, across every socket. */
function lastSent(wire: IWarmReconnectWire): ISentIntent {
  const sent = wire.sentIntents().at(-1);
  if (!sent) throw new Error('The client sent no intent');
  return sent;
}

describe('ServerMatchHost empty command batch', () => {
  it.each([
    { journalAuthority: false, mode: 'journal off' },
    { journalAuthority: true, mode: 'journal on' },
  ])(
    'refuses a second Withdraw of a withdrawing unit, $mode',
    async ({ journalAuthority }) => {
      const files = await createWarmReconnectFiles();
      _setCombatJournalAuthorityModeForTests(
        journalAuthority ? 'enabled' : null,
      );
      const wires: IWarmReconnectWire[] = [];
      try {
        const store = files.store();
        const { host } = await startRewindableDuel(store, journalAuthority);
        installWarmReconnectTimers();
        const guest = createWarmReconnectWire(host, {
          matchId: MATCH_ID,
          playerId: WARM_RECONNECT_GUEST,
          token: 'test-guest-token',
        });
        wires.push(guest);
        const gm = createWarmReconnectWire(host, {
          matchId: MATCH_ID,
          playerId: WARM_RECONNECT_GM,
          token: 'test-gm-token',
        });
        wires.push(gm);
        await guest.join();
        await gm.join();
        const guestErrors: unknown[] = [];
        guest.client.on('error', (error) => guestErrors.push(error));

        // The guest sits on the opponent side; this is its own unit.
        const unitId = Object.values(
          host.getSessionForTests().currentState.units,
        ).find((unit) => unit.side === GameSide.Opponent)?.id;
        if (!unitId) throw new Error('The duel has no opponent unit');

        // Arrange: the first Withdraw commits and the client settles it.
        guest.client.send({ kind: 'Withdraw', unitId, edge: 'north' });
        const first = lastSent(guest);
        const storeBeforeFirst = (await store.getEvents(MATCH_ID)).length;
        await host.handleIntent(
          first,
          guest.latest().connectionKey,
          WARM_RECONNECT_GUEST,
        );
        const firstAppended = (await store.getEvents(MATCH_ID))
          .slice(storeBeforeFirst)
          .map((event) => event.type);
        expect(firstAppended).toContain(GameEventType.WithdrawalDeclared);
        expect(
          await store.getCommandReceipt(MATCH_ID, first.intentId),
        ).not.toBeNull();
        expect(
          host.getSessionForTests().currentState.units[unitId],
        ).toMatchObject({ isWithdrawing: true, retreatTargetEdge: 'north' });
        expect(guest.client.lifecycle().pendingIntentCount).toBe(0);
        expect(guestErrors).toEqual([]);

        // Act: a new id on the client's current head, toward another edge.
        guest.client.send({ kind: 'Withdraw', unitId, edge: 'south' });
        const second = lastSent(guest);
        expect(second.intentId).not.toBe(first.intentId);
        expect(second.expectedHead).toEqual(
          journalAuthority ? headOf(guest.latest().reads) : undefined,
        );
        const pendingWhileSent = guest.client.lifecycle().pendingIntentCount;
        const before = await counts(store, host, journalAuthority);
        const guestMark = guest.latest().reads.length;
        const gmMark = gm.latest().reads.length;
        const returned = await host.handleIntent(
          second,
          guest.latest().connectionKey,
          WARM_RECONNECT_GUEST,
        );
        const guestFrames = guest.latest().reads.slice(guestMark);
        const gmFrames = gm.latest().reads.slice(gmMark);
        const refusals = framesOfKind(guestFrames, 'Error');

        const facts = {
          pendingWhileSent,
          guestErrors: refusals.map((frame) =>
            frame.kind === 'Error'
              ? { code: frame.code, intentId: frame.intentId }
              : null,
          ),
          guestEvents: framesOfKind(guestFrames, 'Event').length,
          guestAcks: framesOfKind(guestFrames, 'IntentAck').length,
          returnedEvents: framesOfKind(returned, 'Event').length,
          returnedAcks: framesOfKind(returned, 'IntentAck').length,
          gmFrames: gmFrames
            .map((frame) => frame.kind)
            .filter(
              (kind) =>
                kind === 'Error' || kind === 'Event' || kind === 'IntentAck',
            ),
          counts: await counts(store, host, journalAuthority),
          receipt: await store.getCommandReceipt(MATCH_ID, second.intentId),
          unit: {
            isWithdrawing:
              host.getSessionForTests().currentState.units[unitId]
                .isWithdrawing,
            retreatTargetEdge:
              host.getSessionForTests().currentState.units[unitId]
                .retreatTargetEdge,
          },
          clientErrorCodes: guestErrors.map(
            (error) => (error as { code?: unknown }).code,
          ),
          pendingAfterRefusal: guest.client.lifecycle().pendingIntentCount,
        };
        expect(facts).toEqual({
          pendingWhileSent: 1,
          guestErrors: [{ code: 'INVALID_INTENT', intentId: second.intentId }],
          guestEvents: 0,
          guestAcks: 0,
          returnedEvents: 0,
          returnedAcks: 0,
          gmFrames: [],
          counts: before,
          receipt: null,
          unit: { isWithdrawing: true, retreatTargetEdge: 'north' },
          clientErrorCodes: ['INVALID_INTENT'],
          pendingAfterRefusal: 0,
        });

        // A reconnect must not resend the settled order.
        guest.drop();
        await guest.resume();
        expect(
          guest.latest().writes.filter((frame) => frame.kind === 'Intent'),
        ).toEqual([]);
        expect(guest.client.lifecycle().pendingIntentCount).toBe(0);
        expect((await store.getEvents(MATCH_ID)).length).toBe(before.store);
      } finally {
        for (const wire of wires) wire.close();
        await endWarmReconnectCase(files);
      }
    },
  );
});
