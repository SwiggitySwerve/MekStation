/**
 * Three field guns fire from their own bins. MegaMek feeds the Prototype Gauss
 * Rifle standard Gauss rounds (ISGaussRiflePrototype.java:75), and the
 * Primitive Long Tom and Prototype Arrow IV rounds of their own type
 * (ISLongTomPrimitive.java:67, PrototypeArrowIV.java:64, 48fcb2f64).
 */

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { parseCustomCombatDefinition } from '@/services/units/customCombatDefinition';
import { UnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import {
  buildFieldGun,
  findFieldGunById,
} from '@/utils/construction/infantry/fieldGuns';
import { ammoTypeAndRack } from '@/utils/construction/nativeAmmoGroup';
import { binsFor } from '@/utils/gameplay/ammoTracking/state';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { catalogBattle } from './catalogBattle';

beforeAll(async () => {
  await getEquipmentLookupService().initialize();
});

/** A platoon with these guns, saved and reopened as a battle unit. */
function battle(id: string, count: number, range: number) {
  const state = {
    ...createDefaultInfantryState(),
    fieldGuns: Array.from({ length: count }, () => ({
      ...buildFieldGun(findFieldGunById(id)!),
      sourceRow: null,
    })),
  };
  const saved = UnitContract.parse(
    JSON.parse(
      JSON.stringify(
        serializeCustomSmallUnitState(state, {
          id: `custom-${state.id}`,
          chassis: state.chassis,
          variant: 'Guns',
          era: Era.LATE_SUCCESSION_WARS,
        }),
      ),
    ),
  );
  const run = catalogBattle(
    parseCustomCombatDefinition(saved, saved.id as string) as never,
    range,
  );
  run.nextWeaponPhase();
  const guns = run.attacker.weapons
    .filter((weapon) => weapon.smallUnit?.carriedBy === 'fieldGun')
    .map((weapon) => weapon.id);
  return { ...run, guns };
}

const rounds = (run: ReturnType<typeof battle>): number =>
  Object.values(
    run.session.getSession().currentState.units.attacker!.ammoState ?? {},
  ).reduce((sum, bin) => sum + bin.remainingRounds, 0);

it('fires the Prototype Gauss Rifle', () => {
  const run = battle('gaussrifleprototype', 2, 3);
  const before = rounds(run);
  run.fire(run.guns, [6, 6]);

  expect(run.guns).toHaveLength(2);
  expect(rounds(run)).toBe(before - 2);
});

it.each(['isprimitivelongtom-registry', 'prototypearrowiv-registry'])(
  'can fire %s at a hex',
  (id) => {
    const run = battle(id, 1, 10);
    const preview = previewHexAttack({
      session: run.session.getSession(),
      grid: run.session.getGrid(),
      attackerId: 'attacker',
      hex: run.session.getSession().currentState.units.target!.position,
      targetKind: 'artillery',
      unitWeapons: run.attacker.weapons,
    });

    expect(run.guns).toHaveLength(1);
    expect(preview.weapons.filter((weapon) => weapon.shot)).toHaveLength(1);
  },
);

const bin = (weaponType: string) => ({
  a: {
    binId: 'a',
    weaponType,
    location: 'troopers',
    remainingRounds: 4,
    maxRounds: 4,
    isExplosive: true,
  },
});

// A mounted gun is asked for by its display name, on any kind of unit.
it.each([
  ['Prototype Gauss Rifle', 'gauss-rifle', 1],
  ['Primitive Prototype Long Tom Artillery', 'primitivelongtomammo', 1],
  ['Primitive Prototype Long Tom Artillery', 'islongtom-registry', 0],
  ['Prototype Arrow IV', 'prototypearrowivammo', 1],
  ['Prototype Arrow IV', 'arrow-iv', 0],
])('%s takes a %s bin: %i', (weapon, type, count) => {
  expect(binsFor(bin(type), weapon)).toHaveLength(count);
});

// The Battle Value pools hand a group back to the same reader.
it.each(['GAUSS:0', 'LONG_TOM_PRIM:25', 'ARROWIV_PROTO:20'])(
  'reads its own %s back as itself',
  (group) => {
    expect(ammoTypeAndRack(group)).toBe(group);
  },
);
