/**
 * A player switches on the Radical Heat Sink System of a Lament LMT-2R (15
 * double heat sinks). MegaMek 48fcb2f64a1b HeatResolver.java:77,136,164-234,506,
 * TWRulesEquipment.java:139, Entity.java:8292-8310.
 */
import { SeededRandom } from '@/simulation/core';
import { runHeatPhase } from '@/simulation/runner/phases/postCombatHeat';
import { GameEventType, GamePhase, type IGameEvent } from '@/types/gameplay';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import { createCriticalHitResolvedEvent } from '@/utils/gameplay/gameEvents';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';
import { recordEvent } from './recordEvent';

const LAMENT = 'battlemechs/6-dark-age/experimental/Lament LMT-2R';
const ORDER = 'radical-heat-sinks';

const unit = ({ session }: ICatalogBattle) =>
  session.getSession().currentState.units.attacker;

const orders = (battle: ICatalogBattle) =>
  equipmentOrders(battle.session.getSession(), 'attacker');

const payloads = <T>(
  { session }: ICatalogBattle,
  turn: number,
  type: GameEventType,
): T[] =>
  session
    .getSession()
    .events.filter(
      (event) =>
        event.turn === turn &&
        event.type === type &&
        (event.payload as { unitId?: string }).unitId === 'attacker',
    )
    .map((event) => event.payload as T);

/** The attacker orders in its own activation; the opponent holds fire first. */
function switchSinks(battle: ICatalogBattle, on = true): void {
  battle.session.applyAttack('target', 'attacker', []);
  battle.session.switchEquipment('attacker', on, ORDER);
}

/** Fire everything and miss, then play the heat phase with `heatDice`. */
function volley(battle: ICatalogBattle, heatDice: readonly number[]) {
  const { turn } = battle.session.getSession().currentState;
  battle.fire(
    battle.attacker.weapons.map(({ id }) => id),
    Array(10).fill(1),
  );
  battle.load(heatDice);
  battle.nextWeaponPhase();
  return {
    turn,
    checks: payloads<{ uses: number; targetNumber: number; failed: boolean }>(
      battle,
      turn,
      GameEventType.RadicalHeatSinksChecked,
    ),
    sunk: payloads<{ amount: number }>(
      battle,
      turn,
      GameEventType.HeatDissipated,
    ).map(({ amount }) => Math.abs(amount)),
    firing: payloads<{ source: string; amount: number }>(
      battle,
      turn,
      GameEventType.HeatGenerated,
    )
      .filter(({ source }) => source === 'firing')
      .map(({ amount }) => amount),
  };
}

describe('a Lament LMT-2R with a Radical Heat Sink System', () => {
  it('is offered the switch and sinks one more point for each heat sink', () => {
    const off = catalogBattle(LAMENT, 6);
    expect(orders(off).map(({ weaponId, on }) => [weaponId, on])).toEqual([
      [ORDER, true],
    ]);
    const plain = volley(off, []);
    expect(plain.sunk).toEqual([30]);
    expect(plain.checks).toEqual([]);

    const on = catalogBattle(LAMENT, 6);
    switchSinks(on);
    const cooled = volley(on, [6, 6]);
    expect(cooled.sunk).toEqual([45]);
    expect(cooled.checks).toEqual([
      expect.objectContaining({ uses: 1, targetNumber: 3, failed: false }),
    ]);
  });

  it('fails on 3, 5, 7, 10, 11 and always on the sixth turn in a row', () => {
    const battle = catalogBattle(LAMENT, 6);
    const targets = Array.from({ length: 6 }, () => {
      switchSinks(battle);
      return volley(battle, [6, 6]).checks[0];
    });
    expect(targets.map(({ targetNumber }) => targetNumber)).toEqual([
      3, 5, 7, 10, 11, 13,
    ]);
    expect(targets.map(({ failed }) => failed)).toEqual([
      false,
      false,
      false,
      false,
      false,
      true,
    ]);
  });

  it('cools off one step for a turn of rest after the first', () => {
    const battle = catalogBattle(LAMENT, 6);
    for (let turn = 0; turn < 3; turn++) {
      switchSinks(battle);
      volley(battle, [6, 6]);
    }
    volley(battle, []);
    switchSinks(battle);
    // Three uses, one turn off (3 -> 1 after the two steps), then a use again.
    expect(volley(battle, [6, 6]).checks[0].uses).toBe(2);
  });

  it('is destroyed by a failure, still cooling that turn, and runs hotter', () => {
    const battle = catalogBattle(LAMENT, 6);
    switchSinks(battle);
    const failed = volley(battle, [1, 1]);
    expect(failed.checks[0].failed).toBe(true);
    expect(failed.sunk).toEqual([45]);
    expect(orders(battle)).toEqual([]);
    const slots = unit(battle).criticalSlotManifest?.right_torso ?? [];
    expect(
      slots.filter(
        (slot) => slot.destroyed && slot.componentName.includes('Radical'),
      ),
    ).toHaveLength(1);

    const after = volley(battle, []);
    expect(after.sunk).toEqual([30]);
    expect(after.firing).toEqual([(failed.firing[0] ?? 0) + 2]);
  });

  it('adds its movement point only from the turn after a hit in the firing', () => {
    const plain = volley(catalogBattle(LAMENT, 6), []).firing[0];
    const battle = catalogBattle(LAMENT, 6);
    const slotIndex = unit(battle).criticalSlotManifest!.right_torso!.findIndex(
      (slot) => slot.componentName.includes('Radical'),
    );
    recordEvent(battle.session, (game, sequence) =>
      createCriticalHitResolvedEvent({
        gameId: game.id,
        sequence,
        turn: game.currentState.turn,
        phase: GamePhase.WeaponAttack,
        unitId: 'attacker',
        location: 'right_torso',
        slotIndex,
        componentType: 'equipment',
        componentName: 'Radical Heat Sink System',
        effect: 'destroyed',
        destroyed: true,
      }),
    );

    expect(volley(battle, []).firing).toEqual([(plain ?? 0) + 1]);
    expect(volley(battle, []).firing).toEqual([(plain ?? 0) + 2]);
  });

  it('does not count the system as a heat sink when a critical hits it', () => {
    const battle = catalogBattle(LAMENT, 6);
    const slots = unit(battle).criticalSlotManifest?.right_torso ?? [];
    expect(
      slots.find((slot) => slot.componentName.includes('Radical'))
        ?.componentType,
    ).toBe('equipment');
  });

  it('is rolled by the automatic battle runner too', () => {
    const battle = catalogBattle(LAMENT, 6);
    switchSinks(battle);
    const state = battle.session.getSession().currentState;
    const events: IGameEvent[] = [];
    const after = runHeatPhase({
      state: { ...state, phase: GamePhase.Heat },
      events,
      gameId: state.gameId,
      random: new SeededRandom(3),
    });
    expect(
      events.filter(
        ({ type }) => type === GameEventType.RadicalHeatSinksChecked,
      ),
    ).toHaveLength(1);
    expect(after.units.attacker.radicalHeatSinkUses).toBe(1);
  });
});
