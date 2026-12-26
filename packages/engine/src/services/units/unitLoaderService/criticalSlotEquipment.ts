import type { IUnrecoveredCriticalSlot } from '@/types/unit/UnitLoadDiagnostics';

import { getEquipmentCalculatorService } from '@/services/equipment/EquipmentCalculatorService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { type MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { type IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import { recalculateTargetingComputers } from '@/unit-editor/unitEquipmentAddition';
import {
  claimedSlotsFor,
  getSlotParts,
} from '@/utils/construction/slotOperations/parts';
import {
  isSplittable,
  splitPartners,
} from '@/utils/construction/slotOperations/splitAllocation';
import { mountedJumpJetWeight } from '@/utils/equipment/jumpJetUtils';
import { itemAt } from '@/utils/indexed';

import type {
  CriticalEntryKind,
  CriticalSlotSystemContext,
  ICriticalSlotRecognitionInput,
  ICriticalSlotRecoveryInput,
  IRecognizedCriticalEntry,
  ISourceOnlyCriticalSlot,
  UnitCriticalSlots,
} from './criticalSlotRecognitionTypes';

import { getCriticalSlotsForLocation } from './criticalSlotGrid';
import {
  type ISerializedEquipmentPlacement,
  claim,
  claimMount,
  takeTechTwinSlots,
  restoreSerializedHeatSink,
  restoreSerializedCategory,
  withSpreadCells,
} from './criticalSlotListedMounts';
import {
  sourceOnlyCriticalSlotsOf,
  stubIdByMountAs,
  refreshCriticalSlotCoverage,
  recognizeResolvedCriticalSlotEntries,
} from './criticalSlotRecognition';
import {
  criticalEntryCount,
  recoverCriticalSlotEntries,
} from './criticalSlotRecovery';
import { resolveCriticalSlots } from './criticalSlotResolution';
import { sizeListedDistributedEnhancement } from './distributedEnhancementRecovery';
import { parseCriticalSlotToken } from './equipmentResolution';
import { restoreSerializedFrameSlot } from './frameSlotRecovery';
import { mountedDefinitionFields } from './mountedDefinitionFields';
import {
  compareSourceCriticalLocations,
  type ISourceCriticalWeapon,
  isSourcePhysicalWeapon,
  sourceCriticalWeapons,
  sourceWeaponSummaryMatches,
  sourceWeaponIdentity as criticalEquipmentId,
  takeSourceWeaponSlots as takeMatchingSlots,
} from './sourceWeaponMounts';

export interface ICriticalSlotEquipmentResult {
  readonly equipment: IMountedEquipmentInstance[];
  /** Every source cell no mount represents (legacy full diagnostics). */
  readonly unrecoveredCriticalSlots: readonly IUnrecoveredCriticalSlot[];
  /** Unrepresented cells that can be retained at their original positions. */
  readonly sourceOnlyCriticalSlots: readonly ISourceOnlyCriticalSlot[];
}

/** The cells of a source mount, a split one from the location that lists it. */
function placementAt(
  { summaryIds: _summaryIds, ...mount }: ISourceCriticalWeapon,
  listed: string | undefined,
): Omit<ISourceCriticalWeapon, 'summaryIds'> {
  const { location, slots, splitSlots } = mount;
  return splitSlots && splitSlots.location === listed
    ? { ...mount, ...splitSlots, splitSlots: { location, slots } }
    : mount;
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
      restoreSerializedFrameSlot(
        itemAt(serialized, index),
        restoreSerializedHeatSink(
          itemAt(serialized, index),
          restoreSerializedCategory(
            itemAt(serialized, index),
            item,
            resolvedByLocation,
            entries,
          ),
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
      weight:
        sizing?.weight ??
        (tonnage === undefined
          ? restored.weight
          : mountedJumpJetWeight(
              { id: restored.equipmentId, weight: restored.weight },
              tonnage,
            )),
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
    const source = itemAt(serialized, index);
    const spread = withSpreadCells(item, resolvedByLocation, claimed, systems);
    if (spread) return claimMount(claimed, spread);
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
      recovered.push(claimMount(claimed, mount));
    }
  }

  if (tonnage !== undefined) {
    const consumed = new Set<number>();
    for (const mount of sourceCriticalWeapons(
      criticalSlots,
      tonnage,
      unitTechBase === TechBase.CLAN,
    )) {
      const index = placed.findIndex(
        (item, i) =>
          !consumed.has(i) &&
          (sourceWeaponSummaryMatches(
            mount,
            item.equipmentId,
            item.location ?? '',
            itemAt(serialized, i).slots,
          ) ||
            sourceWeaponSummaryMatches(
              mount,
              itemAt(serialized, i).id,
              item.location ?? '',
              itemAt(serialized, i).slots,
            )),
      );
      if (index >= 0) {
        consumed.add(index);
        if (
          isSourcePhysicalWeapon(mount.equipmentId) ||
          (itemAt(serialized, index).slots !== undefined && mount.splitSlots)
        ) {
          placed[index] = {
            ...itemAt(placed, index),
            ...placementAt(mount, itemAt(placed, index).location),
            equipmentId: itemAt(placed, index).equipmentId,
            isRearMounted:
              itemAt(serialized, index).isRearMounted ?? mount.isRearMounted,
            isOmniPodMounted:
              itemAt(serialized, index).isOmniPodMounted ??
              mount.isOmniPodMounted,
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
  const isMarker = ({ kind }: IRecognizedCriticalEntry) =>
    kind === 'armor-marker' || kind === 'structure-marker';
  for (const entry of sourceCells) {
    if (summaryComponentKinds.has(entry.kind) || isMarker(entry)) continue;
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
  // One marker cell brings back all slots of its armor or structure type. They
  // come last and in a fixed order, so a reopened save lists them the same way.
  equipment.push(
    ...sourceCells
      .filter(isMarker)
      .filter(
        (cell, index, all) =>
          all.findIndex(({ kind }) => kind === cell.kind) === index,
      )
      .flatMap((entry) =>
        recoverCriticalSlotEntries(recoveryInputFor(entry, equipment)),
      )
      .sort((a, b) =>
        a.location && b.location
          ? compareSourceCriticalLocations(a.location, b.location) ||
            (a.slots?.[0] ?? 0) - (b.slots?.[0] ?? 0)
          : 0,
      ),
  );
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
