/**
 * Blood Stalker on catalog units: the pilot names one enemy in a battle, and
 * every shot from then on counts it. MegaMek 48fcb2f64
 * ComputeAbilityMods.java:107-114, ServerHelper.java:513-520.
 */
import type { IAttackDeclaredPayload } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import { deriveState } from '@/utils/gameplay/gameState';

import { catalogBattle } from './catalogBattle';
import { ATLAS, payloads } from './catalogQuirks.test-helpers';

const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';

function hunt(abilities: readonly string[] = ['blood_stalker']) {
  const battle = catalogBattle(ATLAS, 3, LOCUST, [], {
    foe: 'battlemechs/2-star-league/standard/Atlas AS7-D',
    attackerPilot: { abilities },
  });
  const { session, attacker } = battle;
  const orders = () =>
    equipmentOrders(session.getSession(), attacker.id).filter(({ weaponId }) =>
      weaponId?.startsWith('stalk:'),
    );
  const laser = attacker.weapons.find(({ name }) => name === 'Medium Laser')!;
  const stalkerModifier = (targetId: string) => {
    session.applyAttack(attacker.id, targetId, [laser.id]);
    const { modifiers, weaponAttacks } = payloads<IAttackDeclaredPayload>(
      battle,
      GameEventType.AttackDeclared,
    ).at(-1)!;
    return (weaponAttacks?.[0]?.modifiers ?? modifiers).find(
      ({ name }) => name === 'Blood Stalker',
    )?.value;
  };
  const quarry = () =>
    session.getSession().currentState.units[attacker.id]!.designatedTargetId;
  return { ...battle, orders, stalkerModifier, quarry };
}

/** Pass until the attacker has its activation. */
function activate({ session, target }: ReturnType<typeof hunt>): void {
  for (const id of [target.id, 'foe']) session.passActivation(id);
}

it('offers every enemy, once in a battle', () => {
  const battle = hunt();
  activate(battle);
  expect(battle.orders().map(({ label }) => label)).toEqual([
    'Hunt target',
    'Hunt foe',
  ]);
  battle.session.switchEquipment(battle.attacker.id, true, 'stalk:target');
  expect(battle.quarry()).toBe('target');
  expect(battle.orders()).toEqual([]);
  const { id, events, currentState } = battle.session.getSession();
  expect(deriveState(id, events)).toEqual(currentState);
});

it.each([
  ['stalk:target', -1],
  ['stalk:foe', 2],
])('with the order %s a shot at the Locust takes %i', (order, value) => {
  const battle = hunt();
  activate(battle);
  battle.session.switchEquipment(battle.attacker.id, true, order);
  expect(battle.stalkerModifier('target')).toBe(value);
});

it('changes nothing until an enemy is named, or without the ability', () => {
  const unnamed = hunt();
  activate(unnamed);
  expect(unnamed.stalkerModifier('target')).toBeUndefined();
  expect(unnamed.orders()).toEqual([]);
  const other = hunt([]);
  activate(other);
  expect(other.orders()).toEqual([]);
});

it('ends when the named enemy leaves, and no other can be named', () => {
  const battle = hunt();
  activate(battle);
  battle.session.switchEquipment(battle.attacker.id, true, 'stalk:target');
  battle.session.ejectUnit('target');
  battle.nextWeaponPhase();
  expect(battle.quarry()).toBeUndefined();
  battle.session.passActivation('foe');
  expect(battle.orders()).toEqual([]);
  expect(battle.stalkerModifier('foe')).toBeUndefined();
});
