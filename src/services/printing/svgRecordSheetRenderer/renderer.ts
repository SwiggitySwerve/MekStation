/**
 * SVG Record Sheet Renderer
 *
 * Renders record sheets using MegaMek SVG templates.
 * Fills in template placeholders with unit data and loads armor/structure pips.
 */

import {
  IMechRecordSheetData,
  INonMechRecordSheetData,
  PaperSize,
  PREVIEW_DPI_MULTIPLIER,
} from '@/types/printing';
import { composeUnitName } from '@/utils/unit/composeUnitName';

import type { BipedPipMode } from './bipedPips';

import { renderAerospaceSVG } from './aerospaceRenderer';
import { fillArmorPips } from './armor';
import { renderBattleArmorSVG } from './battleArmorRenderer';
import { formatSheetBattleValue } from './battleValueText';
import { ELEMENT_IDS } from './constants';
import { renderCriticalSlots } from './criticals';
import { renderEquipmentTable } from './equipment';
import { renderInfantrySVG } from './infantryRenderer';
import { renderNativeMechCrew } from './nativeMechCrew';
import { renderNativeMechSPASection } from './nativeMechSPA';
import { renderProtoMechSVG } from './protoMechRenderer';
import { writeMechQuirks } from './quirks';
import { renderSPASection } from './spaSection';
import { fillStructurePips } from './structure';
import { hideSecondCrewPanel, fixCopyrightYear } from './template';
import { TemplateRecordSheetRenderer } from './templateRecordSheetRenderer';
import { renderVehicleSVG } from './vehicleRenderer';

export function renderRecordSheetSVG(data: INonMechRecordSheetData): string {
  switch (data.unitType) {
    case 'vehicle':
      return renderVehicleSVG(data);
    case 'aerospace':
      return renderAerospaceSVG(data);
    case 'battlearmor':
      return renderBattleArmorSVG(data);
    case 'infantry':
      return renderInfantrySVG(data);
    case 'protomech':
      return renderProtoMechSVG(data);
    default:
      return assertNeverRecordSheetVariant(data);
  }
}

function assertNeverRecordSheetVariant(data: never): never {
  throw new Error(`Unhandled record sheet unit type: ${String(data)}`);
}

/**
 * Mech record-sheet renderer.
 *
 * A thin consumer of the shared `TemplateRecordSheetRenderer`: the
 * canonical-template handling (asset load, DOM parse, text injection,
 * serialization, canvas rasterization) lives in the shared core, and
 * this class owns only the mech-specific binding logic (header field
 * mapping, equipment / critical-slot tables, mech armor / structure
 * pips). The refactor is behaviour-preserving — the existing mech
 * `SVGRecordSheetRenderer` tests pin the public surface.
 */
export class SVGRecordSheetRenderer {
  private readonly core = new TemplateRecordSheetRenderer();

  constructor(private readonly bipedPipMode: BipedPipMode = 'published') {}

  loadTemplate = async (
    templatePath: string,
    paperSize: PaperSize = PaperSize.LETTER,
  ): Promise<void> => {
    await this.core.loadTemplate(templatePath, paperSize, 'center');
    await this.core.awaitFontsReady();
  };

  fillTemplate = (data: IMechRecordSheetData): void => {
    // `core.document` throws 'Template not loaded' when no template is
    // loaded — preserves the prior guard behaviour.
    const svgDoc = this.core.document;

    this.core.applyBindings({
      [ELEMENT_IDS.TYPE]: composeUnitName(
        data.header.chassis,
        data.header.model,
      ),
      [ELEMENT_IDS.TONNAGE]: String(data.header.tonnage),
      [ELEMENT_IDS.TECH_BASE]: data.header.techBase,
      [ELEMENT_IDS.RULES_LEVEL]: data.header.rulesLevel,
      [ELEMENT_IDS.ROLE]: data.header.role ?? '',
      [ELEMENT_IDS.ENGINE_TYPE]: data.header.engineDescription ?? '',
      [ELEMENT_IDS.WALK_MP]: String(data.movement.walkMP),
      [ELEMENT_IDS.RUN_MP]: String(data.movement.runMP),
      [ELEMENT_IDS.JUMP_MP]: String(data.movement.jumpMP),
      [ELEMENT_IDS.BV]: formatSheetBattleValue(data.header.battleValue),
      [ELEMENT_IDS.ARMOR_TYPE]: data.armor.type,
      [ELEMENT_IDS.STRUCTURE_TYPE]: data.structure.type,
      [ELEMENT_IDS.HEAT_SINK_TYPE]: data.heatSinks.type,
      [ELEMENT_IDS.HEAT_SINK_COUNT]: `${data.heatSinks.count}`,
      [ELEMENT_IDS.PILOT_NAME]: '',
      [ELEMENT_IDS.GUNNERY_SKILL]: '',
      [ELEMENT_IDS.PILOTING_SKILL]: '',
    });

    fixCopyrightYear(svgDoc);
    const nativeCrew =
      (data.mechType === 'tripod' &&
        (data.crew?.crewType === 'TRIPOD' ||
          data.crew?.crewType === 'SUPERHEAVY_TRIPOD')) ||
      (data.mechType === 'quadvee' && data.crew?.crewType === 'QUADVEE') ||
      ((data.mechType === 'biped' || data.mechType === 'quad') &&
        (data.crew?.crewType === 'DUAL' ||
          data.crew?.crewType === 'COMMAND_CONSOLE'))
        ? data.crew
        : undefined;
    if (nativeCrew) {
      this.core.mount();
      try {
        renderNativeMechCrew(this.core.root, nativeCrew);
      } finally {
        this.core.unmount();
      }
    } else {
      hideSecondCrewPanel(svgDoc);
    }

    renderEquipmentTable(svgDoc, data.equipment);
    renderCriticalSlots(svgDoc, data.criticals);

    this.fillSpecialAbilities(data, nativeCrew);
    // After the abilities: the quirks start below a list that runs long.
    writeMechQuirks(svgDoc, nativeCrew?.slots.length ?? 1, data.header.quirks);
  };

  /** Write the Special Abilities block, where this mech type's sheet has it. */
  private fillSpecialAbilities(
    data: IMechRecordSheetData,
    nativeCrew: IMechRecordSheetData['crew'],
  ): void {
    const svgDoc = this.core.document;
    // Phase 5 Wave 3 — render the Special Abilities block when present.
    // Helper skips when there are no resolvable entries.
    if (data.specialAbilities && data.specialAbilities.length > 0) {
      const block = { entries: data.specialAbilities, hasContent: true };
      if (nativeCrew) {
        // PrintEntity:495-550 deliberately overdraws one global list per seat.
        for (const slot of nativeCrew.slots) {
          renderNativeMechSPASection(
            svgDoc,
            block,
            `spas${nativeCrew.slots.length - 1}`,
            `specialAbilitiesBlock${slot.slotIndex}`,
          );
        }
        return;
      }
      const renderAbilities =
        data.mechType === 'biped' ||
        data.mechType === 'quad' ||
        data.mechType === 'lam'
          ? renderNativeMechSPASection
          : renderSPASection;
      renderAbilities(svgDoc, block);
    }
  }

  fillArmorPips = async (
    armor: IMechRecordSheetData['armor'],
    mechType?: string,
    tonnage?: number,
  ): Promise<void> => {
    await fillArmorPips(
      this.core.document,
      this.core.root,
      armor,
      mechType,
      tonnage,
      this.bipedPipMode,
    );
  };

  fillStructurePips = async (
    structure: IMechRecordSheetData['structure'],
    tonnage: number,
    mechType?: string,
  ): Promise<void> => {
    await fillStructurePips(
      this.core.document,
      this.core.root,
      structure,
      tonnage,
      mechType,
      this.bipedPipMode,
    );
  };

  getSVGString = (): string => {
    return this.core.getSVGString();
  };

  renderToCanvas = async (
    canvas: HTMLCanvasElement,
    paperSize: PaperSize = PaperSize.LETTER,
  ): Promise<void> => {
    await this.renderToCanvasHighDPI(canvas, PREVIEW_DPI_MULTIPLIER, paperSize);
  };

  renderToCanvasHighDPI = async (
    canvas: HTMLCanvasElement,
    dpiMultiplier: number,
    paperSize: PaperSize = PaperSize.LETTER,
  ): Promise<void> => {
    await this.core.renderToCanvas(canvas, dpiMultiplier, paperSize);
  };
}
