import type {
  ICriticalHitResolvedPayload,
  IUnitGameState,
} from '@/types/gameplay';
import type {
  CriticalHitEvent,
  CriticalSlotManifest,
  ICriticalSlotEntry,
} from '@/utils/gameplay/criticalHitResolution/types';

import { withCockpitSeatKilled } from '../crewSeats';
import { markCriticalSlotManifestEntryDestroyed } from '../criticalHitResolution/manifest';
import { afterSwitchedGearCritical } from '../gameState/switchedEquipmentState';

function normalizeEquipmentName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** "Claws" is the name of the older catalog record in saved designs. */
export function isClawEquipment(name: string): boolean {
  const normalized = normalizeEquipmentName(name);
  return (
    normalized === 'claw' ||
    normalized === 'claws' ||
    normalized === 'isclaw' ||
    normalized === 'clclaw'
  );
}

function isTalonEquipment(name: string): boolean {
  return normalizeEquipmentName(name) === 'talons';
}

function isPartialWingEquipment(name: string): boolean {
  const normalized = normalizeEquipmentName(name);
  return (
    normalized === 'partialwing' ||
    normalized === 'ispartialwing' ||
    normalized === 'clpartialwing' ||
    normalized === 'clanpartialwing'
  );
}

/** "ISTargeting Computer", "CLTargeting Computer (OMNIPOD)" and the like. */
function isTargetingComputerEquipment(name: string): boolean {
  return normalizeEquipmentName(name).includes('targetingcomputer');
}

/**
 * A destroyed, missing or breached slot, or the loss of its location, stops the
 * targeting computer (MegaMek 48fcb2f64a1b Entity.java:7026-7034).
 */
function loseTargetingComputer(unit: IUnitGameState): IUnitGameState {
  return unit.targetingComputerEquipment === true
    ? { ...unit, targetingComputerEquipment: false }
    : unit;
}

function payloadRemovesMountedEquipment(
  payload: ICriticalHitResolvedPayload,
): boolean {
  return (
    payload.destroyed === true ||
    payload.missing === true ||
    payload.breached === true
  );
}

type PhysicalEquipmentFlag =
  | 'leftArmHasClaw'
  | 'rightArmHasClaw'
  | 'leftArmHasTalons'
  | 'rightArmHasTalons'
  | 'leftLegHasTalons'
  | 'rightLegHasTalons';

const CLAW_FLAG_BY_LOCATION: Readonly<Record<string, PhysicalEquipmentFlag>> = {
  left_arm: 'leftArmHasClaw',
  right_arm: 'rightArmHasClaw',
};

const TALON_FLAG_BY_LOCATION: Readonly<Record<string, PhysicalEquipmentFlag>> =
  {
    left_arm: 'leftArmHasTalons',
    right_arm: 'rightArmHasTalons',
    left_leg: 'leftLegHasTalons',
    right_leg: 'rightLegHasTalons',
  };

function physicalEquipmentFlag(
  componentName: string,
  location: string,
): PhysicalEquipmentFlag | undefined {
  if (isClawEquipment(componentName)) return CLAW_FLAG_BY_LOCATION[location];
  if (isTalonEquipment(componentName)) return TALON_FLAG_BY_LOCATION[location];
  return undefined;
}

function clearPhysicalEquipmentFlag(
  unit: IUnitGameState,
  flag: PhysicalEquipmentFlag,
): IUnitGameState {
  return unit[flag] === true ? { ...unit, [flag]: false } : unit;
}

function decrementPartialWingJumpBonus(unit: IUnitGameState): IUnitGameState {
  if (
    typeof unit.partialWingJumpBonus !== 'number' ||
    !Number.isFinite(unit.partialWingJumpBonus)
  ) {
    return unit;
  }

  const partialWingJumpBonus = Math.max(
    0,
    Math.floor(unit.partialWingJumpBonus) - 1,
  );
  return partialWingJumpBonus === unit.partialWingJumpBonus
    ? unit
    : { ...unit, partialWingJumpBonus };
}

function sourceMountRemovesMountedEquipment(slot: ICriticalSlotEntry): boolean {
  return slot.missing === true || slot.breached === true;
}

function unitHasRepresentedPhysicalEquipment(
  unit: IUnitGameState,
  location: string,
  componentName: string,
): boolean {
  const flag = physicalEquipmentFlag(componentName, location);
  return flag !== undefined && unit[flag] === true;
}

function lifecycleEffectForSourceMount(slot: ICriticalSlotEntry): string {
  const state = slot.missing === true ? 'missing' : 'breached';
  return `Equipment ${state}: ${slot.componentName}`;
}

export function physicalEquipmentLifecycleEventsFromManifest(options: {
  unit: IUnitGameState;
  manifest: CriticalSlotManifest | undefined;
}): readonly CriticalHitEvent[] {
  const { manifest, unit } = options;
  if (!manifest) return [];

  const events: CriticalHitEvent[] = [];
  for (const [location, slots] of Object.entries(manifest)) {
    for (const slot of slots) {
      if (
        slot.componentType !== 'equipment' ||
        !sourceMountRemovesMountedEquipment(slot) ||
        !unitHasRepresentedPhysicalEquipment(unit, location, slot.componentName)
      ) {
        continue;
      }

      events.push({
        type: 'critical_hit_resolved',
        payload: {
          unitId: unit.id,
          location,
          slotIndex: slot.slotIndex,
          componentType: slot.componentType,
          componentName: slot.componentName,
          ...(slot.ammoBinId !== undefined
            ? { ammoBinId: slot.ammoBinId }
            : {}),
          effect: lifecycleEffectForSourceMount(slot),
          destroyed: false,
          ...(slot.missing === true ? { missing: true } : {}),
          ...(slot.breached === true ? { breached: true } : {}),
        },
      });
    }
  }

  return events;
}

export function applyDamagedPhysicalEquipmentCritical(
  unit: IUnitGameState,
  payload: ICriticalHitResolvedPayload,
): IUnitGameState {
  if (
    payload.componentType !== 'equipment' ||
    !payloadRemovesMountedEquipment(payload)
  ) {
    return unit;
  }

  const flag = physicalEquipmentFlag(payload.componentName, payload.location);
  if (flag) {
    return clearPhysicalEquipmentFlag(unit, flag);
  }

  if (isTargetingComputerEquipment(payload.componentName)) {
    return loseTargetingComputer(unit);
  }

  if (isPartialWingEquipment(payload.componentName)) {
    return decrementPartialWingJumpBonus(unit);
  }

  return unit;
}

export function applyDestroyedLocationPhysicalEquipmentState(
  unit: IUnitGameState,
  destroyedLocations: readonly string[],
): IUnitGameState {
  let nextUnit = unit;

  for (const location of destroyedLocations) {
    const slots = unit.criticalSlotManifest?.[location] ?? [];
    if (
      slots.some((slot) => isTargetingComputerEquipment(slot.componentName))
    ) {
      nextUnit = loseTargetingComputer(nextUnit);
    }
    for (const flags of [CLAW_FLAG_BY_LOCATION, TALON_FLAG_BY_LOCATION]) {
      const flag = flags[location];
      if (flag) nextUnit = clearPhysicalEquipmentFlag(nextUnit, flag);
    }
  }

  return nextUnit;
}

export function applyPhysicalEquipmentCriticalEvents(
  unit: IUnitGameState,
  criticalEvents: readonly CriticalHitEvent[] | undefined,
): IUnitGameState {
  if (!criticalEvents || criticalEvents.length === 0) {
    return unit;
  }

  let nextUnit = unit;
  for (const event of criticalEvents) {
    if (event.type !== 'critical_hit_resolved') {
      continue;
    }
    const { payload } = event;
    const damaged = applyDamagedPhysicalEquipmentCritical(
      withCockpitSeatKilled(nextUnit, payload),
      payload,
    );
    // The slot is marked on the unit and a lost capacitor's charge ends, as the
    // battle's CriticalHitResolved fold does.
    const criticalSlotManifest = markCriticalSlotManifestEntryDestroyed(
      damaged.criticalSlotManifest,
      payload,
      payload.location,
    );
    nextUnit = afterSwitchedGearCritical(
      criticalSlotManifest === damaged.criticalSlotManifest
        ? damaged
        : { ...damaged, criticalSlotManifest },
      payload,
      payload.weaponId,
    );
  }

  return nextUnit;
}
