/**
 * Tests for structure.ts - Structure Pip Rendering Utilities
 *
 * @spec openspec/specs/record-sheet-export/spec.md
 *
 * Tests the structure pip rendering functions which handle loading pre-made
 * structure pip SVGs for bipeds and generating dynamic pips for non-biped mechs.
 */

import { getMmDataAssetService } from '@/services/assets/MmDataAssetService';
import {
  STRUCTURE_TEXT_IDS,
  BIPED_STRUCTURE_PIP_GROUP_IDS,
  QUAD_STRUCTURE_PIP_GROUP_IDS,
  TRIPOD_STRUCTURE_PIP_GROUP_IDS,
  PREMADE_PIP_TYPES,
  SVG_NS,
} from '@/services/printing/svgRecordSheetRenderer/constants';
import {
  fillStructurePips,
  generateStructurePipsForLocationFallback,
} from '@/services/printing/svgRecordSheetRenderer/structure';
import { IMechRecordSheetData } from '@/types/printing';
import { logger } from '@/utils/logger';

jest.mock('@/utils/logger', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

// Mock the ArmorPipLayout module
jest.mock('@/services/printing/ArmorPipLayout', () => ({
  ArmorPipLayout: {
    addPips: jest.fn(),
  },
}));

// Mock the template module
jest.mock('@/services/printing/svgRecordSheetRenderer/template', () => ({
  setTextContent: jest.fn(),
}));

import { ArmorPipLayout } from '@/services/printing/ArmorPipLayout';
import { setTextContent } from '@/services/printing/svgRecordSheetRenderer/template';

// =============================================================================
// Test Helpers
// =============================================================================

/**
 * Gets the SVG root element from a document.
 * In test context with DOMParser creating SVG documents, the documentElement
 * is always an SVGSVGElement. The double assertion is necessary because
 * TypeScript's DOM types don't capture this relationship.
 */
function getSvgRoot(doc: Document): SVGSVGElement {
  return doc.documentElement as unknown as SVGSVGElement;
}

/**
 * Creates a minimal SVG document for testing
 * @param additionalElements - Additional SVG elements to include
 * @param includeDefaultGroups - Whether to include default structurePips/canonStructurePips groups
 */
const createMockSVGDocument = (
  additionalElements: string = '',
  includeDefaultGroups: boolean = false,
): Document => {
  const parser = new DOMParser();
  const defaultGroups = includeDefaultGroups
    ? '<g id="structurePips"></g><g id="canonStructurePips"></g>'
    : '';
  const doc = parser.parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500">
      ${defaultGroups}
      ${additionalElements}
    </svg>`,
    'image/svg+xml',
  );
  return doc;
};

/**
 * Creates mock SVG response for fetch
 */
const createMockSVGResponse = (
  content: string,
  ok: boolean = true,
): Promise<Response> => {
  return Promise.resolve({
    ok,
    text: () => Promise.resolve(content),
  } as Response);
};

/**
 * Creates mock structure data for testing
 */
const createMockStructure = (
  locations: Array<{ abbreviation: string; points: number }>,
): IMechRecordSheetData['structure'] => ({
  type: 'Standard',
  totalPoints: locations.reduce((sum, loc) => sum + loc.points, 0),
  locations: locations.map(({ abbreviation, points }) => ({
    location: abbreviation, // simplified for tests
    abbreviation,
    points,
  })),
});

/**
 * Creates standard biped structure data
 */
const createBipedStructure = (
  tonnage: number = 50,
): IMechRecordSheetData['structure'] => {
  // Standard IS points vary by tonnage, using simplified values for tests
  const isPoints: Record<string, number> = {
    HD: 3,
    CT: Math.floor(tonnage / 2),
    LT: Math.floor(tonnage / 3),
    RT: Math.floor(tonnage / 3),
    LA: Math.floor(tonnage / 5),
    RA: Math.floor(tonnage / 5),
    LL: Math.floor(tonnage / 3),
    RL: Math.floor(tonnage / 3),
  };

  return createMockStructure(
    Object.entries(isPoints).map(([abbreviation, points]) => ({
      abbreviation,
      points,
    })),
  );
};

/**
 * Creates quad mech structure data
 */
const createQuadStructure = (): IMechRecordSheetData['structure'] => {
  return createMockStructure([
    { abbreviation: 'HD', points: 3 },
    { abbreviation: 'CT', points: 25 },
    { abbreviation: 'LT', points: 17 },
    { abbreviation: 'RT', points: 17 },
    { abbreviation: 'FLL', points: 17 },
    { abbreviation: 'FRL', points: 17 },
    { abbreviation: 'RLL', points: 17 },
    { abbreviation: 'RRL', points: 17 },
  ]);
};

/**
 * Creates a mock pip SVG file content
 */
function structureResponse(structure: IMechRecordSheetData['structure']) {
  return (url: string) => {
    const location = structure.locations.find((loc) =>
      url.endsWith(`_${loc.abbreviation}.svg`),
    );
    if (!location) throw new Error(`Unexpected structure request: ${url}`);
    return createMockSVGResponse(createMockPipSVG(location.points));
  };
}

const createMockPipSVG = (pipCount: number): string => {
  const paths = Array.from(
    { length: pipCount },
    (_, i) => `<path id="pip${i}" d="M0,0 L10,0" fill="none" stroke="#000"/>`,
  ).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg">${paths}</svg>`;
};

// =============================================================================
// Tests
// =============================================================================

describe('structure.ts', () => {
  let mockFetch: jest.Mock;
  const consoleWarnSpy = logger.warn as jest.Mock;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockFetch = jest.fn().mockResolvedValue({ ok: false, status: 404 });
    global.fetch = mockFetch;
    const assets = getMmDataAssetService();
    assets.clearCache();
    await assets.loadConfig();
    mockFetch.mockReset();
  });

  describe('fillStructurePips', () => {
    describe('Text Label Updates', () => {
      it('should call setTextContent for each location with structure text ID', async () => {
        const svgDoc = createMockSVGDocument();
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createBipedStructure(50);

        // Mock fetch to return valid pip SVGs
        mockFetch.mockImplementation(structureResponse(structure));

        await fillStructurePips(svgDoc, svgRoot, structure, 50, 'biped');

        // Should call setTextContent for locations that have STRUCTURE_TEXT_IDS
        structure.locations.forEach((loc) => {
          const textId = STRUCTURE_TEXT_IDS[loc.abbreviation];
          if (textId) {
            expect(setTextContent).toHaveBeenCalledWith(
              svgDoc,
              textId,
              `( ${loc.points} )`,
            );
          }
        });
      });

      it('should format structure points with parentheses and spaces', async () => {
        const svgDoc = createMockSVGDocument();
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createMockStructure([
          { abbreviation: 'CT', points: 31 },
        ]);

        mockFetch.mockImplementation(structureResponse(structure));

        await fillStructurePips(svgDoc, svgRoot, structure, 100, 'biped');

        expect(setTextContent).toHaveBeenCalledWith(
          svgDoc,
          'textIS_CT',
          '( 31 )',
        );
      });

      it('should skip locations without structure text IDs', async () => {
        const svgDoc = createMockSVGDocument();
        const svgRoot = getSvgRoot(svgDoc);
        // HD doesn't have a text element in the template
        const structure = createMockStructure([
          { abbreviation: 'HD', points: 3 },
        ]);

        mockFetch.mockImplementation(structureResponse(structure));

        await fillStructurePips(svgDoc, svgRoot, structure, 50, 'biped');

        // setTextContent should not be called for HD since STRUCTURE_TEXT_IDS['HD'] is undefined
        expect(setTextContent).not.toHaveBeenCalledWith(
          svgDoc,
          expect.anything(),
          '( 3 )',
        );
      });
    });

    describe('Biped Mech (Pre-made Pips)', () => {
      it('should use pre-made pips for biped mech type', async () => {
        const svgDoc = createMockSVGDocument();
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createBipedStructure(50);

        mockFetch.mockImplementation(structureResponse(structure));

        await fillStructurePips(svgDoc, svgRoot, structure, 50, 'biped');

        // Should fetch pip files for each location
        expect(mockFetch).toHaveBeenCalled();
        // Should NOT use ArmorPipLayout for biped
        expect(ArmorPipLayout.addPips).not.toHaveBeenCalled();
      });

      it('should default to biped when mechType is undefined', async () => {
        const svgDoc = createMockSVGDocument();
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createMockStructure([
          { abbreviation: 'CT', points: 25 },
        ]);

        mockFetch.mockImplementation(structureResponse(structure));

        await fillStructurePips(svgDoc, svgRoot, structure, 50, undefined);

        // Should use pre-made pips (default biped behavior)
        expect(mockFetch).toHaveBeenCalled();
      });

      it('should hide template structurePips group and create new group when canonStructurePips absent', async () => {
        // Create document with only structurePips (no canonStructurePips)
        const svgDoc = createMockSVGDocument(`<g id="structurePips"></g>`);
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createMockStructure([
          { abbreviation: 'CT', points: 10 },
        ]);

        mockFetch.mockImplementation(structureResponse(structure));

        await fillStructurePips(svgDoc, svgRoot, structure, 50, 'biped');

        // Template group should be hidden
        const templatePips = svgDoc.getElementById('structurePips');
        expect(templatePips?.getAttribute('visibility')).toBe('hidden');

        // New group should be created
        const newGroup = svgDoc.getElementById('structure-pips-loaded');
        expect(newGroup).not.toBeNull();
        expect(newGroup?.getAttribute('transform')).toBe(
          'matrix(0.971,0,0,0.971,-378.511,-376.966)',
        );
      });

      it('should reuse existing canonStructurePips group if present', async () => {
        const svgDoc = createMockSVGDocument(`<g id="canonStructurePips"></g>`);
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createMockStructure([
          { abbreviation: 'CT', points: 10 },
        ]);

        mockFetch.mockImplementation(structureResponse(structure));

        await fillStructurePips(svgDoc, svgRoot, structure, 50, 'biped');

        // Should not create a new group
        const newGroup = svgDoc.getElementById('structure-pips-loaded');
        expect(newGroup).toBeNull();
      });

      it('should fetch correct pip file path for each location', async () => {
        const svgDoc = createMockSVGDocument();
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createMockStructure([
          { abbreviation: 'CT', points: 25 },
          { abbreviation: 'HD', points: 3 },
        ]);

        mockFetch.mockImplementation(structureResponse(structure));

        await fillStructurePips(svgDoc, svgRoot, structure, 50, 'biped');

        expect(mockFetch).toHaveBeenCalledWith(
          '/record-sheets/biped_pips/BipedIS50_CT.svg',
        );
        expect(mockFetch).toHaveBeenCalledWith(
          '/record-sheets/biped_pips/BipedIS50_HD.svg',
        );
      });

      it('should create location groups with correct IDs and classes', async () => {
        const svgDoc = createMockSVGDocument();
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createMockStructure([
          { abbreviation: 'LT', points: 15 },
        ]);

        mockFetch.mockImplementation(structureResponse(structure));

        await fillStructurePips(svgDoc, svgRoot, structure, 50, 'biped');

        // Find the created location group
        const locationGroup = svgDoc.getElementById('is_pips_LT');
        expect(locationGroup).not.toBeNull();
        expect(locationGroup?.getAttribute('class')).toBe('structure-pips');
      });

      it('should clone paths with proper styling', async () => {
        const svgDoc = createMockSVGDocument();
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createMockStructure([
          { abbreviation: 'RA', points: 2 },
        ]);

        // Pip SVG with paths that need styling
        const pipSvg = `<svg xmlns="${SVG_NS}">
          <path d="M0,0 L10,0" fill="none"/>
          <path d="M0,5 L10,5"/>
        </svg>`;

        mockFetch.mockImplementation(() => createMockSVGResponse(pipSvg));

        await fillStructurePips(svgDoc, svgRoot, structure, 50, 'biped');

        const locationGroup = svgDoc.getElementById('is_pips_RA');
        const paths = locationGroup?.getElementsByTagName('path');

        expect(paths).toHaveLength(2);
        expect(paths?.[0].getAttribute('fill')).toBe('#FFFFFF');
        expect(paths?.[0].getAttribute('stroke')).toBe('#000000');
      });

      it.each(['missing', 'offline', 'empty', 'partial'])(
        'rejects a %s listed file without publishing an incomplete diagram',
        async (failure) => {
          const svgDoc = createMockSVGDocument();
          const structure = createMockStructure([
            { abbreviation: 'HD', points: 3 },
          ]);
          mockFetch.mockImplementation(() =>
            failure === 'offline'
              ? Promise.reject(new Error('Network error'))
              : createMockSVGResponse(
                  createMockPipSVG(failure === 'partial' ? 2 : 0),
                  failure !== 'missing',
                ),
          );
          await expect(
            fillStructurePips(
              svgDoc,
              getSvgRoot(svgDoc),
              structure,
              50,
              'biped',
            ),
          ).rejects.toMatchObject({
            code:
              failure === 'missing' || failure === 'offline'
                ? 'DIAGRAM_UNAVAILABLE'
                : 'DIAGRAM_INVALID',
            details: { diagram: 'structure' },
          });
          expect(svgDoc.getElementById('is_pips_HD')).toBeNull();
          expect(ArmorPipLayout.addPips).not.toHaveBeenCalled();
          expect(consoleWarnSpy).toHaveBeenCalledWith(
            expect.stringContaining('BipedIS50_HD.svg'),
            expect.any(Error),
          );
        },
      );

      it('should load pips for all locations in parallel', async () => {
        const svgDoc = createMockSVGDocument();
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createBipedStructure(50);

        mockFetch.mockImplementation(structureResponse(structure));

        await fillStructurePips(svgDoc, svgRoot, structure, 50, 'biped');

        // Should have called fetch for each location
        expect(mockFetch).toHaveBeenCalledTimes(structure.locations.length);
      });
    });

    describe('Non-Biped Mechs (Dynamic Pips)', () => {
      it('should use ArmorPipLayout for quad mechs', async () => {
        const svgDoc = createMockSVGDocument(`
          <g id="isPipsFLL"></g>
          <g id="isPipsFRL"></g>
        `);
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createMockStructure([
          { abbreviation: 'FLL', points: 17 },
          { abbreviation: 'FRL', points: 17 },
        ]);

        await fillStructurePips(svgDoc, svgRoot, structure, 50, 'quad');

        // Should not fetch pip files
        expect(mockFetch).not.toHaveBeenCalled();
        // Should use ArmorPipLayout
        expect(ArmorPipLayout.addPips).toHaveBeenCalledTimes(2);
      });

      it('should use correct pip group IDs for quad mechs', async () => {
        const svgDoc = createMockSVGDocument(`
          <g id="isPipsFLL"></g>
          <g id="isPipsFRL"></g>
          <g id="isPipsRLL"></g>
          <g id="isPipsRRL"></g>
        `);
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createQuadStructure();

        await fillStructurePips(svgDoc, svgRoot, structure, 50, 'quad');

        // Check that ArmorPipLayout was called with correct elements
        const fllGroup = svgDoc.getElementById('isPipsFLL');

        expect(ArmorPipLayout.addPips).toHaveBeenCalledWith(
          svgDoc,
          fllGroup,
          17,
          expect.objectContaining({
            fill: '#FFFFFF',
            strokeWidth: 0.5,
            className: 'pip structure',
          }),
        );
      });

      it('should use ArmorPipLayout for tripod mechs', async () => {
        const svgDoc = createMockSVGDocument(`
          <g id="isPipsCL"></g>
        `);
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createMockStructure([
          { abbreviation: 'CL', points: 17 },
        ]);

        await fillStructurePips(svgDoc, svgRoot, structure, 80, 'tripod');

        expect(ArmorPipLayout.addPips).toHaveBeenCalledWith(
          svgDoc,
          expect.anything(),
          17,
          expect.objectContaining({ className: 'pip structure' }),
        );
      });

      it('should skip locations with zero points', async () => {
        const svgDoc = createMockSVGDocument(`<g id="isPipsFLL"></g>`);
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createMockStructure([
          { abbreviation: 'FLL', points: 0 },
        ]);

        await fillStructurePips(svgDoc, svgRoot, structure, 50, 'quad');

        // Should not call ArmorPipLayout for 0 points
        expect(ArmorPipLayout.addPips).not.toHaveBeenCalled();
      });

      it('should warn when pip area element is not found', async () => {
        const svgDoc = createMockSVGDocument(); // No pip groups
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createMockStructure([
          { abbreviation: 'FLL', points: 17 },
        ]);

        await fillStructurePips(svgDoc, svgRoot, structure, 50, 'quad');

        expect(consoleWarnSpy).toHaveBeenCalledWith(
          expect.stringContaining('Structure pip area not found'),
        );
      });

      it('should warn when location has no group ID mapping', async () => {
        const svgDoc = createMockSVGDocument();
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createMockStructure([
          { abbreviation: 'UNKNOWN', points: 10 },
        ]);

        await fillStructurePips(svgDoc, svgRoot, structure, 50, 'quad');

        expect(consoleWarnSpy).toHaveBeenCalledWith(
          expect.stringContaining('No structure pip group ID for location'),
        );
      });

      it('should default non-premade types to quad pip generation', async () => {
        // quadvee uses quad pip group IDs, so use quad locations
        const svgDoc = createMockSVGDocument(`
          <g id="isPipsFLL"></g>
          <g id="isPipsFRL"></g>
        `);
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createMockStructure([
          { abbreviation: 'FLL', points: 10 },
          { abbreviation: 'FRL', points: 10 },
        ]);

        // quadvee is not in PREMADE_PIP_TYPES, so it uses dynamic generation, and
        // the QuadVee template carries the quad group IDs (isPipsFLL, isPipsFRL).
        await fillStructurePips(svgDoc, svgRoot, structure, 50, 'quadvee');

        expect(consoleWarnSpy).not.toHaveBeenCalledWith(
          expect.stringContaining('No structure pip group ID for location'),
        );
      });
    });

    describe('Edge Cases', () => {
      it('should handle empty structure locations array', async () => {
        const svgDoc = createMockSVGDocument();
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createMockStructure([]);

        // Should not throw
        await fillStructurePips(svgDoc, svgRoot, structure, 50, 'biped');

        expect(mockFetch).not.toHaveBeenCalled();
      });

      it('should handle very large tonnage values', async () => {
        const svgDoc = createMockSVGDocument();
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createMockStructure([
          { abbreviation: 'CT', points: 62 },
        ]);

        mockFetch.mockImplementation(structureResponse(structure));

        await fillStructurePips(svgDoc, svgRoot, structure, 100, 'biped');

        expect(mockFetch).toHaveBeenCalledWith(
          '/record-sheets/biped_pips/BipedIS100_CT.svg',
        );
      });

      it('should handle small tonnage values', async () => {
        const svgDoc = createMockSVGDocument();
        const svgRoot = getSvgRoot(svgDoc);
        const structure = createMockStructure([
          { abbreviation: 'CT', points: 8 },
        ]);

        mockFetch.mockImplementation(structureResponse(structure));

        await fillStructurePips(svgDoc, svgRoot, structure, 20, 'biped');

        expect(mockFetch).toHaveBeenCalledWith(
          '/record-sheets/biped_pips/BipedIS20_CT.svg',
        );
      });
    });
  });

  describe('generateStructurePipsForLocationFallback', () => {
    it.each(['UNK', 'CT', 'HD'])(
      'rejects an unresolved %s region rather than inventing a grid at the origin',
      (abbreviation) => {
        const doc = createMockSVGDocument();
        expect(() =>
          generateStructurePipsForLocationFallback(doc, getSvgRoot(doc), {
            location: abbreviation,
            abbreviation,
            points: 3,
          }),
        ).toThrow(/structure/i);
        expect(doc.querySelector('circle')).toBeNull();
      },
    );

    it.each([0, -1])('leaves a %i point region empty', (points) => {
      const doc = createMockSVGDocument('<g id="isPipsCT"/>');
      generateStructurePipsForLocationFallback(doc, getSvgRoot(doc), {
        location: 'Center Torso',
        abbreviation: 'CT',
        points,
      });
      expect(ArmorPipLayout.addPips).not.toHaveBeenCalled();
      expect(doc.querySelector('circle')).toBeNull();
    });

    it('uses the measured region and shared engine, preserving the original transform', () => {
      const doc = createMockSVGDocument(
        '<g id="isPipsCT" transform="translate(12,34)"><rect width="32" height="14" x="0" y="0"/></g>',
      );
      const actual = jest.requireActual<
        typeof import('@/services/printing/ArmorPipLayout')
      >('@/services/printing/ArmorPipLayout');
      jest
        .mocked(ArmorPipLayout.addPips)
        .mockImplementationOnce(actual.ArmorPipLayout.addPips);
      generateStructurePipsForLocationFallback(doc, getSvgRoot(doc), {
        location: 'Center Torso',
        abbreviation: 'CT',
        points: 7,
      });
      expect(ArmorPipLayout.addPips).toHaveBeenCalledWith(
        doc,
        doc.getElementById('isPipsCT'),
        7,
        expect.objectContaining({ className: 'pip structure' }),
      );
      expect(
        doc.querySelectorAll('#isPipsCT circle.pip.structure'),
      ).toHaveLength(7);
      expect(doc.getElementById('isPipsCT')?.getAttribute('transform')).toBe(
        'translate(12,34)',
      );
    });
  });

  describe('Constants Integration', () => {
    it('should use SVG_NS for element creation', () => {
      expect(SVG_NS).toBe('http://www.w3.org/2000/svg');
    });

    it('should have PREMADE_PIP_TYPES include biped', () => {
      expect(PREMADE_PIP_TYPES).toContain('biped');
    });

    it('should have matching structure pip group IDs for biped locations', () => {
      expect(BIPED_STRUCTURE_PIP_GROUP_IDS).toMatchObject({
        HD: 'isPipsHD',
        CT: 'isPipsCT',
        LT: 'isPipsLT',
        RT: 'isPipsRT',
        LA: 'isPipsLA',
        RA: 'isPipsRA',
        LL: 'isPipsLL',
        RL: 'isPipsRL',
      });
    });

    it('should have quad-specific leg locations', () => {
      expect(QUAD_STRUCTURE_PIP_GROUP_IDS).toMatchObject({
        FLL: 'isPipsFLL',
        FRL: 'isPipsFRL',
        RLL: 'isPipsRLL',
        RRL: 'isPipsRRL',
      });
    });

    it('should have tripod center leg location', () => {
      expect(TRIPOD_STRUCTURE_PIP_GROUP_IDS.CL).toBe('isPipsCL');
    });
  });
});
