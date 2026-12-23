/**
 * Each weapon's own to-hit modifier in a player's battle, in the preview before
 * it and in the computer player's estimate (ComputeToHit.java:1643-1661,
 * MegaMek 48fcb2f64a1b).
 */
import type { IWeapon } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IToHitModifierDetail,
} from '@/types/gameplay';

import { estimateAIAttackToHit } from '@/simulation/ai/AITargetToHitEstimate';
import { GameEventType, RangeBracket } from '@/types/gameplay';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
  calculateToHit,
} from '@/utils/gameplay/toHit';
import { calculateToHitWithC3Result } from '@/utils/gameplay/toHit/c3';
import {
  buildToHitForecast,
  weaponToForecastInput,
} from '@/utils/gameplay/toHit/forecast';
import { weaponToHitModifier } from '@/utils/gameplay/toHit/weaponAccuracy';

import { toAIUnitState } from '../GameEngine.helpers';
import {
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
} from './catalogBattle';

const files = catalogUnitFiles('battlemechs');

function unit(name: string) {
  const file = files.find((path) => path.endsWith(`/${name}`));
  if (!file) throw new Error(`No unit file ${name}`);
  return readCatalogUnit(file);
}

const accuracy = (
  modifiers: readonly Pick<IToHitModifierDetail, 'name' | 'value'>[] = [],
): number =>
  modifiers.find((modifier) => modifier.name === 'Weapon Accuracy')?.value ?? 0;

/** Both units stand still, so gunnery 4 and the range are all that is left. */
function shotAt(name: string, weaponName: string, distance: number) {
  const battle = catalogBattle(unit(name), distance);
  battle.nextWeaponPhase();
  const weapon = battle.attacker.weapons.find((w) => w.name === weaponName);
  if (!weapon) {
    throw new Error(battle.attacker.weapons.map((w) => w.name).join(', '));
  }
  const { units } = battle.session.getSession().currentState;
  const attacker = units[battle.attacker.id];
  const target = units[battle.target.id];
  const [preview] = buildToHitForecast(
    buildWeaponAttackAttackerToHitState(attacker, 4, weapon),
    buildWeaponAttackTargetToHitState(target, false),
    [weaponToForecastInput(weapon)],
    distance,
  );
  const computer = estimateAIAttackToHit(
    toAIUnitState(attacker, battle.attacker.weapons, 4),
    toAIUnitState(target, battle.target.weapons, 4),
    { weapon },
  );
  battle.session.applyAttack(battle.attacker.id, battle.target.id, [weapon.id]);
  const declared = battle.session
    .getSession()
    .events.filter((event) => event.type === GameEventType.AttackDeclared)
    .map((event) => event.payload as IAttackDeclaredPayload)
    .at(-1);
  if (!declared) throw new Error('No attack declared');
  return {
    accuracy: accuracy(declared.modifiers),
    declared: declared.toHitNumber,
    preview: preview.finalToHit,
    computer: computer.finalToHit,
  };
}

describe('a weapon aims as well as its type does', () => {
  it.each([
    // Gunnery 4 at short range, and the modifier.
    ['Agrotera AGT-1A', 'Medium Pulse Laser', 2, -2, 2],
    ['Ares ARS-V1A Hera', 'ER Medium Pulse Laser (Clan)', 3, -1, 3],
    ['Behemoth 2', 'Large Heavy Laser (Clan)', 3, 1, 5],
    ['Akuma AKU-1XJ', 'MRM 40', 3, 1, 5],
    ['Anubis ABS-3R', 'Rocket Launcher 10', 3, 1, 5],
    ['Berserker BRZ-D4', 'Bombast Laser', 3, 2, 6],
    ["Emperor EMP-6ME 'Mercury Elite'", 'Silver Bullet Gauss Rifle', 3, -1, 3],
    ['Atlas AS7-D', 'Medium Laser', 3, 0, 4],
    // Its accuracy falls with the range; this 'Mech has a targeting computer.
    ['Enforcer III ENF-6NAIS', 'Large Variable Speed Pulse Laser', 4, -3, 0],
    ['Enforcer III ENF-6NAIS', 'Large Variable Speed Pulse Laser', 7, -2, 3],
    ['Enforcer III ENF-6NAIS', 'Large Variable Speed Pulse Laser', 9, -1, 6],
  ])(
    '%s fires its %s at %i hexes with %i',
    (name, weaponName, distance, modifier, targetNumber) => {
      expect(shotAt(name, weaponName, distance)).toEqual({
        accuracy: modifier,
        declared: targetNumber,
        preview: targetNumber,
        computer: targetNumber,
      });
    },
  );

  it('keeps the real distance for a Variable Speed Pulse Laser on a C3 network', () => {
    const battle = catalogBattle(unit('Enforcer III ENF-6NAIS'), 7);
    const { units } = battle.session.getSession().currentState;
    const weapon = battle.attacker.weapons.find((w: IWeapon) =>
      w.name.includes('Variable Speed'),
    );
    const shot = {
      attacker: buildWeaponAttackAttackerToHitState(
        units[battle.attacker.id],
        4,
        weapon,
      ),
      target: buildWeaponAttackTargetToHitState(units[battle.target.id], false),
      rangeBracket: RangeBracket.Long,
      range: 7,
    };
    const network = calculateToHitWithC3Result(shot, {
      benefitApplied: true,
      bestBracket: RangeBracket.Short,
      spotterId: 'spotter',
      spotterRange: 1,
      denialReason: null,
    });

    expect(accuracy(calculateToHit(shot).modifiers)).toBe(-1);
    expect(accuracy(network.modifiers)).toBe(-1);
    expect(network.finalToHit).toBe(3);
  });

  // Fighters carry them as bombs: BombISRL10.java:85, BombISRLP10.java:85.
  it.each(['Rocket Launcher Pod', 'Rocket Launcher (Prototype) Pod'])(
    'aims a %s with +1',
    (name) => {
      expect(weaponToHitModifier(name, RangeBracket.Short)).toBe(1);
    },
  );
});
