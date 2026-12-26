/** Build one shot's participants and terrain from the activation's public facts.
 * Family movement, weather, crew injuries and cover belong to the gameplay rules.
 */
import type {
  IAttackerState,
  IHexGrid,
  ITargetState,
  IToHitModifierDetail,
} from '@/types/gameplay';
import type { ILOSResult } from '@/utils/gameplay/lineOfSight';

import { firesArmorPiercing } from '@/utils/gameplay/armorPiercing';
import { deriveTargetIsAirborne } from '@/utils/gameplay/combatAirborne';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { firesPrecision } from '@/utils/gameplay/precisionRounds';
import { terrainFeaturesAt } from '@/utils/gameplay/sessionTerrain';
import {
  targetCoverOptionsForUnitState,
  type ITargetCoverOptions,
} from '@/utils/gameplay/terrainCover';
import {
  calculateEnhancedImagingTerrainModifier,
  calculateInterveningTerrainModifier,
  calculateTargetTerrainModifierFromHex,
  combineAttackModifiers,
} from '@/utils/gameplay/toHit';
import { deriveVehicleToHitContext } from '@/utils/gameplay/vehicleToHitContext';
import { inferWeaponCategory } from '@/utils/gameplay/weaponAttackBuilder';

import type { IAIEstimatedShotContext, IAIUnitState, IWeapon } from './types';

export function terrainUnit(
  unit: IAIUnitState,
): IAIEstimatedShotContext['terrainUnit'] &
  Pick<IAIUnitState, 'unitType' | 'isAirborne' | 'prone'> {
  const represented = unit.estimatedShotContext?.terrainUnit;
  return {
    ...represented,
    combatState: represented?.combatState,
    destroyed: represented?.destroyed ?? unit.destroyed,
    unitType: unit.unitType,
    isAirborne: unit.isAirborne,
    prone: unit.prone,
  };
}

export function resolveTargetCoverOptionsForAI(
  target: IAIUnitState,
): ITargetCoverOptions {
  // A legacy projection can identify a non-Mek family without its combat envelope.
  if (target.combatStateKind !== undefined && !target.estimatedShotContext) {
    return {
      horizontalCoverEligible: false,
      targetHexWaterCoverEligible: false,
    };
  }
  return targetCoverOptionsForUnitState(terrainUnit(target));
}

export function enhancedImagingFor(
  attacker: IAIUnitState,
  target: IAIUnitState,
  targetTerrain: ReturnType<typeof terrainFeaturesAt>,
  interveningEffects: ILOSResult['interveningTerrainEffects'],
): IToHitModifierDetail | null {
  const base = attacker.estimatedShotContext?.attackerState;
  return calculateEnhancedImagingTerrainModifier({
    abilities: attacker.abilities ?? base?.abilities ?? [],
    neuralInterfaceActive: base?.neuralInterfaceActive,
    targetTerrain,
    target: terrainUnit(target),
    interveningEffects,
  });
}

export function collectBoardTerrainModifiers(
  grid: IHexGrid | undefined,
  los: ILOSResult | undefined,
  target: IAIUnitState,
  usesIndirectFire: boolean,
  attacker: IAIUnitState,
): readonly IToHitModifierDetail[] {
  if (grid === undefined) return [];
  const modifiers: IToHitModifierDetail[] = [];

  if (!usesIndirectFire && los) {
    const intervening = calculateInterveningTerrainModifier(
      los.interveningTerrainEffects,
    );
    if (intervening) modifiers.push(intervening);
  }

  const targetTerrain = calculateTargetTerrainModifierFromHex(
    grid.hexes.get(coordToKey(target.position)),
    terrainUnit(target),
  );
  if (targetTerrain) modifiers.push(targetTerrain);
  const imaging = enhancedImagingFor(
    attacker,
    target,
    terrainFeaturesAt(grid, target.position),
    usesIndirectFire ? [] : (los?.interveningTerrainEffects ?? []),
  );
  if (imaging) modifiers.push(imaging);
  return modifiers;
}

export function buildAttackerToHitState(
  attacker: IAIUnitState,
  targetId: string,
  grid: IHexGrid | undefined,
  weapon: IWeapon | undefined,
  terrainModifiers: readonly IToHitModifierDetail[],
  usesIndirectFire: boolean,
): IAttackerState {
  const base = attacker.estimatedShotContext?.attackerState;
  const baseDamageModifiers = base?.damageModifiers ?? [];
  return {
    ...base,
    ...deriveVehicleToHitContext(
      terrainUnit(attacker),
      weapon ? [weapon] : [],
      attacker.firingFacts?.turretPivotedThisTurn,
    ),
    unitType: attacker.unitType ?? base?.unitType,
    gunnery: attacker.gunnery,
    movementType: attacker.movementType,
    isAirborne: attacker.estimatedShotContext?.terrainUnit.combatState
      ? deriveTargetIsAirborne(
          attacker.estimatedShotContext.terrainUnit,
          terrainFeaturesAt(grid, attacker.position),
        )
      : (attacker.isAirborne ?? base?.isAirborne),
    heat: attacker.heat,
    damageModifiers: combineAttackModifiers(
      baseDamageModifiers,
      terrainModifiers,
    ),
    prone: attacker.prone ?? false,
    abilities: attacker.abilities ?? base?.abilities,
    weaponType: weapon ? weapon.name || weapon.id : base?.weaponType,
    ...(weapon?.hasApollo && { apolloGuided: true }),
    ...(weapon &&
      firesArmorPiercing(attacker.ammoState, weapon) && {
        firesArmorPiercingRound: true,
      }),
    ...(weapon &&
      firesPrecision(attacker.ammoState, weapon) && {
        firesPrecisionRound: true,
      }),
    infantrySecondary:
      attacker.firingFacts?.infantrySecondary ?? base?.infantrySecondary,
    weaponCategory: weapon ? inferWeaponCategory(weapon) : base?.weaponCategory,
    targetId,
    indirectFire: usesIndirectFire
      ? { isIndirect: true, spotterWalked: false }
      : undefined,
  };
}

export function buildTargetToHitState(
  target: IAIUnitState,
  partialCover: boolean,
  grid: IHexGrid | undefined,
): ITargetState {
  const terrainFeatures = terrainFeaturesAt(grid, target.position);
  const base = target.estimatedShotContext?.targetState;
  return {
    ...base,
    unitType: target.unitType ?? base?.unitType,
    movementType: target.movementType,
    terrainFeatures,
    isAirborne: target.estimatedShotContext
      ? deriveTargetIsAirborne(
          target.estimatedShotContext.terrainUnit,
          terrainFeatures,
        )
      : target.isAirborne,
    hexesMoved: target.hexesMoved,
    prone: target.prone ?? false,
    immobile: base?.immobile ?? false,
    partialCover,
    hullDown: target.hullDown ?? false,
    abilities: target.abilities ?? base?.abilities,
    isEvading: target.isEvading ?? base?.isEvading,
  };
}
