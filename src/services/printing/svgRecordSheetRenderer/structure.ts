/**
 * Structure pip rendering utilities
 * @spec openspec/specs/record-sheet-export/spec.md
 */

import { hasBipedPipAsset } from '@/services/assets/bipedPipAssets';
import { getMmDataAssetService } from '@/services/assets/MmDataAssetService';
import { ServiceError } from '@/services/common/errors';
import { bipedOutlines } from '@/services/printing/ArmorPipLayout.contour';
import { IMechRecordSheetData, ILocationStructure } from '@/types/printing';
import { isSuperHeavy } from '@/utils/construction/constructionRules/tonnage';
import { logger } from '@/utils/logger';

import {
  drawBipedPips,
  insertPipPattern,
  type BipedPipMode,
} from './bipedPips';
import {
  SVG_NS,
  STRUCTURE_TEXT_IDS,
  PREMADE_PIP_TYPES,
  ELEMENT_IDS,
  BIPED_STRUCTURE_PIP_GROUP_IDS,
  QUAD_STRUCTURE_PIP_GROUP_IDS,
  TRIPOD_STRUCTURE_PIP_GROUP_IDS,
} from './constants';
import { layoutPipsInGroup } from './pipEngine';
import { setTextContent } from './template';

/**
 * Fill template with structure pips and text values
 * For biped: Loads the listed structure patterns and draws unlisted locations.
 * For non-biped: Generates pips dynamically using template bounding rects
 */
export async function fillStructurePips(
  svgDoc: Document,
  svgRoot: SVGSVGElement,
  structure: IMechRecordSheetData['structure'],
  tonnage: number,
  mechType?: string,
  mode: BipedPipMode = 'published',
): Promise<void> {
  // Fill text labels with structure point values
  structure.locations.forEach((loc) => {
    const textId = STRUCTURE_TEXT_IDS[loc.abbreviation];
    if (textId) {
      setTextContent(svgDoc, textId, `( ${loc.points} )`);
    }
  });

  // Check if this mech type uses pre-made pip files
  const usePremadePips = PREMADE_PIP_TYPES.includes(mechType || 'biped');

  if (usePremadePips) {
    // Biped: Load pre-made structure pip SVG files
    let structurePipsGroup: Element | null = svgDoc.getElementById(
      ELEMENT_IDS.CANON_STRUCTURE_PIPS,
    );

    if (!structurePipsGroup) {
      const templatePips = svgDoc.getElementById(ELEMENT_IDS.STRUCTURE_PIPS);
      if (templatePips) {
        templatePips.setAttribute('visibility', 'hidden');
      }

      const newGroup = svgDoc.createElementNS(SVG_NS, 'g');
      newGroup.setAttribute('id', 'structure-pips-loaded');
      newGroup.setAttribute(
        'transform',
        'matrix(0.971,0,0,0.971,-378.511,-376.966)',
      );
      svgRoot.appendChild(newGroup);
      structurePipsGroup = newGroup;
    }

    await fillBipedStructure(
      svgDoc,
      structurePipsGroup,
      structure.locations,
      tonnage,
      mode,
    );
  } else {
    // Non-biped (quad, tripod, etc.): Generate pips dynamically using template rects
    generateDynamicStructurePips(svgDoc, structure, mechType || 'quad');
  }
}

/**
 * A pre-drawn pattern and the template marks must never both be visible.
 * MegaMekLab 62bf19360382049e2e6a1e8f24e859e27bdc5878,
 * PrintMek.java:397-425,575-604,636-639.
 */
async function fillBipedStructure(
  doc: Document,
  parent: Element,
  locations: readonly ILocationStructure[],
  tonnage: number,
  mode: BipedPipMode,
): Promise<void> {
  const assets = getMmDataAssetService();
  for (const id of ['isPipsHD', 'isPipsHD_SH']) {
    const head = doc.getElementById(id);
    head?.setAttribute('visibility', 'hidden');
    if (mode === 'drawn') head?.replaceChildren();
  }
  await Promise.all(
    locations.map(async (location) => {
      const { abbreviation, points } = location;
      if (points <= 0) return;
      const path = assets.getStructurePipPath(tonnage, abbreviation);
      if (mode === 'published' && hasBipedPipAsset(path)) {
        await insertPipPattern(doc, parent, {
          kind: 'structure',
          id: `is_pips_${abbreviation}`,
          path,
          count: points,
        });
        doc
          .getElementById(BIPED_STRUCTURE_PIP_GROUP_IDS[abbreviation])
          ?.setAttribute('visibility', 'hidden');
      } else {
        generateStructurePipsForLocationFallback(
          doc,
          parent,
          location,
          isSuperHeavy(tonnage),
          mode,
        );
      }
    }),
  );
}

/** Retain the public helper, using the same region layout as all other diagrams. */
export function generateStructurePipsForLocationFallback(
  svgDoc: Document,
  _parentGroup: Element,
  location: ILocationStructure,
  superheavy = false,
  mode: BipedPipMode = 'published',
): void {
  const { abbreviation, points } = location;
  if (points <= 0) return;
  const region = BIPED_STRUCTURE_PIP_GROUP_IDS[abbreviation];
  if (!region)
    throw new Error(`Unsupported structure location: ${abbreviation}`);
  if (abbreviation !== 'HD') {
    drawBipedPips(svgDoc, 'structure', region, points);
    return;
  }

  // Both paper sizes embed separate normal and superheavy head groups.
  const headId = superheavy || points > 3 ? `${region}_SH` : region;
  const head = svgDoc.getElementById(headId);
  if (mode === 'drawn' && head) {
    drawHeadStructure(head, points);
    return;
  }
  const marks = head?.querySelectorAll('path');
  if (!head || marks?.length !== points) {
    throw new ServiceError(
      `Cannot draw ${points} head structure points on this sheet.`,
      'DIAGRAM_INVALID',
      { diagram: 'structure', groupId: headId, count: points },
    );
  }
  head.setAttribute('visibility', 'visible');
  for (const mark of marks) {
    // mm-data v0.3.1 A4 omits a class and one stroke. Repair only this document.
    mark.classList.add('pip', 'structure');
    if (
      !mark.hasAttribute('stroke') &&
      !/(?:^|;)\s*stroke\s*:/.test(mark.getAttribute('style') ?? '')
    )
      mark.setAttribute('stroke', '#000000');
  }
}

/**
 * Local drawing only. The base sheet has no guide rectangle for the head.
 * Center a square on the head outline and inset each edge by one sixth to
 * keep the writable rings out of its narrow neck on Letter and A4.
 * The existing layout engine chooses the rows and ring diameters.
 */
function drawHeadStructure(head: Element, count: number): void {
  const outline = bipedOutlines(head)[0];
  if (!outline || (count !== 3 && count !== 4)) {
    throw new ServiceError('Invalid head structure region', 'DIAGRAM_INVALID', {
      diagram: 'structure',
    });
  }
  const xs = outline.points.map((p) => p.x);
  const ys = outline.points.map((p) => p.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const width = Math.max(...xs) - left;
  const height = Math.max(...ys) - top;
  const side = (Math.min(width, height) * 2) / 3;
  const guide = head.ownerDocument.createElementNS(SVG_NS, 'rect');
  guide.setAttribute('x', String(left + (width - side) / 2));
  guide.setAttribute('y', String(top + (height - side) / 2));
  guide.setAttribute('width', String(side));
  guide.setAttribute('height', String(side));
  guide.setAttribute('fill', 'none');
  head.setAttribute('visibility', 'visible');
  head.replaceChildren(guide);
  try {
    drawBipedPips(head.ownerDocument, 'structure', head.id, count);
  } finally {
    guide.remove();
  }
}

/**
 * Generate structure pips for non-biped mechs (quad, tripod, LAM, quadvee)
 * Uses MegaMekLab's ArmorPipLayout algorithm for proper pip positioning
 */
function generateDynamicStructurePips(
  svgDoc: Document,
  structure: IMechRecordSheetData['structure'],
  mechType: string,
): void {
  // Get the structure pip group IDs based on mech type
  const pipGroupIds = getStructurePipGroupIdsForMechType(mechType);

  structure.locations.forEach((loc) => {
    // Find the group ID for this location
    const groupId = pipGroupIds[loc.abbreviation];
    if (!groupId) {
      logger.warn(
        `No structure pip group ID for location: ${loc.abbreviation}`,
      );
      return;
    }

    // Find the pip area element in the template
    const pipArea = svgDoc.getElementById(groupId);
    if (!pipArea) {
      logger.warn(`Structure pip area not found: ${groupId}`);
      return;
    }

    // Lay out pips within the bounding rects via the shared pip engine
    // (which delegates to ArmorPipLayout). Behaviour-preserving wrapper.
    if (loc.points > 0) {
      layoutPipsInGroup(svgDoc, pipArea, loc.points, {
        fill: '#FFFFFF',
        strokeWidth: 0.5,
        className: 'pip structure',
      });
    }
  });
}

/**
 * Get structure pip group IDs for a specific mech type
 */
function getStructurePipGroupIdsForMechType(
  mechType: string,
): Record<string, string> {
  switch (mechType) {
    case 'quad':
    case 'quadvee':
      return QUAD_STRUCTURE_PIP_GROUP_IDS;
    case 'tripod':
      return TRIPOD_STRUCTURE_PIP_GROUP_IDS;
    case 'biped':
    default:
      return BIPED_STRUCTURE_PIP_GROUP_IDS;
  }
}
