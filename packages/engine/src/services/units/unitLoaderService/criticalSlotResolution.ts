import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { type MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { type IEquipmentItem } from '@/types/equipment';
import { isSuperHeavy } from '@/utils/construction/constructionRules/tonnage';
import { isAmmunitionEquipmentId } from '@/utils/construction/equipmentBV/catalogLoader';
import { isLegacyEquipmentId } from '@/utils/construction/equipmentBVCatalogData';
import {
  canShareSuperheavySlot,
  pairedSlotTexts,
} from '@/utils/construction/superheavyAmmoPairs';
import { HEAT_SINK_EQUIPMENT_IDS } from '@/utils/equipment/equipmentConstants';

import type { UnitCriticalSlots } from './criticalSlotRecognitionTypes';

import { mapMechLocation } from './componentMappers';
import {
  parseCriticalSlotToken,
  resolveEquipmentId,
} from './equipmentResolution';

export interface IResolvedCriticalSlot {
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

export const HEAT_SINK_TYPE_BY_ID: Readonly<
  Partial<Record<string, HeatSinkType>>
> = {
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

export function resolveCriticalSlots(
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

/** Configuration mounts have their own definitions even when the general
 * equipment lookup has no row for an editor-saved heat sink.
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
