/**
 * Pinned Battle Armor chassis, motive, and turret mass formulas.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `TestBattleArmor.java:72-90` (`BIPED_FREE_MP`, `QUAD_FREE_MP`, `CHASSIS_WEIGHT_*`, `ADDITIONAL_GROUND_MP_WEIGHT`)
 * - `TestBattleArmor.java:187-238` (`BAMotiveSystems`: Jump, VTOL, UMU kg per MP)
 * - `TestBattleArmor.java:435-501` (`getWeightTurret`, `getWeightMisc`, `getWeightChassis`, `getWeightGroundMP`, `getWeightSecondaryMotiveSystem`, `getWeightStructure`)
 */

import { itemAt } from '@/utils/indexed';

export type BattleArmorMotionMode =
  | 'INF_LEG'
  | 'INF_JUMP'
  | 'VTOL'
  | 'INF_UMU'
  | 'OTHER';

const BIPED_FREE_MP = 1;
const QUAD_FREE_MP = 2;
const CHASSIS_WEIGHT_IS = [0.08, 0.1, 0.175, 0.3, 0.55] as const;
const CHASSIS_WEIGHT_CLAN = [0.13, 0.15, 0.25, 0.4, 0.7] as const;
const ADDITIONAL_GROUND_MP_WEIGHT = [0.025, 0.03, 0.04, 0.08, 0.16] as const;

const BA_JUMP_KG_PER_MP = [25, 25, 50, 125, 250] as const;
const BA_VTOL_KG_PER_MP = [30, 40, 60] as const;
const BA_UMU_KG_PER_MP = [45, 45, 85, 160, 250] as const;

/** `TestBattleArmor.getWeightTurret` / `getWeightMisc` (`TestBattleArmor.java:435-453`). */
export function computeBattleArmorTurretWeightTons(
  turretSize: number,
  modular: boolean,
): number {
  if (turretSize <= 0) return 0;
  return turretSize * 0.01 + 0.03 + (modular ? 0.02 : 0);
}

/**
 * `TestBattleArmor.getWeightStructure` (`TestBattleArmor.java:465-501`).
 * Returns `undefined` for VTOL on weight classes above Medium (`> 2`).
 */
export function computeBattleArmorStructureWeightTons(input: {
  readonly isClanChassis: boolean;
  readonly clanExoWithoutHarJel: boolean;
  readonly weightClass: number;
  readonly isQuad: boolean;
  readonly cruiseMP: number;
  readonly jumpingMP: number;
  readonly motionMode: BattleArmorMotionMode;
}): number | undefined {
  if (input.weightClass < 0 || input.weightClass > 4) return undefined;
  const chassis =
    input.isClanChassis && !input.clanExoWithoutHarJel
      ? itemAt(CHASSIS_WEIGHT_CLAN, input.weightClass)
      : itemAt(CHASSIS_WEIGHT_IS, input.weightClass);

  const freeWalk = input.isQuad ? QUAD_FREE_MP : BIPED_FREE_MP;
  const extraWalk = input.cruiseMP - freeWalk;
  const ground =
    extraWalk > 0
      ? itemAt(ADDITIONAL_GROUND_MP_WEIGHT, input.weightClass) * extraWalk
      : 0;

  let secondaryKgPerMp: number;
  if (input.motionMode === 'VTOL') {
    if (input.weightClass >= BA_VTOL_KG_PER_MP.length) return undefined;
    secondaryKgPerMp = itemAt(BA_VTOL_KG_PER_MP, input.weightClass);
  } else if (input.motionMode === 'INF_UMU') {
    secondaryKgPerMp = itemAt(BA_UMU_KG_PER_MP, input.weightClass);
  } else {
    secondaryKgPerMp = itemAt(BA_JUMP_KG_PER_MP, input.weightClass);
  }
  return chassis + ground + input.jumpingMP * (secondaryKgPerMp / 1000);
}
