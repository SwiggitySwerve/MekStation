import { UnitType } from '@/types/unit/BattleMechInterfaces';

/** Family-specific session seam: native aerospace resolvers in, replay events out.
 * No hit-location, damage, critical, control-roll or SI arithmetic lives here.
 */
import type { IGroundedDropshipHitResult } from './aerospace/groundedDropshipHit';
import type {
  INativeAttackHit,
  INativeHitEventWriter,
} from './nativeAttackHitEvents';

import {
  aerospaceResolveDamage,
  type IAerospaceResolveDamageParams,
} from './aerospace/damage';
import { dispatchHitLocation, targetIsSmallCraft } from './aerospace/dispatch';
import {
  AerospaceAttackDirection,
  arcArmorKey,
  getArcArmor,
  type IAerospaceCombatState,
} from './aerospace/state';
import { weaponHitKind } from './damage/specialArmor';
import { hitEffect, isInfernoShot } from './damage/targetHeat';
import {
  createAttackResolvedEvent,
  createDamageAppliedEvent,
} from './gameEvents';
import { isDropShipUnit } from './lineOfSight.terrain';

export function emitAerospaceAttackHit(
  input: INativeAttackHit,
  state: IAerospaceCombatState,
  output: INativeHitEventWriter,
  groundedHit?: IGroundedDropshipHitResult,
): 'damage' | undefined {
  const target = {
    unitType:
      targetIsSmallCraft(input.targetState) ||
      input.targetState.unitType === UnitType.DROPSHIP
        ? UnitType.SMALL_CRAFT
        : UnitType.AEROSPACE,
  };
  const diceRoller = input.d6Roller;
  const direction = {
    front: AerospaceAttackDirection.FRONT,
    rear: AerospaceAttackDirection.REAR,
    left: AerospaceAttackDirection.SIDE_LEFT,
    right: AerospaceAttackDirection.SIDE_RIGHT,
  }[input.attackDirection];
  const hit =
    groundedHit ??
    dispatchHitLocation({
      target,
      direction,
      options: { diceRoller },
    });
  if (!hit) throw new TypeError('Aerospace dispatch returned no hit location');
  // The unit keeps its armor and armor types by arc key, `leftWing`.
  const arcKey = arcArmorKey(hit.arc as Parameters<typeof arcArmorKey>[0]);
  // Large craft ignore infernos (TWGameManager.java:7690-7695).
  const ignored =
    isDropShipUnit(input.targetState) && isInfernoShot(input.weaponData);
  const { damage, targetHeat } = hitEffect(
    ignored ? { ...input.weaponData, damage: 0 } : input.weaponData,
    input.targetState,
    arcKey,
    diceRoller,
  );
  output.emit(
    createAttackResolvedEvent({
      gameId: output.gameId,
      sequence: output.nextSequence,
      turn: output.turn,
      attackerId: input.attackerId,
      targetId: input.targetId,
      weaponId: input.weaponId,
      roll: input.attackRollTotal,
      toHitNumber: input.toHitNumber,
      hit: true,
      location: hit.arc,
      damage,
      targetHeat,
      heat: input.weaponData.heat,
      attackerArc: input.attackDirection,
      ammoBinId: input.ammoBinId ?? null,
    }),
  );
  if (ignored) return undefined;
  return emitAerospaceDamage(
    {
      unitId: input.targetId,
      sourceUnitId: input.attackerId,
      state,
      arc: hit.arc,
      damage,
      armorType: input.targetState.armorTypeByLocation?.[arcKey],
      hitKind: input.areaEffect
        ? 'area-effect'
        : weaponHitKind(
            input.weaponId,
            input.weaponData.weaponName,
            input.attackerState?.ammoState?.[input.ammoBinId ?? ''],
          ),
      isTAC: hit.isTAC,
      diceRoller,
    },
    output,
  );
}

/** Damage alone can be applied without declaring a second attack. */
export function emitAerospaceDamage(
  params: IAerospaceResolveDamageParams & { readonly sourceUnitId: string },
  output: INativeHitEventWriter,
): 'damage' | undefined {
  const resolved = aerospaceResolveDamage(params);
  output.emit(
    createDamageAppliedEvent({
      gameId: output.gameId,
      sequence: output.nextSequence,
      turn: output.turn,
      unitId: params.unitId,
      sourceUnitId: params.sourceUnitId,
      location: params.arc,
      damage: params.damage,
      armorRemaining: getArcArmor(resolved.state, params.arc),
      structureRemaining: resolved.state.currentSI,
      locationDestroyed: resolved.destroyedThisHit,
      aerospaceState: resolved.state,
      aerospaceEvents: resolved.events,
    }),
  );
  return resolved.destroyedThisHit ? 'damage' : undefined;
}
