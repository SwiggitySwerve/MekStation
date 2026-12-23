import type {
  ICombatRangeHex,
  ICombatWeaponRangeOption,
} from '@/types/gameplay';
import type { ICombatProjectionInput } from '@/utils/gameplay/combatProjection.types';

import { electronicWarfareFromUnits } from '@/utils/gameplay/electronicWarfare';

import { ECM_NULLIFIED_TAG_INDIRECT_FIRE_BLOCKED_REASON } from '../../indirectFire';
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
 * Keep the pre-P5 implementation intact. Two fixture volleys have different
 * trajectory rules, the live ECM suite now explains its refusal, and
 * horizontal partial cover now exposes its provider hex. Derive their full
 * expected records from the frozen results before consulting either current
 * implementation. Every other hex is compared verbatim.
 *
 * The frozen implementation measures every arc from the hull, so a turned
 * turret is compared with the current uncached projection instead.
 */
export function referenceWithTrajectoryRules(
  input: ICombatProjectionInput,
): readonly ICombatRangeHex[] {
  const { attacker } = input;
  if (
    attacker &&
    'turretFacing' in attacker &&
    attacker.turretFacing !== undefined
  )
    return deriveCombatRangeHexes(input);
  return referenceDeriveCombatRangeHexes(input).map((frozen) => {
    const expected = withHorizontalCoverHex(
      trajectoryExpectation(input, frozen),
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
  // The frozen caller omits the attacker id when explaining the rejection.
  // The synthetic Guardian suite is on the tagged target. This supplies the
  // same detail as the original fixture's explicit ecmProtected marker.
  const suite = electronicWarfareFromUnits(input.combatState?.units ?? {})
    .ecmSuites[0];
  const suiteUnitId = suite?.entityId.split(':')[0] ?? '';
  if (
    input.weapons.length === 1 &&
    input.weapons[0].id === 'semi-guided-lrm-15' &&
    suiteUnitId === 'indirect-target' &&
    suite.type === 'guardian' &&
    suite.mode === 'ecm' &&
    suite.operational &&
    input.combatState?.units[suiteUnitId]?.tagDesignated &&
    frozen.visibleTargetUnitIds.includes(suiteUnitId) &&
    frozen.attackInvalidReason === 'NoLineOfSight' &&
    !frozen.indirectFireUnavailableReason
  ) {
    const reason = ECM_NULLIFIED_TAG_INDIRECT_FIRE_BLOCKED_REASON;
    const details = reason + '; ' + frozen.attackInvalidDetails;
    return {
      ...frozen,
      indirectFireUnavailableReason: reason,
      attackInvalidDetails: details,
      blockedReason: details,
    };
  }
  return frozen;
}
