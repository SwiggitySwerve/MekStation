/**
 * Pure BLK source failed-equipment resolver.
 *
 * Accepts a parsed `IBlkDocument` directly and derives the verifier profile,
 * Java loader variant, read location blocks, slotless-equipment support, tech
 * base, prefix fallback, and WarShip orphan bay ammo check without callers
 * repeating table facts.
 *
 * Pinned MegaMek citations (48fcb2f64a1b3f2d575707ce5653dad64927b587):
 * - loaders/BLKFile.java:248-395 (loadEquipment), 404-482 (loadSlotlessEquipment), 670-742 (setTechLevel)
 * - loaders/BLKWarshipFile.java:413-427 (orphan bay ammo before first weapon in arc)
 * - loaders/BLKProtoMekFile.java:223-247 (no addFailedEquipment else-branch)
 * - verifier/TestProtoMek.java:265; verifier/TestInfantry.java:176-307
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { parseBlkLineList } from '@/services/conversion/BlkParserService.helpers';
import { isClanSourceChassis } from '@/services/units/handlers/unitHandlerShared';

import {
  getBlkLoadedLocations,
  resolveBlkLoaderFamily,
  stripBlkEquipmentLine,
  stripBlkSlotlessEquipmentLine,
  type BlkLoaderFamily,
  type IStrippedBlkEquipmentLine,
} from './failedEquipmentBlkSyntax';
import {
  resolveSourceEquipmentIdentity,
  type SourceLookupFamily,
} from './failedEquipmentLookup';
import {
  blkLoaderSupportsSlotlessEquipment,
  buildFailedEquipmentEvaluation,
  deriveBlkFailedEquipmentProfile,
  type IFailedEquipmentEvaluation,
} from './failedEquipmentPolicy';

export {
  stripBlkEquipmentLine,
  stripBlkSlotlessEquipmentLine,
  type BlkLoaderFamily,
  type IStrippedBlkEquipmentLine,
};

export interface IBlkFailedEquipmentOptions {
  readonly ignoreList?: readonly string[];
  /** Default `true` (`TestXMLOption.java:79-80`). */
  readonly showFailedEquip?: boolean;
  /**
   * Default `true`: replicates pinned `BLKProtoMekFile.java:216-247`, which has
   * no `else` branch calling `addFailedEquipment` on unknown located items
   * (`TestProtoMek.java:265` still checks `failedEquipment` when populated).
   * Set `false` for opt-in strict detection of unknown located ProtoMek items.
   */
  readonly respectProtoMekLoaderDrop?: boolean;
}

/** `BLKFile.java:691-694,720-722`: only these headers set `TechConstants.T_CLAN_TW`. */
function isClanTWTechLevel(typeHeader: string): boolean {
  const trimmed = typeHeader.trim();
  return (
    trimmed === 'Clan' ||
    trimmed === 'Clan Level 2' ||
    trimmed === 'Mixed (Clan Chassis)'
  );
}

function getLocationItems(
  equipmentByLocation: Readonly<Record<string, readonly string[]>>,
  locationName: string,
): readonly string[] | undefined {
  if (Object.prototype.hasOwnProperty.call(equipmentByLocation, locationName)) {
    return equipmentByLocation[locationName];
  }
  const target = locationName.toLowerCase();
  for (const [key, value] of Object.entries(equipmentByLocation)) {
    if (key.toLowerCase() === target) return value;
  }
  return undefined;
}

function lookupFamilyForBlk(family: BlkLoaderFamily): SourceLookupFamily {
  if (family === 'ba') return 'ba';
  if (family === 'protomek') return 'protomek';
  return 'blk-standard';
}

function usesEntityIsClanPrefix(family: BlkLoaderFamily): boolean {
  // BLKFile.java:260 (Tank/VTOL/Support inherit BLKFile.loadEquipment) uses t.isClan().
  // All overridden BLK*File loaders check t.getTechLevel() == TechConstants.T_CLAN_TW.
  return (
    family === 'tank' ||
    family === 'vtol' ||
    family === 'support-tank' ||
    family === 'large-support-tank'
  );
}

/**
 * Evaluate failed source equipment for a parsed `IBlkDocument`, deriving the
 * verifier profile, loader-specific location list, decorator rules, slotless
 * support, prefix fallback, and WarShip orphan bay ammo behavior directly from
 * the document.
 */
export function evaluateBlkFailedEquipment(
  document: IBlkDocument,
  options?: IBlkFailedEquipmentOptions,
): IFailedEquipmentEvaluation {
  const profile = deriveBlkFailedEquipmentProfile(document);
  const loaderFamily = resolveBlkLoaderFamily(document.unitType);
  if (
    profile === undefined ||
    loaderFamily === undefined ||
    loaderFamily === 'infantry'
  ) {
    return buildFailedEquipmentEvaluation(undefined, [], options);
  }

  const isClan = isClanSourceChassis(document.type);
  const isMixedTech = /\bmixed\b/i.test(document.type);
  const locatedPrefix: 'Clan ' | 'IS ' = usesEntityIsClanPrefix(loaderFamily)
    ? isClan
      ? 'Clan '
      : 'IS '
    : isClanTWTechLevel(document.type)
      ? 'Clan '
      : 'IS ';
  const slotlessPrefix: 'Clan ' | 'IS ' = isClan ? 'Clan ' : 'IS ';
  const lookupFamily = lookupFamilyForBlk(loaderFamily);

  const loaderFailed: string[] = [];
  const skipProtoUnknown =
    loaderFamily === 'protomek' && options?.respectProtoMekLoaderDrop !== false;

  if (!skipProtoUnknown) {
    const locations = getBlkLoadedLocations(document, loaderFamily, isClan);
    for (const locationName of locations) {
      const items = getLocationItems(
        document.equipmentByLocation,
        locationName,
      );
      if (!items || items.length === 0) continue;

      // BLKWarshipFile.java:321,376-427: bayMount resets per arc block.
      let warshipHasBay = false;

      for (const rawLine of items) {
        const stripped = stripBlkEquipmentLine(rawLine, loaderFamily);
        if (stripped.skip || !stripped.equipName.trim()) continue;

        const resolved = resolveSourceEquipmentIdentity(stripped.equipName, {
          family: lookupFamily,
          isClan,
          isMixedTech,
          fallbackPrefix: locatedPrefix,
          preferAmmo: stripped.hasAmmoCount,
        });

        if (!resolved) {
          loaderFailed.push(stripped.equipName);
          continue;
        }

        if (loaderFamily === 'warship') {
          if (resolved.kind === 'weapon') {
            warshipHasBay = true;
          } else if (resolved.kind === 'ammo' && !warshipHasBay) {
            loaderFailed.push(stripped.equipName);
          }
        }
      }
    }
  }

  if (blkLoaderSupportsSlotlessEquipment(document)) {
    const slotlessLines = parseBlkLineList(
      document.rawTags?.slotless_equipment,
    );
    if (slotlessLines) {
      for (const rawLine of slotlessLines) {
        const stripped = stripBlkSlotlessEquipmentLine(rawLine);
        if (stripped.skip || !stripped.equipName.trim()) continue;

        const resolved = resolveSourceEquipmentIdentity(stripped.equipName, {
          family: lookupFamily,
          isClan,
          isMixedTech,
          fallbackPrefix: slotlessPrefix,
          preferAmmo: stripped.hasAmmoCount,
        });
        if (!resolved) {
          loaderFailed.push(stripped.equipName);
        }
      }
    }
  }

  return buildFailedEquipmentEvaluation(profile, loaderFailed, options);
}

/**
 * Convenience wrapper returning only the unignored failed equipment names for a
 * parsed `IBlkDocument` (empty array for Infantry or when `showFailedEquip: false`).
 */
export function findFailedBlkEquipment(
  document: IBlkDocument,
  options?: IBlkFailedEquipmentOptions,
): readonly string[] {
  return evaluateBlkFailedEquipment(document, options).failedEquipment;
}
