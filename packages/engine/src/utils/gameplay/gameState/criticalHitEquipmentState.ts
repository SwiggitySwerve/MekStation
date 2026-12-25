import type {
  ICriticalHitResolvedPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { applyDamagedPhysicalEquipmentCritical } from '@/utils/gameplay/physicalAttacks/equipmentLifecycle';

import { withCockpitSeatKilled } from '../crewSeats';
import {
  artemisFcsKindForComponent,
  isRiscLaserPulseModuleLinkedCritical,
} from './criticalHitPayloadPredicates';

export function applyCriticalHitEquipmentState(
  unit: IUnitGameState,
  payload: ICriticalHitResolvedPayload,
): IUnitGameState {
  return applyDestroyedArtemisFcsState(
    applyGenericEquipmentDestroyedState(
      applyDamagedPhysicalEquipmentCritical(
        withCockpitSeatKilled(
          withoutLostBin(applyJammedWeaponState(unit, payload), payload),
          payload,
        ),
        payload,
      ),
      payload,
    ),
    payload,
  );
}

/** The gun a vehicle's "weapon jammed" critical named cannot fire. */
function applyJammedWeaponState(
  unit: IUnitGameState,
  { effect, weaponId }: ICriticalHitResolvedPayload,
): IUnitGameState {
  return effect === 'weapon_jammed' && weaponId
    ? { ...unit, jammedWeapons: [...(unit.jammedWeapons ?? []), weaponId] }
    : unit;
}

/** A bin that went with a blown-off limb feeds no weapon and burns no more. */
export function withoutLostBin(
  unit: IUnitGameState,
  { ammoBinId, missing }: ICriticalHitResolvedPayload,
): IUnitGameState {
  const bin = missing && ammoBinId ? unit.ammoState?.[ammoBinId] : undefined;
  return bin
    ? {
        ...unit,
        ammoState: {
          ...unit.ammoState,
          [bin.binId]: { ...bin, remainingRounds: 0 },
        },
      }
    : unit;
}

function applyGenericEquipmentDestroyedState(
  unit: IUnitGameState,
  payload: ICriticalHitResolvedPayload,
): IUnitGameState {
  if (payload.componentType !== 'equipment' || payload.destroyed !== true) {
    return unit;
  }
  if (isRiscLaserPulseModuleLinkedCritical(payload)) {
    return unit;
  }

  if (unit.destroyedEquipment.includes(payload.componentName)) {
    return unit;
  }

  return {
    ...unit,
    destroyedEquipment: [...unit.destroyedEquipment, payload.componentName],
  };
}

function applyDestroyedArtemisFcsState(
  unit: IUnitGameState,
  payload: ICriticalHitResolvedPayload,
): IUnitGameState {
  if (payload.componentType !== 'equipment' || payload.destroyed !== true) {
    return unit;
  }

  const kind = artemisFcsKindForComponent(payload.componentName);
  if (kind === undefined) {
    return unit;
  }

  const previous = unit.destroyedArtemisFcs ?? [];
  const alreadyRecorded = previous.some(
    (entry) =>
      entry.kind === kind &&
      entry.location === payload.location &&
      entry.linkedWeaponId === payload.linkedCriticalWeaponId,
  );
  if (alreadyRecorded) {
    return unit;
  }

  return {
    ...unit,
    destroyedArtemisFcs: [
      ...previous,
      {
        kind,
        location: payload.location,
        ...(payload.linkedCriticalWeaponId !== undefined
          ? { linkedWeaponId: payload.linkedCriticalWeaponId }
          : {}),
        componentName: payload.componentName,
      },
    ],
  };
}
