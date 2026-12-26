/**
 * A hosted match without fog in which `guest` orders a squad to set off its
 * implants: the other player learns of it with the shots of the phase, as of
 * any other attack, and a screen that comes back earlier learns nothing.
 */
import type { IGameEvent, UnitOrder } from '@/types/gameplay';

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { GameEventType, GamePhase } from '@/types/gameplay';
import { livingTroopers } from '@/utils/gameplay/infantry/smallUnitLocations';

import { CrewBattle, refusals } from './coopUnitControl.test-helpers';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';

const ZOMBIES = 'infantry:manei-domini-attack-squad-tau-zombie';

const realFetch = global.fetch;
let battle: CrewBattle;

afterEach(async () => {
  await battle.dispose();
  global.fetch = realFetch;
  resetCanonicalUnitService();
});

/** The events this player's screen was sent, in the order they arrived. */
const seenBy = (playerId: string) =>
  battle.sockets
    .get(playerId)!
    .frames.flatMap((frame) =>
      frame.kind === 'Event'
        ? [frame.event as IGameEvent]
        : frame.kind === 'ReplayChunk'
          ? (frame.events as readonly IGameEvent[])
          : [],
    );

const ordersOn = (playerId: string) =>
  seenBy(playerId)
    .filter(({ type }) => type === GameEventType.UnitOrderGiven)
    .map(({ payload }) => (payload as { order: UnitOrder }).order);

/** The squad acts first or last in the weapon phase. */
it.each([
  ['first', undefined],
  ['last', 2],
] as const)(
  'keeps the detonation of the unit that acts %s for the reveal (troopers: %s)',
  async (place, troopers) => {
    resetCanonicalUnitService();
    global.fetch = publicCatalogFetch();
    battle = await CrewBattle.open({
      authority: false,
      teams: true,
      meta: (meta) => ({
        ...meta,
        unitBootstrap: meta.unitBootstrap?.map((unit) => ({
          ...unit,
          unitRef: ZOMBIES,
        })),
      }),
    });
    await battle.untilPhase(GamePhase.WeaponAttack);
    if (place === 'last') {
      const waiting = () =>
        Object.values(battle.state.units).filter(
          ({ lockState }) => lockState !== 'locked',
        ).length;
      await battle.passUntil(() => waiting() === 1);
    }
    const actor = battle.activeUnitId!;
    const by = battle.commander(actor);
    const other =
      battle.state.units[actor].side === 'player' ? 'guest' : 'host';
    const order = async () =>
      expect(
        refusals(
          await battle.order(by, {
            kind: 'UnitOrder',
            unitId: actor,
            order: 'detonate',
            ...(troopers && { troopers }),
          }),
        ),
      ).toEqual([]);
    await order();
    expect(ordersOn(by)).toEqual(['detonate']);
    const alive = () => livingTroopers(battle.state.units[actor].structure);
    const before = alive();
    if (place === 'first') {
      expect(ordersOn(other)).toEqual([]);
      await battle.drop(other);
      await battle.join(other);
      expect(ordersOn(other)).toEqual([]);
      await battle.passUntil(() => battle.activeUnitId === null);
    }
    const recorded = battle.host.getSessionForTests().events;
    const placeOf = (wanted: GameEventType) =>
      recorded.findLastIndex(({ type }) => type === wanted);
    expect(placeOf(GameEventType.UnitOrderGiven)).toBeLessThan(
      placeOf(GameEventType.AttacksRevealed),
    );
    // The shots are open now, and nothing has gone off yet.
    expect(battle.state.units[actor].destroyed).toBe(false);
    expect(ordersOn(other)).toEqual(['detonate']);
    await battle.nextPhase('host');
    expect(alive()).toBe(troopers ? before - troopers : 0);
    expect(battle.state.units[actor].destroyed).toBe(!troopers);
    expect(ordersOn(other)).toEqual(['detonate']);
  },
);
