/**
 * Record Sheet Service
 *
 * Orchestrates record sheet generation, preview rendering, and PDF export.
 * Dispatches on `unit.type` / `data.unitType` to per-type extractors and
 * renderers for all six supported unit classes.
 */

import type { IPilotAbilityRef } from '@/types/pilot';

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import { ServiceError } from '@/services/core/errors';
import { assertPrintableArmor } from '@/services/printing/recordsheet/armorValueGuard';
import {
  extractHeader,
  extractMovement,
  extractArmor,
  extractStructure,
  extractEquipment,
  extractHeatSinks,
  extractCriticals,
} from '@/services/printing/recordsheet/dataExtractors';
import { extractAerospaceData } from '@/services/printing/recordsheet/dataExtractors.aerospace';
import { extractBattleArmorData } from '@/services/printing/recordsheet/dataExtractors.battleArmor';
import { extractCapitalData } from '@/services/printing/recordsheet/dataExtractors.capital';
import { extractInfantryData } from '@/services/printing/recordsheet/dataExtractors.infantry';
import { extractProtoMechData } from '@/services/printing/recordsheet/dataExtractors.protoMech';
import { extractVehicleData } from '@/services/printing/recordsheet/dataExtractors.vehicle';
import {
  dispatchTargetFromUnit,
  isRecordSheetDispatchTarget,
  type IRecordSheetDispatchTarget,
  type IRecordSheetUnitInput,
  type RecordSheetPrintableData,
  type ExtractRecordSheetData,
  type ExtractRecordSheetDataByType,
} from '@/services/printing/recordsheet/dispatchTarget';
import { getMechType } from '@/services/printing/recordsheet/mechTypeUtils';
import { buildSPASection } from '@/services/printing/recordsheet/spaSection';
import {
  IUnitConfig,
  type IRecordSheetQuirkSource,
} from '@/services/printing/recordsheet/types';
import { blankMechCrew, getMechCrewType } from '@/types/pilot/MechCrewSeats';
import {
  IRecordSheetData,
  IMechRecordSheetData,
  MechRecordSheetCrewSchema,
  INonMechRecordSheetData,
  PaperSize,
  PAPER_DIMENSIONS,
  PDF_DPI_MULTIPLIER,
  PREVIEW_DPI_MULTIPLIER,
  IPDFExportOptions,
} from '@/types/printing';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { composeUnitName } from '@/utils/unit/composeUnitName';

import type { BipedPipMode } from './svgRecordSheetRenderer/bipedPips';

import { recordSheetQuirkLines } from './recordSheetQuirks';
import { SVG_TEMPLATES, SVG_TEMPLATES_A4 } from './recordSheetTemplates';
import { SVGRecordSheetRenderer } from './svgRecordSheetRenderer';
import { renderToCanvasHighDPI } from './svgRecordSheetRenderer/canvas';
import { renderCapitalSheetPages } from './svgRecordSheetRenderer/capitalRenderer';
import { renderRecordSheetSVG } from './svgRecordSheetRenderer/renderer';
import {
  isTemplatedUnit,
  renderTemplated,
} from './svgRecordSheetRenderer/renderTemplated';
import { readSvgRootSize } from './svgRecordSheetRenderer/svgGeometry';

/** Payload mech types whose configuration has a native crew type. */
const NATIVE_CREW_CONFIGURATION: Readonly<
  Partial<Record<string, MechConfiguration>>
> = {
  tripod: MechConfiguration.TRIPOD,
  quadvee: MechConfiguration.QUADVEE,
};

export type { IUnitConfig };
export type { RecordSheetPrintableData } from '@/services/printing/recordsheet/dispatchTarget';

/**
 * Lazily import the `jsPDF` constructor.
 *
 * jsPDF is a heavyweight client bundle (~280 KB minified). Loading it eagerly
 * pulls it into the main app chunk even for users who never export a PDF.
 * Resolving it via `await import('jspdf')` lets Webpack split it into its own
 * async chunk that's only fetched on first PDF export.
 */
async function getJsPDFConstructor(): Promise<typeof import('jspdf').jsPDF> {
  const { jsPDF } = await import('jspdf');
  return jsPDF;
}

async function waitForPrintWindowReady(windowDoc: Document): Promise<void> {
  const fonts = (
    windowDoc as Document & { fonts?: { ready?: Promise<unknown> } }
  ).fonts;
  if (fonts && typeof fonts.ready?.then === 'function') {
    await fonts.ready;
  }

  const images = Array.from(windowDoc.images ?? []);
  await Promise.all(
    images.map((image) => {
      if (image.complete) {
        return Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        image.addEventListener('load', () => resolve(), { once: true });
        image.addEventListener('error', () => resolve(), { once: true });
      });
    }),
  );
}

function rootHasValidViewBox(svgRoot: Element): boolean {
  const value = svgRoot.getAttribute('viewBox');
  if (!value) {
    return false;
  }
  const parts = value
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  return (
    parts.length === 4 &&
    Number.isFinite(parts[0]) &&
    Number.isFinite(parts[1]) &&
    parts[2] > 0 &&
    parts[3] > 0
  );
}

/**
 * Inline print CSS sizes the root SVG to the selected paper. Without a root
 * viewBox, user units stay at 1:1 and the sheet does not scale. Add
 * `0 0 width height` only when missing; leave existing viewBoxes untouched
 * (including negative-margin mech origins).
 */
function ensurePrintSvgViewBox(svgString: string): string {
  if (typeof DOMParser === 'undefined') {
    return svgString;
  }
  const doc = new DOMParser().parseFromString(svgString, 'image/svg+xml');
  if (doc.querySelector('parsererror')) {
    return svgString;
  }
  const root = doc.documentElement;
  if (!root || root.localName.toLowerCase() !== 'svg') {
    return svgString;
  }
  if (rootHasValidViewBox(root)) {
    return svgString;
  }
  const size = readSvgRootSize(root);
  root.setAttribute('viewBox', `0 0 ${size.width} ${size.height}`);
  return new XMLSerializer().serializeToString(doc);
}

function buildPrintDocumentHtml(
  svgString: string | readonly string[],
  paperSize: PaperSize,
): string {
  const { width, height } = PAPER_DIMENSIONS[paperSize];
  const printSvg =
    typeof svgString === 'string'
      ? ensurePrintSvgViewBox(svgString)
      : svgString.map(ensurePrintSvgViewBox).join('');
  return `<!DOCTYPE html>
<html>
  <head>
    <title>Record Sheet</title>
    <style>
      @page { size: ${width}pt ${height}pt; margin: 0; }
      html, body {
        margin: 0;
        padding: 0;
        width: ${width}pt;
        height: ${height}pt;
      }
      body > svg { break-after: page; page-break-after: always; }
      body > svg:last-child { break-after: auto; page-break-after: auto; }
      body > svg,
      body > img {
        display: block;
        width: ${width}pt;
        height: ${height}pt;
      }
    </style>
  </head>
  <body>
    ${printSvg}
  </body>
</html>`;
}

/**
 * Common popup operations with optional browser capabilities. Electron's
 * `window.open` overload returns `BrowserWindowProxy`, which supplies close
 * and print but lacks document access and addEventListener.
 */
interface BrowserPrintWindow {
  readonly document?: Document;
  close(): void;
  print(): void;
  addEventListener?(
    type: 'afterprint',
    listener: EventListener,
    options?: boolean | AddEventListenerOptions,
  ): void;
}

function openBrowserPrintWindow(): BrowserPrintWindow {
  const popup = window.open('', '_blank');
  if (!popup)
    throw new ServiceError(
      'Could not open print window. Check popup blocker settings.',
      'PRINT_WINDOW_BLOCKED',
    );
  return popup;
}

/** The sheet data with the source's quirk lines, or unchanged without quirks. */
function withQuirks<T extends { readonly header: object }>(
  data: T,
  source: IRecordSheetQuirkSource,
): T {
  const quirks = recordSheetQuirkLines(source);
  return quirks.length ? { ...data, header: { ...data.header, quirks } } : data;
}

/**
 * Record Sheet Service class
 *
 * All public methods accept the discriminated-union `IRecordSheetData` so
 * callers work with the narrowed type they already have. Methods that
 * previously accepted `IMechRecordSheetData` retain that overload for
 * backward compatibility.
 */
export class RecordSheetService {
  constructor(private readonly bipedPipMode: BipedPipMode = 'published') {}

  extractCapitalData = (
    definition: Parameters<typeof extractCapitalData>[0],
  ): ReturnType<typeof extractCapitalData> =>
    withQuirks(
      extractCapitalData(definition),
      definition as IRecordSheetQuirkSource,
    );
  // ── Data extraction ──────────────────────────────────────────────────────

  /**
   * Extract record sheet data for any supported unit type.
   *
   * Legacy mech callers without a type hint continue to get the mech payload.
   * New callers can pass either `{ type: 'vehicle' }` style unit configs or an
   * explicit `IRecordSheetDispatchTarget`.
   */
  extractData: ExtractRecordSheetData = ((
    targetOrUnit: IRecordSheetDispatchTarget | IRecordSheetUnitInput,
    pilotAbilities?: readonly IPilotAbilityRef[],
  ): IRecordSheetData => {
    const target = isRecordSheetDispatchTarget(targetOrUnit)
      ? targetOrUnit
      : dispatchTargetFromUnit(targetOrUnit);

    return withQuirks(this.extractSheet(target, pilotAbilities), target.unit);
  }) as ExtractRecordSheetData;

  /** The family extractor for one dispatch target, before quirks are added. */
  private extractSheet(
    target: IRecordSheetDispatchTarget,
    pilotAbilities?: readonly IPilotAbilityRef[],
  ): IRecordSheetData {
    const spaBlock = pilotAbilities
      ? buildSPASection(pilotAbilities)
      : { entries: [], hasContent: false };
    const specialAbilities = spaBlock.hasContent ? spaBlock.entries : undefined;

    switch (target.kind) {
      case 'mech':
        return this.extractMechData(target.unit, pilotAbilities);
      case 'vehicle':
        return extractVehicleData(target.unit, specialAbilities);
      case 'aerospace':
        return extractAerospaceData(target.unit, specialAbilities);
      case 'battlearmor':
        return extractBattleArmorData(target.unit, specialAbilities);
      case 'infantry':
        return extractInfantryData(target.unit, specialAbilities);
      case 'protomech':
        return extractProtoMechData(target.unit, specialAbilities);
      default: {
        return this.assertUnsupportedTarget(target);
      }
    }
  }

  /**
   * Backward-compatible alias retained for callers introduced during early
   * Wave 2 scaffolding. Prefer `extractData`.
   */
  extractDataByType: ExtractRecordSheetDataByType = ((
    targetOrUnit: IRecordSheetDispatchTarget | IRecordSheetUnitInput,
    pilotAbilities?: readonly IPilotAbilityRef[],
  ): IRecordSheetData => {
    return this.extractData(targetOrUnit, pilotAbilities);
  }) as ExtractRecordSheetDataByType;

  private assertUnsupportedTarget(target: never): never {
    throw new Error(`Unhandled record sheet target: ${String(target)}`);
  }

  /**
   * Extract mech-specific record sheet data.
   */
  private extractMechData(
    unit: IUnitConfig,
    pilotAbilities?: readonly IPilotAbilityRef[],
  ): IMechRecordSheetData {
    const spaBlock = pilotAbilities
      ? buildSPASection(pilotAbilities)
      : { entries: [], hasContent: false };

    const mechType = getMechType(unit.configuration);
    // One native default: a Tripod and a QuadVee always have their crew type
    // (TripodMek.java:115-117, QuadVee.java:164-166), so without an explicit
    // roster they extract it with every seat unassigned.
    const nativeCrewType = getMechCrewType(
      NATIVE_CREW_CONFIGURATION[mechType] ?? MechConfiguration.BIPED,
      unit.tonnage,
    );
    const crew =
      unit.crew === undefined
        ? nativeCrewType && blankMechCrew(nativeCrewType)
        : MechRecordSheetCrewSchema.parse(unit.crew);

    return {
      unitType: 'mech',
      header: {
        ...extractHeader(unit),
        engineDescription: `${unit.engine.rating} ${unit.engine.type}`,
      },
      movement: extractMovement(unit),
      armor: extractArmor(unit),
      structure: extractStructure(unit),
      equipment: extractEquipment(unit),
      heatSinks: extractHeatSinks(unit),
      criticals: extractCriticals(unit),
      pilot: undefined,
      ...(crew === undefined ? {} : { crew }),
      specialAbilities: spaBlock.hasContent ? spaBlock.entries : undefined,
      mechType,
    };
  }

  // ── Rendering ────────────────────────────────────────────────────────────

  /**
   * Render a preview of any unit type to a canvas from the shared SVG.
   */
  renderPreview = async (
    canvas: HTMLCanvasElement,
    data: RecordSheetPrintableData,
    paperSize: PaperSize = PaperSize.LETTER,
  ): Promise<void> => {
    const svgString = await this.getSVGString(data, paperSize);
    await renderToCanvasHighDPI(
      svgString,
      canvas,
      PREVIEW_DPI_MULTIPLIER,
      paperSize,
    );
  };

  /**
   * Return the SVG string for any unit type.
   *
   * Mechs go through the MegaMek template pipeline; others use the per-type
   * string renderers.
   */
  getSVGPages = async (
    data: RecordSheetPrintableData,
    paperSize: PaperSize = PaperSize.LETTER,
  ): Promise<string[]> => {
    if (data.unitType !== 'capital')
      return [await this.getSVGString(data, paperSize)];
    assertPrintableArmor(data);
    return renderCapitalSheetPages(data, paperSize);
  };

  getSVGString = async (
    data: RecordSheetPrintableData,
    paperSize: PaperSize = PaperSize.LETTER,
  ): Promise<string> => {
    if (data.unitType === 'capital')
      return (await this.getSVGPages(data, paperSize))[0];
    assertPrintableArmor(data);
    if (data.unitType === 'mech') {
      return this.getMechSVGString(data, paperSize);
    }
    return this.buildNonMechSVG(data, paperSize);
  };

  /**
   * Export to PDF and trigger a browser download.
   *
   * Rasterizes the shared SVG at bounded 4x and embeds a lossless PNG.
   */
  exportPDF = async (
    data: RecordSheetPrintableData,
    options: IPDFExportOptions = {
      paperSize: PaperSize.LETTER,
      includePilotData: false,
    },
  ): Promise<void> => {
    const { paperSize, filename } = options;
    const { width, height } = PAPER_DIMENSIONS[paperSize];
    const canvas = document.createElement('canvas');
    const pages = await this.getSVGPages(data, paperSize);
    const PDF = await getJsPDFConstructor();
    const pdf = new PDF({
      orientation: 'portrait',
      unit: 'pt',
      format: paperSize === PaperSize.A4 ? 'a4' : 'letter',
    });
    for (const [index, svg] of pages.entries()) {
      await renderToCanvasHighDPI(svg, canvas, PDF_DPI_MULTIPLIER, paperSize);
      if (index) pdf.addPage();
      pdf.addImage(
        canvas.toDataURL('image/png'),
        'PNG',
        0,
        0,
        width,
        height,
        undefined,
        'FAST',
      );
    }

    const pdfFilename =
      filename ||
      `${composeUnitName(data.header.chassis, data.header.model)}.pdf`.replace(
        /\s+/g,
        '-',
      );
    pdf.save(pdfFilename);
  };

  // ── Internal SVG builders ────────────────────────────────────────────────

  private async getMechSVGString(
    data: IMechRecordSheetData,
    paperSize: PaperSize,
  ): Promise<string> {
    const templates =
      paperSize === PaperSize.A4 ? SVG_TEMPLATES_A4 : SVG_TEMPLATES;
    const templatePath = templates[data.mechType] || templates.biped;

    const renderer = new SVGRecordSheetRenderer(this.bipedPipMode);
    await renderer.loadTemplate(templatePath, paperSize);
    renderer.fillTemplate(data);
    await renderer.fillArmorPips(
      data.armor,
      data.mechType,
      data.header.tonnage,
    );
    await renderer.fillStructurePips(
      data.structure,
      data.header.tonnage,
      data.mechType,
    );
    return renderer.getSVGString();
  }

  /**
   * Build an SVG string for any non-mech unit type.
   *
   * Every customizer-editable non-mech family — vehicle / aerospace /
   * protomech (Wave 1) and infantry / battle armor (Wave 2) — renders
   * through the canonical mm-data template path (`renderTemplated`),
   * which falls back to the family skeleton renderer on any failure.
   * `renderRecordSheetSVG` remains the skeleton-only path used by the
   * fallback and by any unit type not yet templated.
   */
  private async buildNonMechSVG(
    data: INonMechRecordSheetData,
    paperSize: PaperSize,
  ): Promise<string> {
    if (isTemplatedUnit(data)) {
      return renderTemplated(data, paperSize);
    }
    return renderRecordSheetSVG(data);
  }

  // ── Print helpers ────────────────────────────────────────────────────────

  /**
   * Print a record sheet from the shared SVG at the selected paper size.
   * Opens the popup synchronously before the first await so popup blockers
   * do not discard a window reserved after rasterization.
   */
  printRecordSheet = async (
    data: RecordSheetPrintableData,
    paperSize: PaperSize,
  ): Promise<void> => {
    const printWindow = openBrowserPrintWindow();

    const windowDoc = printWindow.document;
    if (!windowDoc) {
      printWindow.close();
      throw new Error('Print window does not have document access');
    }

    let closed = false;
    const closeOwned = (): void => {
      if (closed) {
        return;
      }
      closed = true;
      printWindow.close();
    };

    try {
      const pages = await this.getSVGPages(data, paperSize);
      if (typeof windowDoc.open === 'function') {
        windowDoc.open();
      }
      windowDoc.write(buildPrintDocumentHtml(pages, paperSize));
      windowDoc.close();
      await waitForPrintWindowReady(windowDoc);

      if (typeof printWindow.addEventListener !== 'function') {
        throw new Error('Print window does not support afterprint events');
      }
      printWindow.addEventListener('afterprint', closeOwned, { once: true });
      printWindow.print();
    } catch (error) {
      closeOwned();
      throw error;
    }
  };

  /**
   * Print record sheet using browser print dialog from an existing canvas.
   */
  print = (canvas: HTMLCanvasElement): void => {
    const dataUrl = canvas.toDataURL('image/png');

    const printWindow = openBrowserPrintWindow();

    const windowDoc = (printWindow as { document?: Document }).document;
    if (!windowDoc) {
      throw new Error('Print window does not have document access');
    }

    windowDoc.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Record Sheet</title>
          <style>
            @page { margin: 0; }
            body { margin: 0; display: flex; justify-content: center; }
            img { max-width: 100%; height: auto; }
            @media print {
              body { margin: 0; }
              img { max-width: 100%; max-height: 100vh; }
            }
          </style>
        </head>
        <body>
          <img src="${dataUrl}" onload="window.print(); window.close();" />
        </body>
      </html>
    `);
    windowDoc.close();
  };
}

const recordSheetServiceFactory: SingletonFactory<RecordSheetService> =
  createSingleton((): RecordSheetService => new RecordSheetService());

export function getRecordSheetService(): RecordSheetService {
  return recordSheetServiceFactory.get();
}
