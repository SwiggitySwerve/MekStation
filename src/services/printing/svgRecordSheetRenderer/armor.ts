/**
 * Armor pip rendering utilities
 * @spec openspec/specs/record-sheet-export/spec.md
 */

import { hasBipedPipAsset } from '@/services/assets/bipedPipAssets';
import { getMmDataAssetService } from '@/services/assets/MmDataAssetService';
import { IMechRecordSheetData } from '@/types/printing';
import { isSuperHeavy } from '@/utils/construction/constructionRules/tonnage';
import { logger } from '@/utils/logger';

import {
  drawBipedPips,
  insertPipPattern,
  type BipedPipMode,
} from './bipedPips';
import {
  SVG_NS,
  ARMOR_TEXT_IDS,
  LOCATION_TO_PIP_NAME,
  REAR_LOCATIONS,
  PREMADE_PIP_TYPES,
  ELEMENT_IDS,
  BIPED_PIP_GROUP_IDS,
  QUAD_PIP_GROUP_IDS,
  TRIPOD_PIP_GROUP_IDS,
} from './constants';
import { layoutPipsInGroup } from './pipEngine';
import { setTextContent } from './template';

/**
 * Fill template with armor pips and text values (async - fetches pip SVGs)
 */
export async function fillArmorPips(
  svgDoc: Document,
  svgRoot: SVGSVGElement,
  armor: IMechRecordSheetData['armor'],
  mechType?: string,
  tonnage?: number,
  mode: BipedPipMode = 'published',
): Promise<void> {
  // Fill armor text labels with armor point values
  armor.locations.forEach((loc) => {
    // Front armor
    const textId = ARMOR_TEXT_IDS[loc.abbreviation];
    if (textId) {
      setTextContent(svgDoc, textId, `( ${loc.current} )`);
    }

    // Rear armor for torso locations
    if (loc.rear !== undefined && loc.rear > 0) {
      const rearTextId = ARMOR_TEXT_IDS[`${loc.abbreviation}R`];
      if (rearTextId) {
        setTextContent(svgDoc, rearTextId, `( ${loc.rear} )`);
      }
    }
  });

  // Check if this mech type uses pre-made pip files
  const usePremadePips = PREMADE_PIP_TYPES.includes(mechType || 'biped');

  if (usePremadePips) {
    const superheavy = tonnage !== undefined && isSuperHeavy(tonnage);
    let armorPipsGroup = svgDoc.getElementById(ELEMENT_IDS.CANON_ARMOR_PIPS);

    if (!armorPipsGroup) {
      armorPipsGroup = svgDoc.getElementById(ELEMENT_IDS.ARMOR_PIPS);
    }
    if (!armorPipsGroup) {
      logger.warn(
        'Could not find canonArmorPips or armorPips group in template',
      );
      const rootGroup = svgDoc.createElementNS(SVG_NS, 'g');
      rootGroup.setAttribute('id', 'armor-pips-generated');
      rootGroup.setAttribute(
        'transform',
        'matrix(0.975,0,0,0.975,-390.621,-44.241)',
      );
      svgRoot.appendChild(rootGroup);
      await fillBipedArmor(svgDoc, rootGroup, armor, superheavy, mode);
      return;
    }

    await fillBipedArmor(svgDoc, armorPipsGroup, armor, superheavy, mode);
  } else {
    // Non-biped (quad, tripod, etc.): Generate pips dynamically using template rects
    await generateDynamicArmorPips(svgDoc, armor, mechType || 'quad');
  }
}

/** Decide independently for each facing. Superheavies use a consistent generated pattern.
 * MegaMekLab 62bf19360382049e2e6a1e8f24e859e27bdc5878, PrintMek.java:544-562,615-631.
 */
async function fillBipedArmor(
  doc: Document,
  parent: Element,
  armor: IMechRecordSheetData['armor'],
  superheavy: boolean,
  mode: BipedPipMode,
): Promise<void> {
  const assets = getMmDataAssetService();
  async function facing(
    code: string,
    count: number,
    rear: boolean,
  ): Promise<void> {
    if (count <= 0) return;
    const name = LOCATION_TO_PIP_NAME[code];
    const area = BIPED_PIP_GROUP_IDS[rear ? `${code}R` : code];
    if (!name || !area) throw new Error(`Unsupported armor location: ${code}`);
    const path = assets.getArmorPipPath(code, count, rear);
    if (mode === 'published' && !superheavy && hasBipedPipAsset(path)) {
      await insertPipPattern(doc, parent, {
        kind: 'armor',
        id: `pips_${name}${rear ? '_R' : ''}`,
        path,
        count,
      });
    } else {
      const group = superheavy && code === 'HD' ? `${area}_SH` : area;
      drawBipedPips(doc, 'armor', group, count, rear);
    }
  }
  await Promise.all(
    armor.locations.map(async ({ abbreviation, current, rear }) => {
      await facing(abbreviation, current, false);
      if (rear && REAR_LOCATIONS.includes(abbreviation)) {
        await facing(abbreviation, rear, true);
      }
    }),
  );
}

/**
 * Generate dynamic armor pips for non-biped mechs (quad, tripod, LAM, quadvee)
 * Uses MegaMekLab's ArmorPipLayout algorithm for proper pip positioning
 */
async function generateDynamicArmorPips(
  svgDoc: Document,
  armor: IMechRecordSheetData['armor'],
  mechType: string,
): Promise<void> {
  // Get the pip group IDs based on mech type
  const pipGroupIds = getPipGroupIdsForMechType(mechType);

  armor.locations.forEach((loc) => {
    // Find the group ID for this location
    const groupId = pipGroupIds[loc.abbreviation];
    if (!groupId) {
      logger.warn(`No pip group ID for location: ${loc.abbreviation}`);
      return;
    }

    // Find the pip area element in the template
    const pipArea = svgDoc.getElementById(groupId);
    if (!pipArea) {
      logger.warn(`Pip area not found: ${groupId}`);
      return;
    }

    // Lay out pips within the bounding rects via the shared pip engine
    // (which delegates to ArmorPipLayout). The mech path is unchanged —
    // the engine is a transparent wrapper over the proven layout.
    if (loc.current > 0) {
      layoutPipsInGroup(svgDoc, pipArea, loc.current, {
        fill: '#FFFFFF',
        strokeWidth: 0.5,
        className: 'pip armor',
      });
    }
  });

  // Handle rear armor
  armor.locations.forEach((loc) => {
    if (
      loc.rear !== undefined &&
      loc.rear > 0 &&
      REAR_LOCATIONS.includes(loc.abbreviation)
    ) {
      const rearGroupId = pipGroupIds[`${loc.abbreviation}R`];
      if (rearGroupId) {
        const pipArea = svgDoc.getElementById(rearGroupId);
        if (pipArea && loc.rear > 0) {
          layoutPipsInGroup(svgDoc, pipArea, loc.rear, {
            fill: '#FFFFFF',
            strokeWidth: 0.5,
            className: 'pip armor rear',
          });
        }
      }
    }
  });
}

/**
 * Get pip group IDs for a specific mech type
 */
function getPipGroupIdsForMechType(mechType: string): Record<string, string> {
  switch (mechType) {
    case 'quad':
    // The QuadVee template carries the quad group IDs (armorPipsFLL, ...).
    case 'quadvee':
      return QUAD_PIP_GROUP_IDS;
    case 'tripod':
      return TRIPOD_PIP_GROUP_IDS;
    case 'biped':
    default:
      return BIPED_PIP_GROUP_IDS;
  }
}
