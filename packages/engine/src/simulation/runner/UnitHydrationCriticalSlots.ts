import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type {
  CriticalSlotManifest,
  ICriticalSlotEntry,
} from '@/utils/gameplay/criticalHitResolution';

import {
  mapEngineType,
  mapGyroType,
  resolveMechEngineTechBase,
} from '@/services/units/unitLoaderService/componentMappers';
import { resolveXXLEngineSide } from '@/types/construction/EngineType';
import { parseTechBase } from '@/types/enums/TechBase';
import { buildCriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import { buildStructuralCriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/manifest';

import type { IWeapon } from '../ai/types';
import type { AmmoLookup, IUnitEquipmentEntry } from './UnitHydrationTypes';

import {
  bindCriticalSlotWeaponsForLocation,
  type ICriticalSlotWeaponBinding,
} from './criticalSlotWeaponIdentity';
import {
  ammoBinsForCriticalSlot,
  defaultCatalogAmmoLookup,
} from './UnitHydrationAmmo';
import { artemisLinksInSlots } from './UnitHydrationArtemis';
import {
  classifyCriticalSlotComponent,
  isNonWeaponCriticalSlot,
} from './UnitHydrationCriticalSlotClassification';
import {
  criticalSlotsFromFullUnit,
  equipmentEntriesFromFullUnit,
} from './UnitHydrationEquipment';
import { runnerCriticalLocationFromCatalogLocation } from './UnitHydrationLocations';
import { riscPulseLinksInSlots } from './UnitHydrationRiscPulse';
import { stripCriticalSlotRearMarker } from './UnitHydrationText';

const CRITICAL_SLOT_LOCATION_COUNTS: Readonly<Record<string, number>> = {
  head: 6,
  center_torso: 12,
  left_torso: 12,
  right_torso: 12,
  left_arm: 12,
  right_arm: 12,
  left_leg: 6,
  right_leg: 6,
  center_leg: 6,
};

function criticalSlotEntryFromText(
  slotText: string,
  slotIndex: number,
  sourceLocation: string,
  aiWeapons: readonly IWeapon[],
  ammoLookup: AmmoLookup,
  equipmentEntries: readonly IUnitEquipmentEntry[] = [],
  weaponBinding?: ICriticalSlotWeaponBinding | null,
  guidedWeapon?: IWeapon,
): ICriticalSlotEntry {
  const classification = classifyCriticalSlotComponent(
    slotText,
    sourceLocation,
    aiWeapons,
    equipmentEntries,
    weaponBinding !== undefined ? { weaponBinding } : undefined,
  );
  const [bin, pairedBin] =
    classification.componentType === 'ammo'
      ? ammoBinsForCriticalSlot(slotText, sourceLocation, slotIndex, ammoLookup)
      : [];

  return {
    slotIndex,
    componentType: classification.componentType,
    componentName: stripCriticalSlotRearMarker(slotText),
    destroyed: false,
    ...(classification.actuatorType !== undefined
      ? { actuatorType: classification.actuatorType }
      : {}),
    ...(classification.weaponId !== undefined
      ? { weaponId: classification.weaponId }
      : {}),
    ...(guidedWeapon && {
      linkedCriticalWeaponId: guidedWeapon.id,
      linkedCriticalWeaponName: guidedWeapon.name,
    }),
    ...(classification.hotLoaded !== undefined
      ? { hotLoaded: classification.hotLoaded }
      : {}),
    ...(bin ? { ammoBinId: bin.binId } : {}),
    ...(pairedBin ? { pairedAmmoBinId: pairedBin.binId } : {}),
    ...(classification.explosionDamage !== undefined
      ? { explosionDamage: classification.explosionDamage }
      : {}),
    ...(classification.explosionRequiresSecondaryEffects !== undefined
      ? {
          explosionRequiresSecondaryEffects:
            classification.explosionRequiresSecondaryEffects,
        }
      : {}),
  };
}

function mergeCriticalSlotEntries(
  baseEntries: readonly ICriticalSlotEntry[],
  sourceEntries: readonly ICriticalSlotEntry[],
): readonly ICriticalSlotEntry[] {
  const bySlotIndex = new Map<number, ICriticalSlotEntry>();
  for (const entry of baseEntries) {
    bySlotIndex.set(entry.slotIndex, entry);
  }
  for (const entry of sourceEntries) {
    bySlotIndex.set(entry.slotIndex, entry);
  }
  return Array.from(bySlotIndex.values()).sort(
    (a, b) => a.slotIndex - b.slotIndex,
  );
}

/** Engine-aware base for a BattleMech with a known engine (else legacy). */
function structuralBaseFromFullUnit(
  fullUnit: IFullUnit,
  isSuperheavy: boolean | undefined,
): CriticalSlotManifest | undefined {
  const raw = fullUnit as {
    engine?: { type?: unknown; rating?: unknown };
    gyro?: { type?: unknown };
    techBase?: unknown;
    componentTechBases?: Readonly<Record<string, unknown>>;
    unitType?: unknown;
  };
  const unitType = typeof raw.unitType === 'string' ? raw.unitType : '';
  const engine = raw.engine?.type;
  if (/proto/i.test(unitType) || (unitType && !/mech/i.test(unitType))) {
    return undefined;
  }
  if (typeof engine !== 'string' || !engine) return undefined;
  const techBase = parseTechBase(
    typeof raw.techBase === 'string' ? raw.techBase : '',
  );
  const engineTechBase = resolveMechEngineTechBase(raw) ?? techBase;
  const gyro = raw.gyro?.type;
  return buildStructuralCriticalSlotManifest({
    engineType: resolveXXLEngineSide(
      mapEngineType(engine, techBase),
      engineTechBase,
    ),
    // A sheet without a rating gets the slots of an engine up to 400.
    engineRating:
      typeof raw.engine?.rating === 'number' ? raw.engine.rating : 0,
    isSuperheavy,
    ...(typeof gyro === 'string' ? { gyroType: mapGyroType(gyro) } : {}),
  });
}

/**
 * Pinned MegaMek (`Mek.java:7167-7169`, `Mek.java:3490-3492`): BattleMechs over
 * 100 tons are SuperHeavy and halve weapon critical slots rounding up.
 */
function isSuperHeavyMechFullUnit(fullUnit: IFullUnit): boolean | undefined {
  const raw = fullUnit as { tonnage?: unknown; unitType?: unknown };
  const unitType = typeof raw.unitType === 'string' ? raw.unitType : '';
  if (/proto/i.test(unitType) || (unitType && !/mech/i.test(unitType))) {
    return false;
  }
  if (typeof raw.tonnage !== 'number' || !Number.isFinite(raw.tonnage)) {
    return undefined;
  }
  return raw.tonnage > 100;
}

/**
 * Canonical layouts list every fixed slot and stay authoritative. Saved custom
 * units persist only player-placed equipment, so a layout naming no engine
 * slot is laid over the engine-aware base, not the XL-shaped legacy default
 * (L0-06: Standard Fusion custom mechs took side-torso engine crits).
 */
export function hydrateCriticalSlotManifestFromFullUnit(
  fullUnit: IFullUnit,
  aiWeapons: readonly IWeapon[] = [],
  ammoLookup: AmmoLookup = defaultCatalogAmmoLookup(),
): CriticalSlotManifest | undefined {
  const criticalSlots = criticalSlotsFromFullUnit(fullUnit);
  const equipmentEntries = equipmentEntriesFromFullUnit(fullUnit);
  const isSuperHeavy = isSuperHeavyMechFullUnit(fullUnit);
  const structuralBase = structuralBaseFromFullUnit(fullUnit, isSuperHeavy);
  const baseManifest = structuralBase ?? buildCriticalSlotManifest();
  const customSlots: Record<string, readonly ICriticalSlotEntry[]> = {};
  const sourceEntriesByLocation: Record<string, readonly ICriticalSlotEntry[]> =
    {};

  for (const [sourceLocation, sourceSlots] of Object.entries(criticalSlots)) {
    const runnerLocation =
      runnerCriticalLocationFromCatalogLocation(sourceLocation);
    if (runnerLocation === undefined) continue;

    const weaponBindings = bindCriticalSlotWeaponsForLocation(
      sourceSlots,
      sourceLocation,
      aiWeapons,
      {
        ...(isSuperHeavy !== undefined ? { isSuperHeavy } : {}),
        isExcludedSlot: isNonWeaponCriticalSlot,
      },
    );

    // Slots that serve one weapon: fire control systems and pulse modules.
    const guidedWeapons = new Map([
      ...artemisLinksInSlots(sourceSlots, sourceLocation, aiWeapons).flatMap(
        ({ slotIndexes, weapon }) =>
          slotIndexes.map((slotIndex) => [slotIndex, weapon] as const),
      ),
      ...riscPulseLinksInSlots(sourceSlots, sourceLocation, aiWeapons),
    ]);
    const sourceEntries = sourceSlots
      .map((slotText, slotIndex) =>
        typeof slotText === 'string'
          ? criticalSlotEntryFromText(
              slotText,
              slotIndex,
              sourceLocation,
              aiWeapons,
              ammoLookup,
              equipmentEntries,
              weaponBindings.get(slotIndex) ?? null,
              guidedWeapons.get(slotIndex),
            )
          : null,
      )
      .filter((entry): entry is ICriticalSlotEntry => entry !== null);
    if (sourceEntries.length === 0) continue;
    sourceEntriesByLocation[runnerLocation] = sourceEntries;

    const sourceLooksComplete =
      sourceSlots.length >=
      (CRITICAL_SLOT_LOCATION_COUNTS[runnerLocation] ?? 0);
    customSlots[runnerLocation] = sourceLooksComplete
      ? sourceEntries
      : mergeCriticalSlotEntries(
          baseManifest[runnerLocation] ?? [],
          sourceEntries,
        );
  }

  const layoutOmitsFixedSystems =
    structuralBase !== undefined &&
    !Object.values(sourceEntriesByLocation).some((entries) =>
      entries.some((entry) => entry.componentType === 'engine'),
    );
  if (layoutOmitsFixedSystems) {
    for (const [location, entries] of Object.entries(sourceEntriesByLocation)) {
      customSlots[location] = mergeCriticalSlotEntries(
        baseManifest[location] ?? [],
        entries,
      );
    }
  }

  return Object.keys(customSlots).length > 0
    ? buildCriticalSlotManifest(customSlots, baseManifest)
    : structuralBase;
}
