/**
 * Viewer-head admission while one viewer holds withheld history.
 *
 * Covers fixes 1 and 3 of the 2026-12-18 TLA-ts audit
 * (docs/audits/2026-12-18-tla-ts.md) on a projection that really withholds
 * events. Production refuses hosted fog until each viewer has a reveal
 * projection (B14). Version 4 already withholds a sealed weapon order
 * on an admitted, fog-off host. The first shooter's
 * `AttackDeclared` stays sealed from the other seat until the final firing
 * order locks, while the store, the journal and the shooter's own stream
 * all move on.
 *
 * In that window each viewer's head counts only what it was sent:
 *
 * - the sealed order leaves the other seat's `streamGeneration` alone and
 *   moves its delivery cursor by its public frames only, matching the
 *   server's own count of frames issued to it;
 * - an order on that seat's own head is admitted, and a head that counts
 *   the withheld event is `STALE_BRANCH` before mutation, with nothing in
 *   the refusal that names the sealed order or an authority position;
 * - an exact retry of either seat's committed order, after the revision
 *   moved on, is a private `IntentAck` on that seat's socket alone.
 *
 * The duel, durable store, journal, membership admission (`admitSocket`
 * with a connection key) and `handleSessionJoin` are real; nothing mocks
 * the publication boundary, fog or disclosure policy. Every frame is
 * recorded as raw JSON.
 * @spec openspec/specs/multiplayer-server/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 */

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IIntent } from '@/types/multiplayer/Protocol';

import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';

import type { IWireFrame } from './viewerHead.test-helpers';

import { createHostedTurnDriver } from './hostedRecoveryTurn.test-helpers';
import { intentAcks } from './viewerHead.test-helpers';
import {
  counts,
  current,
  expectCommitted,
  expectNoAuthorityFields,
  expectPrivateRetryAck,
  expectStaleBeforeMutation,
  MATCH_ID,
  registerViewerHeadMatch,
} from './viewerHeadMatch.test-helpers';
import {
  WARM_RECONNECT_GM,
  WARM_RECONNECT_GUEST,
} from './warmReconnectMatch.test-helpers';

/** The default 1v1 bootstrap: the GM holds the Player side. */
const ATTACKER = 'player-1-atlas-as7-d';
const TARGET = 'opponent-1-marauder-mad-3r';
const HOLD_FIRE: IIntent['intent'] = { kind: 'Pass', unitId: TARGET };

interface ISealedWindow {
  /** The GM's committed fire order, exactly as sent. */
  readonly order: IIntent;
  /** Id of the `AttackDeclared` the order appended. */
  readonly declarationId: string;
  readonly weaponIds: readonly string[];
}

registerViewerHeadMatch();

/** Every game event a viewer's frames carried, live or replayed. */
function eventsIn(
  frames: readonly IWireFrame[],
): { readonly id?: unknown; readonly type?: unknown }[] {
  return frames.flatMap((frame) => {
    if (
      frame.kind === 'Event' &&
      frame.event &&
      typeof frame.event === 'object'
    )
      return [
        frame.event as { readonly id?: unknown; readonly type?: unknown },
      ];
    if (frame.kind === 'ReplayChunk' && Array.isArray(frame.events))
      return frame.events as {
        readonly id?: unknown;
        readonly type?: unknown;
      }[];
    return [];
  });
}

/** Nothing in `frames` names the sealed order or an authority position. */
function expectNothingSealed(
  frames: readonly IWireFrame[],
  sealed: ISealedWindow,
): void {
  expectNoAuthorityFields(frames);
  const text = JSON.stringify(frames);
  expect(text).not.toContain(sealed.declarationId);
  expect(text).not.toContain(GameEventType.AttackDeclared);
  for (const weaponId of sealed.weaponIds) expect(text).not.toContain(weaponId);
}

/** The server's count of frames issued to this viewer, as a cursor. */
function issuedCursor(playerId: string): number {
  return current().host.viewerDeliveryIssuedForTests(playerId) - 1;
}

/**
 * Close movement, open the weapon phase with the GM's Atlas active, and
 * commit its fire on the GM's admitted socket. The order stays sealed
 * from the guest.
 */
async function openSealedWindow(
  healOnGuestJoin = false,
): Promise<ISealedWindow> {
  const { host, gm } = current();
  const turns = createHostedTurnDriver(MATCH_ID);
  await turns.driveTo(host, 'fog', GamePhase.WeaponAttack);
  expect(getActivePhaseUnitId(host.getSessionForTests())).toBe(ATTACKER);
  expect(turns.seatOf(GameSide.Player)).toBe(WARM_RECONNECT_GM);

  const weaponIds = (
    host as unknown as { readonly session: InteractiveSession }
  ).session
    .getUnitWeapons(ATTACKER)
    .filter((weapon) => /laser/i.test(weapon.name))
    .slice(0, 2)
    .map((weapon) => weapon.id);
  expect(weaponIds).toHaveLength(2);

  const order = gm.envelope(
    'gm-sealed-fire',
    { kind: 'Attack', attackerId: ATTACKER, targetId: TARGET, weaponIds },
    gm.head(),
  );
  if (healOnGuestJoin) {
    const { store, guest } = current();
    const offline = jest
      .spyOn(store, 'isCapabilityDbAvailable')
      .mockReturnValue(false);
    try {
      const failed = await gm.submit(order);
      expect(failed.sent).toEqual([
        expect.objectContaining({
          kind: 'Error',
          code: 'STORE_FAILURE',
          recoveryAction: 'retry-committed-order',
        }),
      ]);
      const pending = await counts();
      expect(pending.host).toBe(pending.journal);
      expect(pending.store).toBeGreaterThan(pending.host);
      await guest.join(true);
    } finally {
      offline.mockRestore();
    }
    await guest.join(true);
  } else {
    await expectCommitted(gm, order);
  }

  const declaration = host
    .getSessionForTests()
    .events.findLast((event) => event.type === GameEventType.AttackDeclared);
  if (!declaration) throw new Error('The fire order declared nothing');
  expect(
    (declaration.payload as { readonly attackerId?: string }).attackerId,
  ).toBe(ATTACKER);
  // Nothing revealed yet: the guest's firing order is still owed.
  expect(getActivePhaseUnitId(host.getSessionForTests())).toBe(TARGET);
  expect(
    host
      .getSessionForTests()
      .events.some((event) => event.type === GameEventType.AttacksRevealed),
  ).toBe(false);
  return { order, declarationId: declaration.id, weaponIds };
}

describe('ServerMatchHost viewer head with a sealed order withheld', () => {
  it('withholds a sealed shot during mirror failure, recovery publication and guest replay', async () => {
    const { guest, gm } = current();
    const mark = guest.allFrames().length;
    const sealed = await openSealedWindow(true);
    const seen = guest.allFrames().slice(mark);
    expectNothingSealed(seen, sealed);
    expect(intentAcks(seen)).toHaveLength(0);
    expect(
      eventsIn(gm.allFrames()).filter(
        (event) => event.id === sealed.declarationId,
      ),
    ).toHaveLength(1);
    const after = await counts();
    expect(after).toEqual({
      store: after.store,
      journal: after.store,
      host: after.store,
    });
    expect(guest.head().deliveryCursor).toBe(
      issuedCursor(WARM_RECONNECT_GUEST),
    );
    await expectPrivateRetryAck(gm, sealed.order);
    await expectCommitted(
      guest,
      guest.envelope('guest-final-lock', HOLD_FIRE, guest.head()),
    );
    const deliveries = guest.sockets.map(({ frames }) =>
      frames
        .filter(
          (frame) =>
            frame.kind === 'Event' &&
            (frame.event as { id?: string })?.id === sealed.declarationId,
        )
        .map((frame) => frame.deliverySequence),
    );
    expect(deliveries).toEqual([
      [expect.any(Number)],
      [expect.any(Number)],
      [expect.any(Number)],
    ]);
    expect(new Set(deliveries.flat()).size).toBe(1);
  });

  it('moves only the shooter past the sealed order; the other head counts what it was sent', async () => {
    const { guest, gm } = current();
    const guestBefore = guest.head();
    const gmBefore = gm.head();
    const before = await counts();
    const guestMark = guest.allFrames().length;
    const gmMark = gm.allFrames().length;

    const sealed = await openSealedWindow();
    const after = await counts();

    // The GM's own stream carries the order; the guest's does not.
    expect(eventsIn(gm.allFrames().slice(gmMark)).map((e) => e.id)).toContain(
      sealed.declarationId,
    );
    const guestSaw = guest.allFrames().slice(guestMark);
    expect(eventsIn(guestSaw).map((e) => e.id)).not.toContain(
      sealed.declarationId,
    );
    expectNothingSealed(guestSaw, sealed);

    // The withheld event consumed no guest delivery number: the head the
    // guest computes is exactly what the server issued to it.
    const guestAfter = guest.head();
    const gmAfter = gm.head();
    expect(guestAfter.streamGeneration).toBe(guestBefore.streamGeneration);
    expect(gmAfter.streamGeneration).toBe(gmBefore.streamGeneration);
    expect(guestAfter.deliveryCursor).toBe(issuedCursor(WARM_RECONNECT_GUEST));
    expect(gmAfter.deliveryCursor).toBe(issuedCursor(WARM_RECONNECT_GM));
    const guestMoved = guestAfter.deliveryCursor - guestBefore.deliveryCursor;
    const gmMoved = gmAfter.deliveryCursor - gmBefore.deliveryCursor;
    expect(gmMoved).toBeGreaterThan(guestMoved);
    expect(after.store - before.store).toBeGreaterThan(guestMoved);
    expect(after.journal).toBe(after.store);
  });

  it('refuses a guest head that counts the withheld order, then admits the guest on its own head', async () => {
    const { guest } = current();
    const sealed = await openSealedWindow();
    const own = guest.head();

    // A head one past what the guest was sent: what a client would quote
    // if the hidden order had consumed a number.
    for (const [index, deliveryCursor] of [
      own.deliveryCursor + 1,
      own.deliveryCursor + 2,
    ].entries()) {
      await expectStaleBeforeMutation(
        guest,
        guest.envelope(`guest-counts-hidden-${index}`, HOLD_FIRE, {
          ...own,
          deliveryCursor,
        }),
        (frames) => expectNothingSealed(frames, sealed),
      );
      expect(guest.head()).toEqual(own);
    }

    // The guest's own head, which never counted the sealed order, commits.
    await expectCommitted(
      guest,
      guest.envelope('guest-holds-fire', HOLD_FIRE, own),
    );
  });

  it('answers the exact retry of each seat with a private ack after the revision moved past its cursor', async () => {
    const { guest, gm } = current();
    const sealed = await openSealedWindow();

    // The guest commits on a head that never counted the sealed order.
    const guestOrder = guest.envelope(
      'guest-final-lock',
      HOLD_FIRE,
      guest.head(),
    );
    await expectCommitted(guest, guestOrder);

    // Both orders' heads are now behind the issued cursors.
    expect(guest.head()).not.toEqual(guestOrder.expectedHead);
    expect(gm.head()).not.toEqual(sealed.order.expectedHead);

    await expectPrivateRetryAck(guest, guestOrder);
    await expectPrivateRetryAck(gm, sealed.order);

    // The guest's retry ack carries nothing about the GM's order.
    expect(JSON.stringify(intentAcks(guest.latest().frames))).not.toContain(
      sealed.declarationId,
    );
  });
});
