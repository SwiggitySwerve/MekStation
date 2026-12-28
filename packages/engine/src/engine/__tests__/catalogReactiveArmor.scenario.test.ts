/**
 * Reactive armor's critical slots: a critical hit finds them while the location
 * has armor, and on a 2 of 2d6 the armor explodes (MegaMek 48fcb2f64
 * TWGameManager.java:23436-23600, Entity.java:6250-6270).
 */
import type { CriticalHitEvent } from '@/utils/gameplay/criticalHitResolution/types';

import { applyCritAmmoExplosions } from '@/simulation/runner/phases/weaponAttackAmmoExplosions';
import { Facing, GameEventType, type IGameEvent } from '@/types/gameplay';

import {
  catalogBattle,
  changeUnit,
  readCatalogUnit,
  type CatalogUnitFile,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** 30 tons; 10 front and 4 rear armor and three Reactive slots in each side torso. */
const MANTIS = 'battlemechs/4-clan-invasion/standard/Mantis MTS-T3';

// The damage rules roll each die as a pair and keep the first.
const each = (...dice: number[]) => dice.flatMap((die) => [die, die]);
// A hit on the left torso from behind: five points against four of rear armor.
const REAR_LEFT_TORSO = [6, 6, 4, 4];
const ONE_CRITICAL = each(4, 4);
const TWO_CRITICALS = each(5, 5);
// Two dice name a slot of the twelve: the first engine slot and the first
// Reactive one.
const ENGINE_SLOT = each(1, 1);
const REACTIVE_SLOT = each(2, 4);
const EXPLODES = each(1, 1);
const HOLDS = each(3, 4);

/** An Atlas behind a Mantis fires one medium laser at its back. */
function shootBack(
  dice: readonly number[],
  target: string | CatalogUnitFile = MANTIS,
  /** What the left torso has left, where that is not all of it. */
  left: { readonly armor?: number; readonly structure?: number } = {},
) {
  const battle = catalogBattle(ATLAS, 3, target);
  const { session } = battle;
  changeUnit(session, 'target', (unit) => ({
    facing: Facing.North,
    armor: { ...unit.armor, left_torso: left.armor ?? unit.armor.left_torso },
    structure: {
      ...unit.structure,
      left_torso: left.structure ?? unit.structure.left_torso,
    },
  }));
  const at = () => session.getSession().currentState.units.target;
  const before = at();
  const laser = battle.attacker.weapons.find(({ name }) =>
    name.startsWith('Medium Laser'),
  )!;
  const { events, diceDrawn } = battle.fire(
    [laser.id],
    [...REAR_LEFT_TORSO, ...dice],
  );
  const criticals = events.flatMap((event) =>
    event.type === GameEventType.CriticalHitResolved
      ? [(event.payload as { componentName: string }).componentName]
      : [],
  );
  return {
    unit: at(),
    criticals,
    diceDrawn,
    lost: before.structure.left_torso - at().structure.left_torso,
  };
}

describe('Reactive armor criticals', () => {
  it('explodes on a 2: the location loses its armor and one more point', () => {
    const { unit, lost, criticals } = shootBack([
      ...ONE_CRITICAL,
      ...REACTIVE_SLOT,
      ...EXPLODES,
    ]);

    expect(criticals).toEqual(['IS Reactive']);
    expect(unit.armor.left_torso).toBe(0);
    expect(unit.armor.left_torso_rear).toBe(0);
    expect(lost).toBe(2);
  });

  it('takes a location on its last point, so no later critical lands', () => {
    const { unit, criticals, diceDrawn } = shootBack(
      [...TWO_CRITICALS, ...REACTIVE_SLOT, ...EXPLODES],
      MANTIS,
      { structure: 2 },
    );

    expect(unit.destroyedLocations).toContain('left_torso');
    expect(criticals[0]).toBe('IS Reactive');
    expect(diceDrawn).toBe(16);
  });

  // A composite structure loses 2 points for each point of damage.
  it('takes a composite location with two points left', () => {
    const { unit, criticals, diceDrawn } = shootBack(
      [...TWO_CRITICALS, ...REACTIVE_SLOT, ...EXPLODES],
      {
        ...readCatalogUnit(MANTIS),
        structure: { type: 'COMPOSITE' },
      } as unknown as CatalogUnitFile,
      { structure: 4 },
    );

    expect(unit.destroyedLocations).toContain('left_torso');
    // No die is drawn for the second critical; the engine slots listed after
    // are lost with the torso.
    expect(criticals[0]).toBe('IS Reactive');
    expect(diceDrawn).toBe(16);
  });

  it('holds otherwise and another slot is picked', () => {
    const { unit, lost, criticals } = shootBack([
      ...ONE_CRITICAL,
      ...REACTIVE_SLOT,
      ...HOLDS,
      ...ENGINE_SLOT,
    ]);

    expect(criticals).toEqual(['Fusion Engine']);
    expect(unit.armor.left_torso).toBe(10);
    expect(lost).toBe(1);
  });

  it('absorbs the hit when only its own slots are left', () => {
    const mantis = readCatalogUnit(MANTIS);
    const { criticals, unit, diceDrawn } = shootBack(
      [...ONE_CRITICAL, ...REACTIVE_SLOT, ...HOLDS],
      {
        ...mantis,
        criticalSlots: {
          ...mantis.criticalSlots,
          LEFT_TORSO: mantis.criticalSlots!.LEFT_TORSO.map((slot) =>
            slot === 'IS Reactive' ? slot : null,
          ),
        },
      },
    );

    expect(criticals).toEqual([]);
    expect(unit.armor.left_torso).toBe(10);
    // Attack, location, then the critical roll, the slot and the roll to explode.
    expect(diceDrawn).toBe(16);
  });

  it('is not found once the location has no front armor', () => {
    const { criticals, diceDrawn } = shootBack(
      [...ONE_CRITICAL, ...REACTIVE_SLOT, ...ENGINE_SLOT],
      MANTIS,
      { armor: 0 },
    );

    // The Reactive slot is picked again like any slot no hit can find.
    expect(criticals).toEqual(['Fusion Engine']);
    expect(diceDrawn).toBe(16);
  });
});

it('blows the front armor, the rear armor and one point in the simulator', () => {
  const state = catalogBattle(ATLAS, 3, MANTIS).session.getSession()
    .currentState;
  const events: IGameEvent[] = [];
  const before = state.units.target;
  const hit: CriticalHitEvent = {
    type: 'critical_hit_resolved',
    payload: {
      unitId: 'target',
      location: 'left_torso',
      slotIndex: 9,
      componentType: 'equipment',
      componentName: 'IS Reactive',
      effect: 'Reactive armor explodes',
      destroyed: true,
    },
  };

  const { currentState } = applyCritAmmoExplosions({
    currentState: state,
    events,
    gameId: 'reactive',
    targetId: 'target',
    unitId: 'attacker',
    damageResult: { criticalEvents: [hit] },
    d6Roller: () => 3,
    critUnitDestroyed: false,
    critDestructionCause: undefined,
  });

  const after = currentState.units.target;
  expect(after.armor.left_torso).toBe(0);
  expect(after.armor.left_torso_rear).toBe(0);
  expect(after.structure.left_torso).toBe(before.structure.left_torso - 1);
  expect(events.map(({ type, phase }) => [type, phase])).toEqual(
    Array(3).fill([GameEventType.DamageApplied, state.phase]),
  );
});
