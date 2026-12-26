/**
 * A vehicle or a fighter charges the capacitor of its PPC as a 'Mech does.
 * MegaMek 48fcb2f64a1b MekFileParser.java:472-487 (which PPC it feeds),
 * PPCHandler.java:73-107,226-232, TWRulesExplosions.java:163-173,
 * TWGameManager.java:22634.
 */
import {
  GameEventType,
  type ICriticalHitResolvedPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** Six light PPCs in the turret, three of them with a capacitor. */
const SCHREK = 'vehicles/Schrek II-X PPC Carrier';
/** One light PPC with a capacitor in the turret. */
const GOBLIN = 'vehicles/Goblin Medium Tank X';
/** The same in the only turret it has. */
const KAMISORI = 'vehicles/Kamisori Light Tank A';
/** A Clan ER PPC with a capacitor in the nose. */
const LUCIFER = 'aerospace/Lucifer III C';

const session = ({ session: battle }: ICatalogBattle) => battle.getSession();

const ppcs = (unit: ICatalogBattle['attacker']): readonly string[] =>
  unit.weapons.filter(({ name }) => /ppc/i.test(name)).map(({ id }) => id);

const of = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events.filter((event) => event.type === type).map((e) => e.payload as T);

const damage = (events: readonly IGameEvent[]) =>
  of<IDamageAppliedPayload>(events, GameEventType.DamageApplied).map(
    (hit) => hit.damage,
  );

/** The unit's orders but its ammunition dumps, which every vehicle has too. */
const gearOrders = (battle: ICatalogBattle, id = 'attacker') =>
  equipmentOrders(session(battle), id).filter(
    ({ weaponId }) => !weaponId?.startsWith('dump-ammo:'),
  );

/** Charge in its own activation; the opponent holds its fire first. */
function charge(battle: ICatalogBattle, id: 'attacker' | 'target') {
  if (id === 'attacker') battle.session.applyAttack('target', 'attacker', []);
  const [order] = gearOrders(battle, id);
  if (!order?.weaponId) throw new Error('No capacitor to charge');
  battle.session.switchEquipment(id, true, order.weaponId);
  battle.nextWeaponPhase();
  return order.weaponId;
}

describe('a vehicle with PPC capacitors', () => {
  it('may charge the first three of its six PPCs', () => {
    const battle = catalogBattle(SCHREK, 9);
    battle.session.applyAttack('target', 'attacker', []);
    const orders = gearOrders(battle);
    expect(orders.map(({ weaponId }) => weaponId)).toEqual(
      ppcs(battle.attacker).slice(0, 3),
    );
    expect(orders[0].label).toBe('Charge PPC Capacitor (Turret)');
  });

  it('hits for 5 more once charged, then is empty', () => {
    const battle = catalogBattle(GOBLIN, 9);
    const ppc = charge(battle, 'attacker');
    expect(damage(battle.fire([ppc], [6, 6, 3, 4]).events)).toEqual([10]);
    battle.nextWeaponPhase();
    expect(damage(battle.fire([ppc], [6, 6, 3, 4]).events)).toEqual([5]);
  });

  it('loses the PPC to an attack roll of 2 with a charge', () => {
    const battle = catalogBattle(GOBLIN, 9);
    const ppc = charge(battle, 'attacker');
    battle.fire([ppc], [1, 1]);
    expect(
      session(battle).currentState.units.attacker.componentDamage
        ?.weaponsDestroyed,
    ).toContain(ppc);
  });

  // Dice that hit the turret and roll "weapon destroyed"; the last die takes
  // the gun of the highest Battle Value on a 4-6.
  it('explodes for 15 when a critical takes a charged PPC', () => {
    const battle = catalogBattle(ATLAS, 3, KAMISORI);
    const ppc = charge(battle, 'target');
    const laser = battle.attacker.weapons.find(({ name }) =>
      /medium laser/i.test(name),
    )!.id;
    const { events } = battle.fire([laser], [6, 6, 6, 6, 5, 3, 5, 3, 6, 3]);
    expect(
      of<ICriticalHitResolvedPayload>(
        events,
        GameEventType.CriticalHitResolved,
      )[0],
    ).toMatchObject({ weaponId: ppc, explosionDamage: 15 });
    expect(damage(events)).toContain(15);
  });

  it('is charged again when the battle is rebuilt from its events', () => {
    const battle = catalogBattle(GOBLIN, 9);
    const ppc = charge(battle, 'attacker');
    const { id, events } = session(battle);
    expect(
      hydrateGameSessionFromEvents(id, events).currentState.units.attacker
        .ppcCapacitors,
    ).toEqual({ [ppc]: 'charged' });
  });
});

describe('a fighter with a PPC capacitor', () => {
  it('may charge it', () => {
    const battle = catalogBattle(LUCIFER, 9);
    battle.session.applyAttack('target', 'attacker', []);
    // Its two ATM launchers may also choose between their ER and HE rounds.
    expect(
      equipmentOrders(session(battle), 'attacker')
        .map((order) => order.weaponId)
        .filter((id) => !id?.startsWith('feed:lucifer-iii-c-clatm9-')),
    ).toEqual(ppcs(battle.attacker));
  });
});
