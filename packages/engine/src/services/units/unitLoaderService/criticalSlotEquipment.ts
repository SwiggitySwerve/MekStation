import type { IUnrecoveredCriticalSlot } from '@/types/unit/UnitLoadDiagnostics';
import type { ISerializedEquipmentInput } from '@/types/unit/UnitSerialization';

import { equipmentNameResolver } from '@/services/conversion/EquipmentNameResolver';
import { getEquipmentCalculatorService } from '@/services/equipment/EquipmentCalculatorService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  createCalculatedEquipment,
  recalculateTargetingComputers,
} from '@/stores/unit/unitEquipmentAddition';
import {
  LOCATION_SLOT_COUNTS,
  MechLocation,
} from '@/types/construction/CriticalSlotAllocation';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { isValidLocationForConfig } from '@/types/construction/mechConfigHelpers';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory, IEquipmentItem } from '@/types/equipment';
import {
  createMountedEquipment,
  IMountedEquipmentInstance,
} from '@/types/equipment/MountedEquipment';
import vocabulary from '@/types/formats/mtf-component-vocabulary.json';
import {
  getEquipmentCritEntries,
  isSuperHeavy,
} from '@/utils/construction/constructionRules/tonnage';
import { isAmmunitionEquipmentId } from '@/utils/construction/equipmentBV/catalogLoader';
import { isLegacyEquipmentId } from '@/utils/construction/equipmentBVCatalogData';
import {
  claimedSlotsFor,
  getSlotParts,
  representedCriticalSlots,
} from '@/utils/construction/slotOperations/parts';
import {
  isSplittable,
  splitPartners,
} from '@/utils/construction/slotOperations/splitAllocation';
import { getFixedSlotNames } from '@/utils/construction/slotOperations/topology';
import {
  canShareSuperheavySlot,
  pairedSlotTexts,
} from '@/utils/construction/superheavyAmmoPairs';
import {
  HEAT_SINK_EQUIPMENT_IDS,
  TARGETING_COMPUTER_IDS,
} from '@/utils/equipment/equipmentConstants';
import { createHeatSinkEquipmentList } from '@/utils/equipment/heatSinkEquipmentUtils';

import type {
  CriticalEntryKind,
  CriticalSlotSystemContext,
  ICriticalSlotRecognitionInput,
  ICriticalSlotRecognitionResult,
  ICriticalSlotRecoveryInput,
  IRecognizedCriticalEntry,
  ISourceOnlyCriticalSlot,
  UnitCriticalSlots,
} from './criticalSlotRecognitionTypes';

import { mapMechLocation } from './componentMappers';
import {
  getCriticalSlotMarker,
  getCriticalSlotsForLocation,
  isExactCriticalSlotMarker,
} from './criticalSlotGrid';
export { getCriticalSlotsForLocation } from './criticalSlotGrid';
import { classifyCriticalSlotRecoveryKind } from './criticalSlotNoticeEffects';
import {
  isPreservableMobility,
  recoverDistributedEnhancement,
  sizeListedDistributedEnhancement,
} from './distributedEnhancementRecovery';
export type {
  CriticalEntryEffect,
  CriticalEntryKind,
  CriticalSlotSystemContext,
  ICriticalSlotRecognitionInput,
  ICriticalSlotRecognitionResult,
  ICriticalSlotRecoveryInput,
  IRecognizedCriticalEntry,
  ISourceOnlyCriticalSlot,
  UnitCriticalSlots,
} from './criticalSlotRecognitionTypes';
import {
  parseCriticalSlotToken,
  resolveEquipmentId,
} from './equipmentResolution';
import { mountedDefinitionFields } from './mountedDefinitionFields';
import { recoveredMountInstanceId } from './mountInstanceId';
import {
  compareSourceCriticalLocations,
  type ISourceCriticalWeapon,
  isSourcePhysicalWeapon,
  sourceCriticalWeapons,
  sourceWeaponSummaryMatches,
  sourceWeaponIdentity as criticalEquipmentId,
  takeSourceWeaponSlots as takeMatchingSlots,
} from './sourceWeaponMounts';

export type ISerializedEquipmentPlacement = Pick<
  ISerializedEquipmentInput,
  | 'id'
  | 'isAmmo'
  | 'slots'
  | 'isRearMounted'
  | 'isRemovable'
  | 'isOmniPodMounted'
>;

interface IResolvedCriticalSlot {
  readonly index: number;
  readonly text?: string;
  readonly equipmentDef?: IEquipmentItem;
  readonly equipmentId?: string;
  /** The second ammunition bin of a superheavy slot. */
  readonly pairedDef?: IEquipmentItem;
  readonly heatSinkType?: HeatSinkType;
  readonly isRearMounted: boolean;
  readonly parsedToken?: ReturnType<typeof parseCriticalSlotToken>;
}

const HEAT_SINK_TYPE_BY_ID: Readonly<Partial<Record<string, HeatSinkType>>> = {
  'single-heat-sink': HeatSinkType.SINGLE,
  'double-heat-sink': HeatSinkType.DOUBLE_IS,
  'clan-double-heat-sink': HeatSinkType.DOUBLE_CLAN,
  'compact-heat-sink': HeatSinkType.COMPACT,
  'laser-heat-sink': HeatSinkType.LASER,
};

function resolveRegistryEquipmentId(token: string): string | undefined {
  const separatorVariant = token.replaceAll('-', ' ');
  for (const candidate of [token, separatorVariant]) {
    const match = getEquipmentRegistry().lookup(candidate);
    if (
      match.found &&
      match.equipment &&
      (candidate === token || isLegacyEquipmentId(match.equipment.id))
    )
      return match.equipment.id;
  }
  return undefined;
}

function resolveSlotIdentity(
  token: string,
  unitTechBase: TechBase,
  unitTechBaseMode: TechBaseMode,
  entries: ReadonlyArray<string | null>,
): Pick<IResolvedCriticalSlot, 'equipmentDef' | 'equipmentId'> {
  // A crit token names its own mount (MtfFile.java:1052, 48fcb2f6), so its own
  // Clan/IS marker comes before a neighbour's: ISERMediumLaser beside
  // CLERMediumLaser stays IS. Unmarked tokens still read the location.
  const resolved = resolveEquipmentId(token, unitTechBase, unitTechBaseMode, [
    token,
    ...entries,
  ]);
  const registryId = resolveRegistryEquipmentId(token);
  const equipmentDef =
    resolved.equipmentDef ??
    (registryId
      ? getEquipmentLookupService().getMountedById(
          registryId,
          isAmmunitionEquipmentId(token),
        )
      : undefined);
  return { equipmentDef, equipmentId: equipmentDef?.id ?? registryId };
}

/** Both bins of a superheavy `X Ammo|X Ammo` slot, or nothing for any other. */
function resolveSuperheavyAmmoPair(
  entry: string,
  unitTechBase: TechBase,
  unitTechBaseMode: TechBaseMode,
): Omit<IResolvedCriticalSlot, 'index'> | undefined {
  const bins = pairedSlotTexts(entry).map((text) => {
    const parsedToken = parseCriticalSlotToken(text);
    return {
      parsedToken,
      ...resolveSlotIdentity(
        parsedToken.lookupToken,
        unitTechBase,
        unitTechBaseMode,
        [],
      ),
    };
  });
  const [first, second] = bins;
  if (
    !first?.equipmentDef ||
    !second?.equipmentDef ||
    !canShareSuperheavySlot(
      { ...first.equipmentDef, equipmentId: first.equipmentDef.id },
      { ...second.equipmentDef, equipmentId: second.equipmentDef.id },
    )
  )
    return undefined;
  return {
    text: entry,
    ...first,
    pairedDef: second.equipmentDef,
    isRearMounted: first.parsedToken.isRearMounted,
  };
}

function resolveCriticalSlots(
  criticalSlots: UnitCriticalSlots | undefined,
  unitTechBase: TechBase,
  unitTechBaseMode: TechBaseMode,
  tonnage: number | undefined,
): ReadonlyMap<MechLocation, readonly IResolvedCriticalSlot[]> {
  const result = new Map<MechLocation, readonly IResolvedCriticalSlot[]>();
  if (!criticalSlots) return result;

  for (const [locationKey, entries] of Object.entries(criticalSlots)) {
    const location = mapMechLocation(locationKey);
    if (!location || result.has(location)) continue;

    result.set(
      location,
      entries.map((entry, index) => {
        if (typeof entry !== 'string') return { index, isRearMounted: false };
        if (tonnage !== undefined && isSuperHeavy(tonnage)) {
          const pair = resolveSuperheavyAmmoPair(
            entry,
            unitTechBase,
            unitTechBaseMode,
          );
          if (pair) return { index, ...pair };
        }

        const parsedToken = parseCriticalSlotToken(entry);
        const { lookupToken, isRearMounted } = parsedToken;
        const original = resolveSlotIdentity(
          entry,
          unitTechBase,
          unitTechBaseMode,
          entries,
        );
        // Preserve established decorated identities, including specialized ammo.
        const { equipmentDef, equipmentId } =
          original.equipmentId || lookupToken === entry
            ? original
            : resolveSlotIdentity(
                lookupToken,
                unitTechBase,
                unitTechBaseMode,
                entries,
              );
        const heatSinkType =
          equipmentId && HEAT_SINK_EQUIPMENT_IDS.includes(equipmentId)
            ? HEAT_SINK_TYPE_BY_ID[equipmentId]
            : undefined;

        return {
          index,
          text: entry,
          equipmentDef,
          equipmentId,
          heatSinkType,
          isRearMounted,
          parsedToken,
        };
      }),
    );
  }
  return result;
}

function claim(
  claimed: Set<number>,
  slots: readonly IResolvedCriticalSlot[],
): void {
  slots.forEach((slot) => claimed.add(slot.index));
}

/**
 * A mixed-tech list entry whose own id has no free crit slot takes the free
 * slots of its other-tech twin (er-medium-laser / clan-er-medium-laser) and
 * that slot's identity: MegaMek builds the mount from the crit token.
 */
function takeTechTwinSlots(
  slots: readonly IResolvedCriticalSlot[],
  claimed: ReadonlySet<number>,
  equipmentId: string,
  entries: (count: number) => number,
): readonly IResolvedCriticalSlot[] {
  const twinId = equipmentId.startsWith('clan-')
    ? equipmentId.slice(5)
    : `clan-${equipmentId}`;
  const twinDef = slots.find(
    (slot) => slot.equipmentId === twinId,
  )?.equipmentDef;
  if (!twinDef) return [];
  const count = entries(twinDef.criticalSlots);
  const twin = takeMatchingSlots(slots, claimed, twinId, count);
  return twin.length === count ? twin : [];
}

/** Configuration mounts have their own definitions even when the general
 * equipment lookup has no row for an editor-saved heat sink.
 * @spec openspec/specs/unit-services/spec.md
 */
export function serializedHeatSinkType(
  sourceId: string,
  mountedId = sourceId,
): HeatSinkType | undefined {
  const id = resolveRegistryEquipmentId(sourceId) ?? mountedId;
  return Object.hasOwn(HEAT_SINK_TYPE_BY_ID, id)
    ? HEAT_SINK_TYPE_BY_ID[id]
    : undefined;
}

function restoreSerializedHeatSink(
  source: ISerializedEquipmentPlacement,
  item: IMountedEquipmentInstance,
): IMountedEquipmentInstance {
  const heatSinkType = serializedHeatSinkType(source.id, item.equipmentId);
  if (!heatSinkType) return item;

  const heatSink = createHeatSinkEquipmentList(heatSinkType, 1)[0];
  return heatSink
    ? {
        ...heatSink,
        // Keep the mount's own (content-derived) id; the fresh heat sink's is random.
        instanceId: item.instanceId,
        location: item.location,
        slots: item.slots,
        isRearMounted: item.isRearMounted,
        linkedAmmoId: item.linkedAmmoId,
        isRemovable: source.isRemovable ?? heatSink.isRemovable,
        isOmniPodMounted: item.isOmniPodMounted,
      }
    : item;
}

function restoreSerializedCategory(
  source: ISerializedEquipmentPlacement,
  item: IMountedEquipmentInstance,
  resolvedByLocation: ReadonlyMap<
    MechLocation,
    readonly IResolvedCriticalSlot[]
  >,
  entries: (count: number) => number,
): IMountedEquipmentInstance {
  let isAmmo = source.isAmmo;
  const explicit = isAmmo !== undefined;
  if (isAmmo === undefined) {
    if (
      !item.location ||
      !source.slots?.length ||
      new Set(source.slots).size !== source.slots.length
    )
      return item;
    const locationSlots = resolvedByLocation.get(item.location);
    const ownSlots = source.slots.map((index) =>
      Number.isInteger(index) && index >= 0
        ? locationSlots?.[index]
        : undefined,
    );
    const first = ownSlots[0]?.equipmentDef;
    if (
      !first ||
      !ownSlots.every(
        (slot) =>
          slot?.equipmentDef &&
          criticalEquipmentId(slot.equipmentId ?? '') ===
            criticalEquipmentId(source.id) &&
          (slot.equipmentDef.category === EquipmentCategory.AMMUNITION) ===
            (first.category === EquipmentCategory.AMMUNITION),
      )
    )
      return item;
    isAmmo = first.category === EquipmentCategory.AMMUNITION;
  }
  const lookup = getEquipmentLookupService();
  // Saved IDs can carry opposite-tech ammo even on a pure-tech definition.
  // Only unresolved source aliases use the already resolved ID as a fallback.
  const identity = lookup.getById(source.id) ? source.id : item.equipmentId;
  const definition = lookup.getMountedById(identity, isAmmo);
  if (
    !definition ||
    (definition.category === EquipmentCategory.AMMUNITION) !== isAmmo
  ) {
    if (explicit)
      throw new Error(
        `Equipment ${source.id} has no ${isAmmo ? 'ammunition' : 'non-ammunition'} definition`,
      );
    return item;
  }
  if (!explicit && entries(definition.criticalSlots) !== source.slots?.length)
    return item;
  return { ...item, ...mountedDefinitionFields(definition) };
}

export interface ICriticalSlotEquipmentResult {
  readonly equipment: IMountedEquipmentInstance[];
  /** Every source cell no mount represents (legacy full diagnostics). */
  readonly unrecoveredCriticalSlots: readonly IUnrecoveredCriticalSlot[];
  /** Unrepresented cells that can be retained at their original positions. */
  readonly sourceOnlyCriticalSlots: readonly ISourceOnlyCriticalSlot[];
}

/**
 * Keep each safe source cell independently. Each cell must lie in
 * range in a location of the unit's configuration, off every fixed system
 * slot, and not be a configuration system; a marker must use its exact
 * spelling. Other tokens, including unknown ones, are opaque.
 */
function sourceOnlyCriticalSlotsOf(
  missing: readonly IRecognizedCriticalEntry[],
  input: ICriticalSlotRecognitionInput,
): readonly ISourceOnlyCriticalSlot[] {
  const systems = input.systems;
  const configuration = systems?.configuration;
  if (!systems || configuration === undefined || missing.length === 0)
    return [];
  const fixedByLocation = new Map<MechLocation, ReadonlyMap<number, string>>();
  const fixedAt = (location: MechLocation) => {
    let fixed = fixedByLocation.get(location);
    if (!fixed) {
      fixed = getFixedSlotNames(
        location,
        systems.engineType,
        systems.gyroType,
        systems.armActuators,
        systems.cockpitType,
        configuration,
      );
      fixedByLocation.set(location, fixed);
    }
    return fixed;
  };
  const preservable = (cell: IRecognizedCriticalEntry) =>
    cell.kind !== 'configuration-system' &&
    isValidLocationForConfig(cell.location, configuration) &&
    cell.slot < LOCATION_SLOT_COUNTS[cell.location] &&
    !fixedAt(cell.location).has(cell.slot) &&
    ((cell.kind !== 'armor-marker' && cell.kind !== 'structure-marker') ||
      isExactCriticalSlotMarker(cell.text));
  const mobility = missing.filter((cell) => cell.kind === 'mobility');
  const keepMobility =
    mobility.every(preservable) && isPreservableMobility(mobility, input);
  return missing
    .filter((cell) =>
      cell.kind === 'mobility' ? keepMobility : preservable(cell),
    )
    .map(({ text, location, slot, kind }) => ({
      text,
      location,
      slot,
      kind,
    }));
}

/** PR-D crit-only equipment rows, keyed by the exact resolved equipment id. */
const criticalSlotEquipmentRows: ReadonlyMap<
  string,
  { readonly spellings: readonly string[]; readonly mountAs?: string }
> = new Map(vocabulary.criticalSlotEquipment.map((row) => [row.id, row]));

/** `mountAs` id -> the registry-stub id its native cells resolve to. */
const stubIdByMountAs: ReadonlyMap<string, string> = new Map(
  [...criticalSlotEquipmentRows].flatMap(([id, row]) =>
    row.mountAs ? [[row.mountAs, id] as const] : [],
  ),
);

/** Exact resolved id AND exact listed native spelling: a spelling the
 * resolver merely maps onto a row id (CLCASE -> IS case) is not admitted. */
function isVocabularyEquipment(
  equipmentId: string | undefined,
  lookupToken: string,
): boolean {
  return (
    !!equipmentId &&
    !!criticalSlotEquipmentRows
      .get(equipmentId)
      ?.spellings.includes(lookupToken)
  );
}

function refreshCriticalSlotCoverage(
  cells: readonly IRecognizedCriticalEntry[],
  equipment: readonly IMountedEquipmentInstance[],
): ICriticalSlotRecognitionResult {
  const represented = representedCriticalSlots(equipment);
  const refreshed = cells.map((cell) => ({
    ...cell,
    represented: represented.get(cell.location)?.has(cell.slot) ?? false,
  }));
  return {
    cells: refreshed,
    missing: refreshed.filter((cell) => !cell.represented),
  };
}

function recognizeResolvedCriticalSlotEntries(
  input: ICriticalSlotRecognitionInput,
  resolvedByLocation: ReadonlyMap<
    MechLocation,
    readonly IResolvedCriticalSlot[]
  >,
): ICriticalSlotRecognitionResult {
  const cells: IRecognizedCriticalEntry[] = [];
  for (const [location, slots] of resolvedByLocation) {
    const systems = input.systems;
    const fixed = systems
      ? getFixedSlotNames(
          location,
          systems.engineType,
          systems.gyroType,
          systems.armActuators,
          systems.cockpitType,
          systems.configuration,
        )
      : undefined;
    for (const slot of slots) {
      const { text, parsedToken, index } = slot;
      if (
        !text ||
        !parsedToken ||
        equipmentNameResolver.isSystemComponent(parsedToken.lookupToken) ||
        text === fixed?.get(index)
      )
        continue;
      const kind = classifyCriticalSlotRecoveryKind({
        markerKind: getCriticalSlotMarker(parsedToken.lookupToken)?.kind,
        heatSink: !!slot.heatSinkType,
        equipmentCategory: slot.equipmentDef?.category,
        equipmentId: slot.equipmentId,
        physicalWeapon: isSourcePhysicalWeapon(slot.equipmentId ?? ''),
        lookupToken: parsedToken.lookupToken,
        equipmentName: slot.equipmentDef?.name,
        vocabularyEquipment: isVocabularyEquipment(
          slot.equipmentId,
          parsedToken.lookupToken,
        ),
      });
      cells.push({
        text,
        location,
        slot: index,
        parsedToken,
        lookupToken: parsedToken.lookupToken,
        equipmentId: slot.equipmentId,
        definition: slot.equipmentDef,
        pairedDefinition: slot.pairedDef,
        kind,
        effect:
          kind === 'armor-marker' || kind === 'structure-marker'
            ? 'placement-only'
            : kind === 'unclassified'
              ? 'unknown'
              : 'equipment-or-ability',
        isRearMounted: parsedToken.isRearMounted,
        isOmniPodMounted: parsedToken.isOmniPodMounted,
        represented: false,
      });
    }
  }
  return refreshCriticalSlotCoverage(cells, input.equipment);
}

/** The sole source-cell recogniser; kind recognition does not imply recovery. */
export function recognizeCriticalSlotEntries(
  input: ICriticalSlotRecognitionInput,
): ICriticalSlotRecognitionResult {
  return recognizeResolvedCriticalSlotEntries(
    input,
    resolveCriticalSlots(
      input.criticalSlots,
      input.unitTechBase,
      input.unitTechBaseMode,
      input.tonnage,
    ),
  );
}

function criticalEntryCount(
  count: number,
  tonnage: number | undefined,
): number {
  return getEquipmentCritEntries(
    count,
    tonnage !== undefined && isSuperHeavy(tonnage),
  );
}

/** The sole recovery dispatcher. Recognition alone never admits recovery. */
export function recoverCriticalSlotEntries(
  input: ICriticalSlotRecoveryInput,
): readonly IMountedEquipmentInstance[] {
  const { entry, location } = input;
  const kind = entry.kind;
  const reservedSlots =
    input.reservedSlots ?? representedCriticalSlots(input.equipment);
  switch (kind) {
    case 'ammunition':
    // MiscType.java:12413-12420 (48fcb2f64): one native LAM bay is a 1t mount.
    case 'bomb-bay':
    case 'heat-sink': {
      if (
        input.physicalOnly ||
        !entry.equipmentId ||
        reservedSlots.get(location)?.has(entry.slot)
      )
        return [];
      const reserved = reservedSlots.get(location) ?? new Set<number>();
      const slots = input.locationEntries.map((cell) => ({
        ...cell,
        index: cell.slot,
        equipmentDef: cell.definition,
      }));
      if (entry.kind === 'heat-sink') {
        const sinkType = HEAT_SINK_TYPE_BY_ID[entry.equipmentId];
        const base = sinkType
          ? createHeatSinkEquipmentList(sinkType, 1)[0]
          : undefined;
        if (!base) return [];
        const sink = {
          ...base,
          criticalSlots: criticalEntryCount(base.criticalSlots, input.tonnage),
        };
        const matching = takeMatchingSlots(
          slots,
          reserved,
          entry.equipmentId,
          sink.criticalSlots,
        );
        return matching.length === sink.criticalSlots
          ? [
              {
                ...sink,
                instanceId: recoveredMountInstanceId(sink.equipmentId, [
                  { location, slots: matching.map((cell) => cell.index) },
                ]),
                location,
                slots: matching.map((cell) => cell.index),
              },
            ]
          : [];
      }
      const definition = entry.definition;
      if (!definition || definition.criticalSlots <= 0) return [];
      const count = criticalEntryCount(definition.criticalSlots, input.tonnage);
      // Bomb bays are misc, not ammo: keep the established category join.
      const matching = takeMatchingSlots(
        slots,
        reserved,
        entry.equipmentId,
        count,
        definition.category === EquipmentCategory.AMMUNITION,
      );
      if (matching.length !== count) return [];
      const cells = matching.map((cell) => cell.index);
      return [
        definition,
        ...(entry.pairedDefinition ? [entry.pairedDefinition] : []),
      ].map((bin, copy) => ({
        ...createMountedEquipment(
          { ...bin, criticalSlots: count },
          recoveredMountInstanceId(bin.id, [{ location, slots: cells }], copy),
        ),
        location,
        slots: cells,
        isRearMounted: matching.some((cell) => cell.isRearMounted),
      }));
    }
    case 'weapon': {
      const mount = input.sourceWeapon;
      if (!mount || !entry.definition) return [];
      // Preserve invalid legacy reservations instead of inventing extra mounts.
      if (
        getSlotParts(mount).some((part) =>
          part.slots.some((index) =>
            reservedSlots.get(part.location)?.has(index),
          ),
        )
      )
        return [];
      const { summaryIds: _summaryIds, ...placement } = mount;
      return [
        {
          ...createMountedEquipment(
            entry.definition,
            recoveredMountInstanceId(entry.definition.id, getSlotParts(mount)),
          ),
          ...placement,
        },
      ];
    }
    // MtfFile.java:1049-1140 (48fcb2f64): one mount per complete native group,
    // its identity from the resolved token. Mass/criticals come from the
    // definition, or the existing variable owner (targeting computer).
    case 'case':
    case 'electronics': {
      const row = entry.equipmentId
        ? criticalSlotEquipmentRows.get(entry.equipmentId)
        : undefined;
      if (!row || !entry.equipmentId || !entry.definition || entry.represented)
        return [];
      const reserved = new Set(reservedSlots.get(location));
      for (const cell of input.locationEntries)
        if (cell.represented) reserved.add(cell.slot);
      if (reserved.has(entry.slot)) return [];
      const definition = row.mountAs
        ? getEquipmentLookupService().getById(row.mountAs)
        : entry.definition;
      if (!definition) return [];
      const sized = createCalculatedEquipment(definition, definition.id, {
        tonnage: input.tonnage ?? 0,
        equipment: [...input.equipment],
      });
      const count = criticalEntryCount(sized.criticalSlots, input.tonnage);
      if (count <= 0) return [];
      // MtfFile.java:1076-1084 (48fcb2f64): one targeting computer per type per
      // unit; Java attaches every later TC cell, in any location, to it. PR-D1
      // recovers it only when the unit's cells total the owner's criticals and
      // the grouping below finds all of them in this location. Cells in several
      // locations, more cells than computed, or a superheavy mismatch are
      // deliberately left in the residual (no canonical unit; never mints an
      // extra TC); Java would recover one shared TC.
      if (TARGETING_COMPUTER_IDS.includes(sized.equipmentId)) {
        const unitCells = input.unitEntries.filter(
          (cell) => cell.equipmentId === entry.equipmentId,
        );
        if (
          input.equipment.some(
            (item) => item.equipmentId === sized.equipmentId,
          ) ||
          unitCells.length !== count ||
          unitCells.some((cell) => cell.represented || reserved.has(cell.slot))
        )
          return [];
      }
      const matching = takeMatchingSlots(
        input.locationEntries.map((cell) => ({
          ...cell,
          index: cell.slot,
          equipmentDef: cell.definition,
        })),
        reserved,
        entry.equipmentId,
        count,
      );
      if (matching.length !== count || matching[0].index !== entry.slot)
        return [];
      const slots = matching.map((cell) => cell.index);
      return [
        {
          ...sized,
          instanceId: recoveredMountInstanceId(sized.equipmentId, [
            { location, slots },
          ]),
          criticalSlots: count,
          location,
          slots,
          isRearMounted: matching.some((cell) => cell.isRearMounted),
        },
      ];
    }
    case 'armor-marker':
    case 'structure-marker':
      // Marker cells stay in the residual and notice exactly as on main until
      // the marker PR. Recognition does not grant recovery or hydration.
      return [];
    case 'mobility':
      return recoverDistributedEnhancement(input);
    case 'configuration-system':
    case 'unclassified':
      return [];
  }
  const unhandled: never = kind;
  throw new Error('Unhandled critical-entry kind: ' + unhandled);
}

export function restoreCriticalSlotEquipmentWithDiagnostics(
  serialized: readonly ISerializedEquipmentPlacement[],
  mapped: readonly IMountedEquipmentInstance[],
  unitTechBase: TechBase,
  unitTechBaseMode: TechBaseMode,
  criticalSlots: UnitCriticalSlots | undefined,
  tonnage?: number,
  physicalOnly = false,
  isOmni = false,
  systems?: CriticalSlotSystemContext,
): ICriticalSlotEquipmentResult {
  // Mek.java:3484-3492: a superheavy entry holds two ordinary criticals.
  const entries = (count: number): number => criticalEntryCount(count, tonnage);
  const resolvedByLocation = resolveCriticalSlots(
    criticalSlots,
    unitTechBase,
    unitTechBaseMode,
    tonnage,
  );
  // A saved targeting computer carries no mass: size it from the listed
  // weapons with the existing owner before it claims its cells.
  const restoredMapped = recalculateTargetingComputers(
    mapped.map((item, index) =>
      restoreSerializedHeatSink(
        serialized[index],
        restoreSerializedCategory(
          serialized[index],
          item,
          resolvedByLocation,
          entries,
        ),
      ),
    ),
  );
  const normalizedMapped = restoredMapped.map((listed) => {
    const restored = sizeListedDistributedEnhancement(
      listed,
      tonnage,
      unitTechBase,
    );
    const sizing =
      isSourcePhysicalWeapon(restored.equipmentId) &&
      getEquipmentCalculatorService().isVariable(
        criticalEquipmentId(restored.equipmentId),
      ) &&
      tonnage !== undefined
        ? getEquipmentCalculatorService().calculateProperties(
            criticalEquipmentId(restored.equipmentId),
            {
              tonnage,
            },
          )
        : undefined;
    return {
      ...restored,
      ...(sizing ? { weight: sizing.weight } : {}),
      criticalSlots: entries(sizing?.criticalSlots ?? restored.criticalSlots),
    };
  });
  if (!criticalSlots)
    return {
      equipment: normalizedMapped,
      unrecoveredCriticalSlots: [],
      sourceOnlyCriticalSlots: [],
    };

  const claimed = new Map<MechLocation, Set<number>>();

  serialized.forEach((source, index) => {
    const location = normalizedMapped[index]?.location;
    if (location && source.slots !== undefined) {
      source.slots.forEach((slot) =>
        claimedSlotsFor(claimed, location).add(slot),
      );
    }
  });

  const placed = normalizedMapped.map((item, index) => {
    const source = serialized[index];
    if (
      source.slots !== undefined ||
      !item.location ||
      item.criticalSlots <= 0
    ) {
      return item;
    }

    const claimedAtLocation = claimedSlotsFor(claimed, item.location);
    // A listed `mountAs` item (targeting computer) owns cells resolved to its
    // stub; cells that resolve straight to its own id keep matching as before.
    const stubId = stubIdByMountAs.get(item.equipmentId);
    const cellIdentity =
      stubId &&
      takeMatchingSlots(
        resolvedByLocation.get(item.location) ?? [],
        claimedAtLocation,
        stubId,
        item.criticalSlots,
      ).length === item.criticalSlots
        ? stubId
        : item.equipmentId;
    const matching = takeMatchingSlots(
      resolvedByLocation.get(item.location) ?? [],
      claimedAtLocation,
      cellIdentity,
      item.criticalSlots,
      item.category === EquipmentCategory.AMMUNITION,
    );
    if (matching.length > 0 && matching.length < item.criticalSlots) {
      if (!isSplittable(item)) return item;
      for (const partner of splitPartners(item.location)) {
        const claimedAtPartner = claimedSlotsFor(claimed, partner);
        const rest = takeMatchingSlots(
          resolvedByLocation.get(partner) ?? [],
          claimedAtPartner,
          cellIdentity,
          item.criticalSlots - matching.length,
          item.category === EquipmentCategory.AMMUNITION,
        );
        if (matching.length + rest.length !== item.criticalSlots) continue;
        claim(claimedAtLocation, matching);
        claim(claimedAtPartner, rest);
        return {
          ...item,
          slots: matching.map((slot) => slot.index),
          splitSlots: {
            location: partner,
            slots: rest.map((slot) => slot.index),
          },
          isRearMounted:
            source.isRearMounted ??
            [...matching, ...rest].some((slot) => slot.isRearMounted),
        };
      }
      return item;
    }
    const twin =
      matching.length === 0 && unitTechBaseMode === TechBaseMode.MIXED
        ? takeTechTwinSlots(
            resolvedByLocation.get(item.location) ?? [],
            claimedAtLocation,
            item.equipmentId,
            entries,
          )
        : [];
    const twinDef = twin[0]?.equipmentDef;
    if (twinDef) {
      claim(claimedAtLocation, twin);
      return {
        ...item,
        ...mountedDefinitionFields(twinDef),
        criticalSlots: twin.length,
        slots: twin.map((slot) => slot.index),
        isRearMounted:
          source.isRearMounted ?? twin.some((slot) => slot.isRearMounted),
      };
    }
    if (matching.length !== item.criticalSlots) return item;

    claim(claimedAtLocation, matching);
    return {
      ...item,
      slots: matching.map((slot) => slot.index),
      isRearMounted:
        source.isRearMounted ?? matching.some((slot) => slot.isRearMounted),
    };
  });

  const recovered: IMountedEquipmentInstance[] = [];
  const recognitionInput: ICriticalSlotRecognitionInput = {
    criticalSlots,
    equipment: placed,
    unitTechBase,
    unitTechBaseMode,
    tonnage,
    isOmni,
    systems,
  };
  const sourceCells = recognizeResolvedCriticalSlotEntries(
    recognitionInput,
    resolvedByLocation,
  ).cells;
  const recoveryInputFor = (
    entry: IRecognizedCriticalEntry,
    equipment: readonly IMountedEquipmentInstance[],
    sourceWeapon?: ISourceCriticalWeapon,
  ): ICriticalSlotRecoveryInput => {
    const cells = refreshCriticalSlotCoverage(sourceCells, equipment).cells;
    const current =
      cells.find(
        (cell) => cell.location === entry.location && cell.slot === entry.slot,
      ) ?? entry;
    return {
      ...recognitionInput,
      equipment,
      entry: current,
      location: current.location,
      locationEntries: cells.filter(
        (cell) => cell.location === current.location,
      ),
      unitEntries: cells,
      physicalOnly,
      reservedSlots: claimed,
      sourceWeapon,
    };
  };
  // Preserve the established stage order. Admission and creation live only in
  // recoverCriticalSlotEntries; future kinds run after source weapon recovery.
  const summaryComponentKinds: ReadonlySet<CriticalEntryKind> = new Set([
    'ammunition',
    'bomb-bay',
    'heat-sink',
  ]);
  for (const entry of sourceCells) {
    if (!summaryComponentKinds.has(entry.kind)) continue;
    for (const mount of recoverCriticalSlotEntries(
      recoveryInputFor(entry, [...placed, ...recovered]),
    )) {
      for (const part of getSlotParts(mount)) {
        const reserved = claimedSlotsFor(claimed, part.location);
        part.slots.forEach((index) => reserved.add(index));
      }
      recovered.push(mount);
    }
  }

  if (tonnage !== undefined) {
    const consumed = new Set<number>();
    for (const mount of sourceCriticalWeapons(
      criticalSlots,
      tonnage,
      unitTechBase === TechBase.CLAN,
    )) {
      const { summaryIds: _summaryIds, ...placement } = mount;
      const index = placed.findIndex(
        (item, i) =>
          !consumed.has(i) &&
          (sourceWeaponSummaryMatches(
            mount,
            item.equipmentId,
            item.location ?? '',
            serialized[i].slots,
          ) ||
            sourceWeaponSummaryMatches(
              mount,
              serialized[i].id,
              item.location ?? '',
              serialized[i].slots,
            )),
      );
      if (index >= 0) {
        consumed.add(index);
        if (
          isSourcePhysicalWeapon(mount.equipmentId) ||
          (serialized[index].slots !== undefined && mount.splitSlots)
        ) {
          placed[index] = {
            ...placed[index],
            ...placement,
            equipmentId: placed[index].equipmentId,
            isRearMounted:
              serialized[index].isRearMounted ?? mount.isRearMounted,
            isOmniPodMounted:
              serialized[index].isOmniPodMounted ?? mount.isOmniPodMounted,
          };
        }
        continue;
      }
      const entry = sourceCells.find(
        (cell) =>
          cell.location === mount.location &&
          criticalEquipmentId(cell.equipmentId ?? '') === mount.equipmentId,
      );
      if (entry)
        recovered.push(
          ...recoverCriticalSlotEntries(
            recoveryInputFor(entry, [...placed, ...recovered], mount),
          ),
        );
    }
  }

  const equipment = [...placed, ...recovered];
  for (const entry of sourceCells) {
    if (summaryComponentKinds.has(entry.kind)) continue;
    for (const mount of recoverCriticalSlotEntries(
      recoveryInputFor(entry, equipment),
    )) {
      const existing = equipment.findIndex(
        (item) => item.instanceId === mount.instanceId,
      );
      if (existing >= 0) equipment[existing] = mount;
      else equipment.push(mount);
    }
  }
  const restoredEquipment = !isOmni
    ? equipment
    : equipment.map((item, index) => {
        const tokens = [...getSlotParts(item)]
          .sort((a, b) =>
            compareSourceCriticalLocations(a.location, b.location),
          )
          .flatMap((part) =>
            [...part.slots]
              .sort((a, b) => a - b)
              .map(
                (slot) =>
                  getCriticalSlotsForLocation(criticalSlots, part.location)?.[
                    slot
                  ],
              ),
          )
          .filter((token): token is string => typeof token === 'string');
        // Ordinary/spreadable mounts keep their creation token. Java's split
        // branch updates the flag on every visited crit (MtfFile.java:1127).
        const definition = getEquipmentLookupService().getMountedById(
          item.equipmentId,
          item.category === EquipmentCategory.AMMUNITION,
        );
        const split =
          item.splitSlots !== undefined ||
          isSplittable(
            definition
              ? { ...item, criticalSlots: definition.criticalSlots }
              : item,
          );
        return {
          ...item,
          isOmniPodMounted:
            serialized[index]?.isOmniPodMounted ??
            parseCriticalSlotToken((split ? tokens.at(-1) : tokens[0]) ?? '')
              .isOmniPodMounted,
        };
      });

  const finalInput: ICriticalSlotRecognitionInput = {
    criticalSlots,
    equipment: restoredEquipment,
    unitTechBase,
    unitTechBaseMode,
    tonnage,
    isOmni,
    systems,
  };
  const { missing } = recognizeResolvedCriticalSlotEntries(
    finalInput,
    resolvedByLocation,
  );
  const unrecoveredCriticalSlots = missing.map(({ text, location, slot }) => ({
    text,
    location,
    slot,
  }));
  return {
    equipment: restoredEquipment,
    unrecoveredCriticalSlots,
    sourceOnlyCriticalSlots: sourceOnlyCriticalSlotsOf(missing, finalInput),
  };
}

/** Compatibility facade: recovery and its residual always have one owner. */
export function restoreCriticalSlotEquipment(
  ...args: Parameters<typeof restoreCriticalSlotEquipmentWithDiagnostics>
): IMountedEquipmentInstance[] {
  return restoreCriticalSlotEquipmentWithDiagnostics(...args).equipment;
}
