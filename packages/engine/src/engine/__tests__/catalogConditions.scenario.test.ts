/**
 * Light, weather, wind and gravity in a player's battle between catalog units,
 * against MegaMek 48fcb2f64: ComputeEnvironmentalToHitMods.java:72-142,
 * PlanetaryConditions.java:297-353, MoveStep.java:3307-3371 and
 * Entity.java:11748-11757.
 */
import type {
  IAttackDeclaredPayload,
  IEnvironmentalConditions,
} from '@/types/gameplay';

import { GameEventType, MovementType } from '@/types/gameplay';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import {
  getHexMovementCost,
  getMaxMP,
  resolveRuntimeMovementCapability,
} from '@/utils/gameplay/movement';
import { getEnvironmentalMaxMP } from '@/utils/gameplay/movement/validation';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
// Fast enough to close the range on the darkest night.
const SHADOW_HAWK = 'battlemechs/1-age-of-war/standard/Shadow Hawk SHD-2H';

type Conditions = Partial<IEnvironmentalConditions>;

/** The declared numbers of a Shadow Hawk's laser, LRM 5 and AC/5. */
function shots(conditions: Conditions): readonly number[] {
  const { attacker, session, fire, nextWeaponPhase } = catalogBattle(
    SHADOW_HAWK,
    3,
    SHADOW_HAWK,
    [],
    { conditions: createEnvironmentalConditions(conditions) },
  );
  // Neither moves this turn, however long the approach took.
  nextWeaponPhase();
  const ids = [/^medium laser$/i, /lrm 5/i, /ac\/5/i].map((name) => {
    const mount = attacker.weapons.find((weapon) => name.test(weapon.name));
    if (!mount) throw new Error(`No ${String(name)}`);
    return mount.id;
  });
  fire(ids, []);
  const declared = session
    .getSession()
    .events.find(({ type }) => type === GameEventType.AttackDeclared)
    ?.payload as IAttackDeclaredPayload | undefined;
  const attacks = declared?.weaponAttacks ?? [];
  return ids.map((id) => {
    const number = attacks.find(({ weaponId }) => weaponId === id)?.toHitNumber;
    if (number === undefined) throw new Error(`No number for ${id}`);
    return number;
  });
}

describe('conditions on a shot', () => {
  let clear: readonly number[];
  beforeAll(() => {
    clear = shots({});
  });

  it.each<[string, Conditions, number, number, number]>([
    // name, conditions, laser, missiles, cannon. The target's searchlight is
    // on, which takes up to 3 off every darkness but dusk.
    ['dusk', { light: 'dusk' }, 1, 1, 1],
    ['a full moon', { light: 'full_moon' }, 0, 0, 0],
    ['a moonless night', { light: 'moonless' }, 0, 0, 0],
    ['pitch black', { light: 'pitch_black' }, 1, 1, 1],
    [
      'light rain, which troubles only infantry',
      { precipitation: 'light_rain' },
      0,
      0,
      0,
    ],
    ['heavy rain', { precipitation: 'heavy_rain' }, 1, 1, 1],
    ['snow', { precipitation: 'snow' }, 1, 1, 1],
    ['light fog', { fog: 'light_fog' }, 0, 0, 0],
    ['heavy fog, for energy weapons', { fog: 'heavy_fog' }, 1, 0, 0],
    ['a moderate gale', { wind: 'moderate' }, 0, 1, 0],
    ['a strong gale', { wind: 'strong' }, 0, 2, 1],
    ['0.8 G', { gravity: 0.8 }, 0, 1, 1],
    ['1.1 G', { gravity: 1.1 }, 0, 0, 0],
    ['1.4 G', { gravity: 1.4 }, 0, 2, 2],
  ])('%s', (_name, conditions, laser, missiles, cannon) => {
    expect(shots(conditions)).toEqual([
      clear[0] + laser,
      clear[1] + missiles,
      clear[2] + cannon,
    ]);
  });
});

describe('conditions on movement', () => {
  const mps = (conditions: Conditions) => {
    const battle = catalogBattle(ATLAS, 3, undefined, [], {
      conditions: createEnvironmentalConditions(conditions),
    });
    const capability = {
      walkMP: battle.attacker.walkMP,
      runMP: battle.attacker.runMP,
      jumpMP: 4,
    };
    const unit = battle.session.getSession().currentState.units.attacker;
    // What the action dock and the legend show, then what a move is held to.
    const shown = resolveRuntimeMovementCapability(unit, capability);
    if (!shown) throw new Error('No capability');
    return [MovementType.Walk, MovementType.Run, MovementType.Jump].map(
      (type) => {
        const limit = getEnvironmentalMaxMP(
          capability,
          type,
          0,
          createEnvironmentalConditions(conditions),
        );
        expect(getMaxMP(shown, type)).toBe(limit);
        return limit;
      },
    );
  };

  it('divides walking and jumping by gravity, a half rounding down', () => {
    expect(mps({})).toEqual([3, 5, 4]);
    expect(mps({ gravity: 2 })).toEqual([1, 2, 2]);
    expect(mps({ gravity: 0.5 })).toEqual([6, 9, 8]);
  });

  it('takes no jump MP for wind', () => {
    expect(mps({ wind: 'strong' })).toEqual([3, 5, 4]);
  });

  it.each<[string, Conditions, number]>([
    ['dusk', { light: 'dusk' }, 0],
    ['a full moon', { light: 'full_moon' }, 1],
    ['a moonless night', { light: 'moonless' }, 2],
    ['pitch black', { light: 'pitch_black' }, 3],
    ['light fog', { fog: 'light_fog' }, 1],
    ['heavy fog', { fog: 'heavy_fog' }, 2],
    ['fog at night', { fog: 'light_fog', light: 'moonless' }, 3],
  ])('%s costs more for each hex', (_name, conditions, extra) => {
    const { session } = catalogBattle(ATLAS, 3);
    const cost = (given: Conditions) =>
      getHexMovementCost(
        session.getGrid(),
        { q: 0, r: -1 },
        'walk',
        { q: 0, r: 0 },
        {
          environmentalConditions: createEnvironmentalConditions(given),
        },
      );
    expect(cost(conditions)).toBe(cost({}) + extra);
  });
});
