/**
 * Delivery numbers given again after a loss are the ones given before.
 *
 * A guest is sent a battle with moves, attacks and a surrender. After each
 * step all their numbers are thrown away, in memory and in the file, and a new
 * tab is sent the whole battle. The numbers it gets must name the same events
 * as before, whether the guest was there all the time or missed a part.
 */
import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IIntent } from '@/types/multiplayer/Protocol';

import {
  MAX_VIEWER_UNACKED,
  type ViewerDeliveryCursors,
} from '@/lib/multiplayer/server/projection/ViewerDeliveryCursors';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { nowIso, RECONNECT_MAX_MS } from '@/types/multiplayer/Protocol';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';

import { joinObserver } from './generationRecovery.test-helpers';
import { createHostedTurnDriver } from './hostedRecoveryTurn.test-helpers';
import { withDuel } from './recoveryDuel.test-helpers';
import {
  installWarmReconnectEnvironment,
  untilHostIdle,
} from './warmReconnectEnvironment.test-helpers';
import {
  warmReconnectMeta,
  WARM_RECONNECT_GM as GM,
  WARM_RECONNECT_GUEST as GUEST,
  WARM_RECONNECT_MATCH_ID as MATCH_ID,
} from './warmReconnectMatch.test-helpers';

installWarmReconnectEnvironment();
jest.setTimeout(60000);

/** The duel is made with this same object. */
const config = warmReconnectMeta.config as { fogOfWar?: boolean };
afterEach(() => {
  delete config.fogOfWar;
});

it.each([
  ['is always there', 'open'],
  ['is sent each phase only when it is over', 'open'],
  ['is always there', 'hidden'],
  ['is sent each phase only when it is over', 'hidden'],
])(
  'gives the same numbers again when the guest %s in a battle with %s information',
  async (presence, information) => {
    if (information === 'hidden') config.fogOfWar = true;
    await withDuel(async ({ files, host, openGuest }) => {
      const turns = createHostedTurnDriver(MATCH_ID);
      const wire = await openGuest();
      const battle = () => host.getSessionForTests().currentState;
      const { session, deliveryCursors } = host as unknown as {
        session: InteractiveSession;
        deliveryCursors: ViewerDeliveryCursors;
      };
      let orders = 0;
      const order = async (intent: object, playerId: string) => {
        orders += 1;
        await turns.submit(host, {
          intentId: `order-${orders}`,
          playerId,
          intent: intent as IIntent['intent'],
        });
      };
      const eventsByNumber = () => {
        const { delivered } = deliveryCursors as unknown as {
          delivered: ReadonlyMap<string, readonly number[]>;
        };
        return [...(delivered.get(GUEST) ?? [])];
      };

      const outOfOrder: number[] = [];
      const numberAgain = async () => {
        await untilHostIdle(host);
        const before = eventsByNumber();
        outOfOrder.push(
          before.filter((event, index) => event < (before[index - 1] ?? 0))
            .length,
        );
        deliveryCursors.discardAll();
        files
          .store()
          .getDatabase()
          .prepare('DELETE FROM mp_viewer_delivery WHERE match_id = ?')
          .run(MATCH_ID);
        const tab = await joinObserver(host, MATCH_ID, GUEST, `tab-${orders}`);
        tab.detach(host);
        expect(eventsByNumber()).toEqual(before);
      };
      /** Give every unit its order for this phase, then close the phase. */
      const playPhase = async (give: (unitId: string) => Promise<void>) => {
        const { turn, phase } = battle();
        // Nothing new is sent to a player who has confirmed too little.
        const behind =
          presence === 'is always there'
            ? undefined
            : jest
                .spyOn(deliveryCursors, 'unacked')
                .mockReturnValue(MAX_VIEWER_UNACKED);
        for (;;) {
          const unitId = getActivePhaseUnitId(host.getSessionForTests());
          if (!unitId) break;
          await give(unitId);
          if (!behind) await numberAgain();
        }
        await turns.finishPhase(host, `end-${turn}-${phase}`);
        if (behind) {
          behind.mockRestore();
          wire.drop();
          jest.advanceTimersByTime(RECONNECT_MAX_MS);
          await wire.join();
        }
        await numberAgain();
      };
      const seatOf = (unitId: string) =>
        turns.seatOf(battle().units[unitId].side);
      const move = (unitId: string) => {
        const { position, side } = battle().units[unitId];
        const ahead = side === GameSide.Player ? -1 : 1;
        return order(
          {
            kind: 'Move',
            unitId,
            to: { q: position.q, r: position.r + ahead },
            facing: side === GameSide.Player ? 0 : 3,
            movementType: 'walk',
          },
          seatOf(unitId),
        );
      };
      const attack = (attackerId: string) =>
        order(
          {
            kind: 'Attack',
            attackerId,
            targetId: Object.keys(battle().units).find(
              (id) =>
                battle().units[id].side !== battle().units[attackerId].side,
            ),
            weaponIds: session
              .getUnitWeapons(attackerId)
              .filter(({ name }) => /lrm|ppc/i.test(name))
              .map(({ id }) => id),
          },
          seatOf(attackerId),
        );

      await turns.playToWeaponAttack(host, 'first');
      await playPhase(attack);
      await turns.driveTo(host, 'second', GamePhase.Movement, 2);
      await playPhase(move);
      await playPhase(attack);
      await order({ kind: 'Concede', side: 'player' }, GM);
      await numberAgain();

      const { events } = host.getSessionForTests();
      const count = (type: GameEventType) =>
        events.filter((event) => event.type === type).length;
      expect([
        count(GameEventType.MovementDeclared),
        count(GameEventType.AttackDeclared) > 3,
        count(GameEventType.AttackInvalid),
        count(GameEventType.GameEnded),
      ]).toEqual([2, true, 0, 1]);
      // An open battle has orders that are sent later than they were given.
      // With hidden information the reveal carries them.
      if (information === 'open')
        expect(Math.max(...outOfOrder)).toBeGreaterThan(1);
      else expect(Math.max(...outOfOrder)).toBe(0);
    });
  },
);

// A unit that fails to stand up may have points left to go on with. Its order
// then stays secret, and the fall is told, until a later order ends the move.
it.each(['stays down', 'turns on the ground'])(
  'gives the same numbers again when a unit fails to stand up and %s',
  async (then) => {
    await withDuel(async ({ files, host }) => {
      const turns = createHostedTurnDriver(MATCH_ID);
      const guest = await joinObserver(host, MATCH_ID, GUEST, 'guest-page');
      const { capture, deliveryCursors } = host as unknown as {
        capture: { d6: () => number };
        deliveryCursors: ViewerDeliveryCursors;
      };
      const standRolls: number[] = [];
      const others = [4, 3, 5, 3, 4, 2, 4];
      let rolled = 0;
      jest
        .spyOn(capture, 'd6')
        .mockImplementation(
          () => standRolls.shift() ?? others[rolled++ % others.length],
        );
      const order = (intentId: string, intent: object) =>
        turns.submit(host, {
          intentId,
          playerId: GM,
          intent: intent as IIntent['intent'],
        });
      const unit = () => host.getSessionForTests().currentState.units[unitId];

      await turns.driveTo(host, 'first', GamePhase.Movement, 2);
      const unitId = getActivePhaseUnitId(host.getSessionForTests())!;
      expect(unit().side).toBe(GameSide.Player);
      await order('prone', { kind: 'GoProne', unitId });
      await turns.driveTo(host, 'second', GamePhase.Movement, 3);
      const move = async (intentId: string, how: object) => {
        const { position, facing } = unit();
        await order(intentId, {
          kind: 'Move',
          unitId,
          to: { q: position.q, r: position.r },
          facing,
          movementType: 'walk',
          ...how,
        });
        return host
          .getSessionForTests()
          .events.findLast(
            ({ type }) => type === GameEventType.MovementDeclared,
          )!.sequence;
      };
      const sent = () =>
        (
          deliveryCursors as unknown as {
            delivered: ReadonlyMap<string, readonly number[]>;
          }
        ).delivered.get(GUEST)!;
      standRolls.push(1, 1);
      const failed = await move('stand', {});
      expect(getActivePhaseUnitId(host.getSessionForTests())).toBe(unitId);
      // The fall is told, the order is not.
      expect(sent().at(-1)).toBeGreaterThan(failed);
      expect(sent()).not.toContain(failed);
      if (then === 'turns on the ground') {
        await move('turn', {
          facing: (unit().facing + 1) % 6,
          stayProne: true,
        });
        const { events } = host.getSessionForTests();
        expect(
          events.filter(
            ({ type, sequence }) =>
              type === GameEventType.MovementDeclared && sequence > failed,
          ),
        ).toHaveLength(1);
      }
      if (getActivePhaseUnitId(host.getSessionForTests()) === unitId)
        await order('hold', { kind: 'Pass', unitId });
      await untilHostIdle(host);
      const before = [...sent()];
      expect(before.indexOf(failed)).toBeGreaterThan(
        before.indexOf(failed + 1),
      );

      guest.detach(host);
      deliveryCursors.discardAll();
      files
        .store()
        .getDatabase()
        .prepare('DELETE FROM mp_viewer_delivery WHERE match_id = ?')
        .run(MATCH_ID);
      await joinObserver(host, MATCH_ID, GUEST, 'new-page');
      expect(sent()).toEqual(before);
    });
  },
);

// What a player is sent at once depends on their side, so numbers can only be
// given again if that is still the same.
it('lets nobody change sides once the battle has begun', async () => {
  await withDuel(async ({ files, host }) => {
    const { seats = [], sideAssignments } = await files
      .store()
      .getMatchMeta(MATCH_ID);
    const seat = seats.find(({ occupant }) => occupant?.playerId === GM)!;
    for (const kind of ['LeaveSeat', 'OccupySeat'] as const) {
      const [answer] = await host.handleIntent(
        {
          kind: 'Intent',
          matchId: MATCH_ID,
          ts: nowIso(),
          playerId: GUEST,
          intentId: kind,
          intent: { kind, slotId: seat.slotId } as IIntent['intent'],
        },
        'guest-seat',
        GUEST,
      );
      expect(answer).toMatchObject({ kind: 'Error' });
    }
    const after = await files.store().getMatchMeta(MATCH_ID);
    expect([after.seats, after.sideAssignments]).toEqual([
      seats,
      sideAssignments,
    ]);
  });
});
