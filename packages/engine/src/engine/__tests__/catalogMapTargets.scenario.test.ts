/** What the map marks and promises in a battle between catalog units. */
import type { IUnitGameState, IWeaponStatus } from '@/types/gameplay';

import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import { GameSide } from '@/types/gameplay';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';
import { weaponRangeProfile } from '@/utils/gameplay/range';
import { SENSORS_DESTROYED } from '@/utils/gameplay/sensorDamage';

import { createMinimalGrid } from '../GameEngine.helpers';
import { catalogBattle, catalogUnitFiles } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

function find(family: string, name: string): string {
  const file = catalogUnitFiles(family).find((path) =>
    path.endsWith(`/${name}`),
  );
  if (!file) throw new Error(`No unit file ${name}`);
  return file;
}

/** The target's hex on the map of a player whose unit carries `weaponName`. */
function targetHex(
  attackerFile: string,
  weaponName: string,
  targetFile: string,
  setting: {
    readonly attacker?: Partial<IUnitGameState>;
    readonly mode?: IWeaponStatus['mode'];
  } = {},
) {
  const battle = catalogBattle(attackerFile, 3, targetFile);
  const state = battle.session.getSession().currentState;
  const units = {
    ...state.units,
    [battle.attacker.id]: {
      ...state.units[battle.attacker.id],
      ...setting.attacker,
    },
  };
  const token = (id: string, side: GameSide) =>
    unitStateToToken(id, units[id], {
      name: id,
      side,
      unitType: units[id].unitType,
    });
  const attacker = token(battle.attacker.id, GameSide.Player);
  const weapon = battle.attacker.weapons.find((w) => w.name === weaponName);
  if (!weapon) throw new Error(`No ${weaponName} on ${attackerFile}`);
  const [hex] = deriveCombatRangeHexes({
    attacker,
    targetUnitId: battle.target.id,
    hexes: [units[battle.target.id].position],
    grid: createMinimalGrid(20),
    tokens: [attacker, token(battle.target.id, GameSide.Opponent)],
    weapons: [
      {
        id: weapon.id,
        name: weapon.name,
        location: weapon.location ?? '',
        destroyed: false,
        firedThisTurn: false,
        heat: weapon.heat,
        damage: weapon.damage,
        ranges: weaponRangeProfile(weapon),
        mode: setting.mode,
      },
    ],
    combatState: { ...state, units },
  });
  return hex;
}

describe('the map in battle', () => {
  it('marks no target for a unit whose sensors are destroyed', () => {
    const damaged = (sensorHits: number) => ({
      attacker: {
        componentDamage: { sensorHits },
      } as unknown as Partial<IUnitGameState>,
    });
    const one = targetHex(ATLAS, 'AC/20', ATLAS, damaged(1));
    const two = targetHex(ATLAS, 'AC/20', ATLAS, damaged(2));

    expect(one).toMatchObject({
      attackable: true,
      validTargetUnitIds: ['target'],
    });
    expect(two).toMatchObject({
      attackable: false,
      validTargetUnitIds: [],
      attackInvalidReason: 'InvalidTarget',
      blockedReason: SENSORS_DESTROYED,
    });
  });

  // PlasmaCannonHandler.java:256-309 and PlasmaRifleHandler.java:147-206: 3D6
  // and 10 + 2D6 against a target without a heat scale, 0 and 10 against one
  // with it. The map counts the average roll.
  it.each([
    ['Arctic Wolf J', /plasma cannon/i, 'vehicles', 10.5],
    ['Arctic Wolf J', /plasma cannon/i, 'battlemechs', 0],
  ])(
    'promises the damage %s does with its %s to a unit of %s',
    (attacker, name, family, damage) => {
      const file = find('battlemechs', attacker);
      const weapon = catalogBattle(file, 3).attacker.weapons.find((w) =>
        name.test(w.name),
      );
      const hex = targetHex(
        file,
        weapon!.name,
        family === 'vehicles'
          ? find('vehicles', 'Demolisher II Heavy Tank')
          : ATLAS,
      );

      expect(hex.availableWeaponDamage).toBe(damage);
      expect(hex.weaponRangeOptions?.[0]?.damage).toBe(damage);
    },
  );
});
