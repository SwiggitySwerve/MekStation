import type {
  ICombatRangeHex,
  ICombatWeaponImpact,
  ICombatWeaponRangeOption,
} from '@/types/gameplay';
import type { ICombatProjectionInput } from '@/utils/gameplay/combatProjection.types';

import { TerrainType } from '@/types/gameplay';
import { expectedDamageForProjection } from '@/utils/gameplay/combatProjection.expectedDamage';
import { hexLine } from '@/utils/gameplay/hexMath';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';

import { isRepresentedAerospaceAirborne } from '../../combatAirborne';
import { coordToKey } from './fixtures';
import { referenceDeriveCombatRangeHexes } from './rangeHex.reference';

const { deriveCombatRangeHexes } = jest.requireActual<
  typeof import('../../combatProjection.rangeHex')
>('../../combatProjection.rangeHex');

function refusedOption(
  option: ICombatWeaponRangeOption,
  blockedReason: string,
) {
  const {
    toHitNumber: _number,
    toHitModifiers: _modifiers,
    toHitReason: _reason,
    expectedDamage: _damage,
    ...base
  } = option;
  return { ...base, available: false, blockedReason };
}

const HORIZONTAL_COVER_HEX_PATTERN =
  /^Target behind .+ partial cover at \((-?\d+), (-?\d+)\)(?: \(\+1\))?$/;

function withHorizontalCoverHex(expected: ICombatRangeHex): ICombatRangeHex {
  if (!expected.targetPartialCover || !expected.targetCoverReason) {
    return expected;
  }
  const match = HORIZONTAL_COVER_HEX_PATTERN.exec(expected.targetCoverReason);
  if (!match) return expected;
  return {
    ...expected,
    targetCoverHex: { q: Number(match[1]), r: Number(match[2]) },
  };
}

/**
 * What a building of construction factor 40, the only one in the fixture, lets
 * through of each mount's hit: 4 less per blow (WeaponHandler.java:1812-1827),
 * and the launcher's ten missiles are two blows of five.
 */
const SHELTERED_DAMAGE: Readonly<Record<string, number>> = {
  'medium-laser': 1,
  'lrm-10': 2,
  ppc: 6,
  'ac-20': 16,
  'rear-small-laser': 0,
};

/** Whether the target stands wholly inside a building the shot comes into. */
function isSheltered(
  { attacker, combatState, grid }: ICombatProjectionInput,
  { hex, validTargetUnitIds, targetUnitIds }: ICombatRangeHex,
  targetUnitId: string | null | undefined,
): boolean {
  const id =
    targetUnitId && targetUnitIds.includes(targetUnitId)
      ? targetUnitId
      : (validTargetUnitIds[0] ?? targetUnitIds[0]);
  const target = id === undefined ? undefined : combatState?.units[id];
  if (!target || !attacker) return false;
  const floors = (at: typeof hex) =>
    terrainFeaturesFromString(
      grid.hexes.get(coordToKey(at))?.terrain ?? '',
    ).find(({ type }) => type === TerrainType.Building)?.level ?? 0;
  const top = target.prone ? 0 : (target.unitHeight ?? 1);
  if (floors(hex) <= top) return false;
  const shooter = combatState?.units[attacker.unitId];
  const shooterTop = shooter?.prone ? 0 : (shooter?.unitHeight ?? 1);
  return !(
    floors(attacker.position) > shooterTop &&
    hexLine(attacker.position, hex).every((at) => floors(at) > 0)
  );
}

function withShelter(
  input: ICombatProjectionInput,
  expected: ICombatRangeHex,
): ICombatRangeHex {
  if (!isSheltered(input, expected, input.targetUnitId)) return expected;
  const sheltered = <T extends ICombatWeaponImpact>(shot: T): T => ({
    ...shot,
    damage: SHELTERED_DAMAGE[shot.weaponId] ?? shot.damage,
  });
  const availableWeaponImpacts = expected.availableWeaponImpacts.map(sheltered);
  const weaponRangeOptions = expected.weaponRangeOptions.map((option) => {
    const { damage } = sheltered(option);
    return {
      ...option,
      damage,
      ...(option.expectedDamage !== undefined &&
        option.toHitNumber !== undefined && {
          expectedDamage:
            Math.round(damage * getTwoD6HitProbability(option.toHitNumber)) /
            100,
        }),
    };
  });
  return {
    ...expected,
    availableWeaponImpacts,
    availableWeaponDamage: availableWeaponImpacts.reduce(
      (sum, { damage }) => sum + damage,
      0,
    ),
    weaponRangeOptions,
    expectedDamage:
      expected.expectedDamage === undefined
        ? undefined
        : expectedDamageForProjection(
            availableWeaponImpacts,
            weaponRangeOptions,
            expected.toHitNumber,
          ),
  };
}

/**
 * Keep the pre-P5 implementation intact. Two fixture volleys have different
 * trajectory rules, the live ECM suite now explains its refusal, and
 * horizontal partial cover now exposes its provider hex, and a building takes
 * part of each hit on a unit inside it. Derive their full
 * expected records from the frozen results before consulting either current
 * implementation. Every other hex is compared verbatim.
 *
 * The frozen implementation measures every arc from the hull and knows no
 * flight, so a turned turret and an aircraft in the air are compared with the
 * current uncached projection instead.
 */
export function referenceWithTrajectoryRules(
  input: ICombatProjectionInput,
): readonly ICombatRangeHex[] {
  const { attacker } = input;
  const turned =
    attacker &&
    'turretFacing' in attacker &&
    attacker.turretFacing !== undefined;
  const flying = Object.values(input.combatState?.units ?? {}).some((unit) =>
    isRepresentedAerospaceAirborne(unit),
  );
  if (turned || flying) return deriveCombatRangeHexes(input);
  return referenceDeriveCombatRangeHexes(input).map((frozen) => {
    const expected = withShelter(
      input,
      withHorizontalCoverHex(trajectoryExpectation(input, frozen)),
    );
    if (expected !== frozen) {
      // Check the uncached result independently of the cache hit/miss loops.
      expect(
        deriveCombatRangeHexes({ ...input, hexes: [frozen.hex] }),
      ).toStrictEqual([expected]);
    }
    return expected;
  });
}

function trajectoryExpectation(
  input: ICombatProjectionInput,
  frozen: ICombatRangeHex,
): ICombatRangeHex {
  // MegaMek 48fcb2f64, ComputeToHit.java:405-447. Of the four mounts
  // in the seeded fixture only the LRM can use the spotter's line.
  const ids = frozen.weaponIdsAvailable;
  if (
    frozen.attackable &&
    frozen.losState === 'blocked' &&
    frozen.indirectFireAvailable &&
    ids.length > 1 &&
    ids.includes('lrm-10') &&
    ids.every((id) => ['lrm-10', 'medium-laser', 'ppc', 'ac-20'].includes(id))
  ) {
    const [launcher] = referenceDeriveCombatRangeHexes({
      ...input,
      hexes: [frozen.hex],
      weapons: input.weapons.filter((weapon) => weapon.id === 'lrm-10'),
    });
    expect(launcher.attackable).toBe(true);
    expect(frozen.lineOfSightBlockerReason).toBeDefined();
    return {
      ...frozen,
      weaponIdsAvailable: launcher.weaponIdsAvailable,
      availableWeaponImpacts: launcher.availableWeaponImpacts,
      availableWeaponHeat: launcher.availableWeaponHeat,
      availableWeaponDamage: launcher.availableWeaponDamage,
      expectedDamage: launcher.expectedDamage,
      weaponRangeOptions: frozen.weaponRangeOptions.map((option) =>
        option.available && option.weaponId !== 'lrm-10'
          ? refusedOption(option, frozen.lineOfSightBlockerReason!)
          : option,
      ),
    };
  }

  // Compute.java:1562-1568,7863-7878. The water-cover fixture has an
  // explicitly indirect launcher with a direct line through light woods.
  if (
    input.weapons.length === 1 &&
    input.weapons[0].id === 'minimum-lrm' &&
    input.weapons[0].mode === 'Indirect' &&
    frozen.losState !== 'blocked' &&
    frozen.visibleTargetUnitIds.includes('water-cover-target') &&
    ids.includes('minimum-lrm')
  ) {
    const reason = 'Indirect fire impossible with direct LOS.';
    return {
      ...frozen,
      attackable: false,
      validTargetUnitIds: [],
      weaponIdsAvailable: [],
      availableWeaponImpacts: [],
      availableWeaponHeat: 0,
      availableWeaponDamage: 0,
      weaponRangeOptions: frozen.weaponRangeOptions.map((option) =>
        refusedOption(option, reason),
      ),
      toHitNumber: undefined,
      toHitModifiers: undefined,
      toHitReason: undefined,
      expectedDamage: undefined,
      attackInvalidReason: 'InvalidTarget',
      attackInvalidDetails: reason,
      blockedReason: reason,
    };
  }
  return frozen;
}
