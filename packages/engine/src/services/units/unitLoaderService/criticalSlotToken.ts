/** Parse a single recorded critical slot without initializing the equipment catalog.
 */
import { parseEquipmentSizeNumber } from '@/utils/equipment/equipmentSize';
import { itemAt } from '@/utils/indexed';

export interface ICriticalSlotTokenParameters {
  /** Native :SIZE: value; invalid values retain their raw evidence. */
  readonly size?: { readonly raw: string; readonly value: number | undefined };
  /** MtfFile.extractLegacySize, before applying the equipment's sizing rule. */
  readonly legacySize?: {
    readonly raw: string;
    readonly value: number;
    readonly unit: string;
  };
}

/**
 * Whether a saved 'Mech is an OmniMech. The catalog files of BattleMechs were
 * written before `isOmni` was, so a design that states nothing is an OmniMech
 * when a slot holds a pod: only OmniMechs have pods (Mek.java:5185, MtfFile.java:952-956).
 */
export function isOmniDefinition(definition: {
  readonly isOmni?: boolean;
  readonly criticalSlots?: Readonly<
    Record<string, readonly (string | null)[] | undefined>
  >;
}): boolean {
  return (
    definition.isOmni ??
    Object.values(definition.criticalSlots ?? {}).some((slots) =>
      slots?.some(
        (slot) =>
          slot !== null && parseCriticalSlotToken(slot).isOmniPodMounted,
      ),
    )
  );
}

export function parseCriticalSlotToken(token: string): {
  readonly lookupToken: string;
  readonly isRearMounted: boolean;
  readonly isOmniPodMounted: boolean;
  readonly isArmored: boolean;
  readonly isTurretMounted: boolean;
  readonly parameters: ICriticalSlotTokenParameters;
} {
  const rearSuffix = / *[(](?:R|Rear)[)] *$/i;
  const podSuffix = /\s*\(OMNIPOD\)\s*$/i;
  let isOmniPodMounted = false;
  // MtfFile.java:952-956,1010-1021: armor, pod, Mek turret, then rear markers.
  const armoredSuffix = /\s*\(ARMORED\)\s*$/i;
  const unarmored = token.replace(armoredSuffix, '');
  let isTurretMounted = false;
  const mountName = unarmored
    .replace(podSuffix, () => {
      isOmniPodMounted = true;
      return '';
    })
    .replace(/\s*\(T\)\s*$/i, () => {
      isTurretMounted = true;
      return '';
    });
  // Java reads variable size before the pod flag (:1005-1013). Keep the
  // established lookup spelling while observing that same pre-size suffix.
  const sizeIndex = unarmored.toUpperCase().indexOf(':SIZE:');
  if (sizeIndex > 0)
    isOmniPodMounted = podSuffix.test(unarmored.slice(0, sizeIndex));
  // MtfFile.java:207-227,1005-1009,1151-1155 (48fcb2f64). Retain both
  // forms: Java may fall back to legacy size when the explicit size is zero.
  const sizeRaw = sizeIndex > 0 ? unarmored.slice(sizeIndex + 6) : undefined;
  const legacy = /\((\d+(?:\.\d+)?)\s*(ton|tons|m|kg)\)/i.exec(token);
  return {
    lookupToken: mountName.replace(rearSuffix, '').trim(),
    isRearMounted: rearSuffix.test(mountName),
    isOmniPodMounted,
    isArmored: armoredSuffix.test(token),
    isTurretMounted,
    parameters: {
      ...(sizeRaw !== undefined
        ? {
            size: {
              raw: sizeRaw,
              value: parseEquipmentSizeNumber(sizeRaw.trim()),
            },
          }
        : {}),
      ...(legacy
        ? {
            legacySize: {
              raw: legacy[0],
              value: Number(legacy[1]),
              unit: itemAt(legacy, 2).toLowerCase(),
            },
          }
        : {}),
    },
  };
}
