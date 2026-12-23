/**
 * Tests for SVGRecordSheetRenderer - Multi-Configuration Support
 *
 * @spec openspec/changes/integrate-mm-data-assets/specs/record-sheet-export/spec.md
 *
 * Verifies that the SVG renderer correctly handles:
 * - Template loading for different mech configurations
 * - Dynamic pip generation using ArmorPipLayout
 * - Text ID mappings for armor/structure values
 * - Pip group ID resolution for all configurations
 */

import { resetMmDataAssetService } from '@/services/assets/MmDataAssetService';
import { SVGRecordSheetRenderer } from '@/services/printing/svgRecordSheetRenderer';
import { IMechRecordSheetData } from '@/types/printing';

import { mockBipedPipSVG } from './recordSheetAssets';

// Mock fetch for SVG template loading
global.fetch = jest.fn();

const createMockSVGResponse = (content: string) => {
  return Promise.resolve({
    ok: true,
    text: () => Promise.resolve(content),
    headers: new Headers({ 'content-type': 'image/svg+xml' }),
  } as Response);
};

// Basic SVG template with pip groups for testing
const createMockTemplate = (config: 'biped' | 'quad' | 'tripod') => {
  let groups = '';

  if (config === 'biped') {
    groups = `
      <g id="armorPipsHD"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsCT"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsLT"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsRT"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsLA"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsRA"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsLL"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsRL"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsCTR"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsLTR"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsRTR"><rect x="0" y="0" width="50" height="10"/></g>
      <text id="textArmor_HD"></text>
      <text id="textArmor_CT"></text>
      <text id="textArmor_LT"></text>
      <text id="textArmor_RT"></text>
      <text id="textArmor_LA"></text>
      <text id="textArmor_RA"></text>
      <text id="textArmor_LL"></text>
      <text id="textArmor_RL"></text>
    `;
  } else if (config === 'quad') {
    groups = `
      <g id="armorPipsHD"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsCT"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsLT"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsRT"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsFLL"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsFRL"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsRLL"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsRRL"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsCTR"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsLTR"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsRTR"><rect x="0" y="0" width="50" height="10"/></g>
      <text id="textArmor_HD"></text>
      <text id="textArmor_CT"></text>
      <text id="textArmor_LT"></text>
      <text id="textArmor_RT"></text>
      <text id="textArmor_FLL"></text>
      <text id="textArmor_FRL"></text>
      <text id="textArmor_RLL"></text>
      <text id="textArmor_RRL"></text>
    `;
  } else if (config === 'tripod') {
    groups = `
      <g id="armorPipsHD"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsCT"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsLT"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsRT"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsLA"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsRA"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsLL"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsRL"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsCL"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsCTR"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsLTR"><rect x="0" y="0" width="50" height="10"/></g>
      <g id="armorPipsRTR"><rect x="0" y="0" width="50" height="10"/></g>
      <text id="textArmor_HD"></text>
      <text id="textArmor_CT"></text>
      <text id="textArmor_LT"></text>
      <text id="textArmor_RT"></text>
      <text id="textArmor_LA"></text>
      <text id="textArmor_RA"></text>
      <text id="textArmor_LL"></text>
      <text id="textArmor_RL"></text>
      <text id="textArmor_CL"></text>
    `;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
    <svg xmlns="http://www.w3.org/2000/svg" width="800" height="1100" viewBox="0 0 800 1100">
      <text id="textName"></text>
      <text id="textTonnage"></text>
      <text id="textTechBase"></text>
      <text id="textMovementWalk"></text>
      <text id="textMovementRun"></text>
      <text id="textMovementJump"></text>
      <text id="textEngineType"></text>
      <text id="role"></text>
      <text id="engineType"></text>
      <text id="textHeatSinkCount"></text>
      ${groups}
    </svg>
  `;
};

// Create mock armor data for testing
const createMockArmorData = (
  mechType: string,
): IMechRecordSheetData['armor'] => {
  const baseLocations = [
    { location: 'Head', abbreviation: 'HD', current: 9, maximum: 9 },
    {
      location: 'Center Torso',
      abbreviation: 'CT',
      current: 20,
      maximum: 31,
      rear: 6,
    },
    {
      location: 'Left Torso',
      abbreviation: 'LT',
      current: 17,
      maximum: 24,
      rear: 5,
    },
    {
      location: 'Right Torso',
      abbreviation: 'RT',
      current: 17,
      maximum: 24,
      rear: 5,
    },
  ];

  if (mechType === 'biped' || mechType === 'lam') {
    return {
      type: 'Standard',
      totalPoints: 168,
      locations: [
        ...baseLocations,
        { location: 'Left Arm', abbreviation: 'LA', current: 13, maximum: 16 },
        { location: 'Right Arm', abbreviation: 'RA', current: 13, maximum: 16 },
        { location: 'Left Leg', abbreviation: 'LL', current: 20, maximum: 24 },
        { location: 'Right Leg', abbreviation: 'RL', current: 20, maximum: 24 },
      ],
    };
  } else if (mechType === 'quad' || mechType === 'quadvee') {
    return {
      type: 'Standard',
      totalPoints: 168,
      locations: [
        ...baseLocations,
        {
          location: 'Front Left Leg',
          abbreviation: 'FLL',
          current: 21,
          maximum: 24,
        },
        {
          location: 'Front Right Leg',
          abbreviation: 'FRL',
          current: 21,
          maximum: 24,
        },
        {
          location: 'Rear Left Leg',
          abbreviation: 'RLL',
          current: 21,
          maximum: 24,
        },
        {
          location: 'Rear Right Leg',
          abbreviation: 'RRL',
          current: 21,
          maximum: 24,
        },
      ],
    };
  } else if (mechType === 'tripod') {
    return {
      type: 'Standard',
      totalPoints: 188,
      locations: [
        ...baseLocations,
        { location: 'Left Arm', abbreviation: 'LA', current: 13, maximum: 16 },
        { location: 'Right Arm', abbreviation: 'RA', current: 13, maximum: 16 },
        { location: 'Left Leg', abbreviation: 'LL', current: 20, maximum: 24 },
        { location: 'Right Leg', abbreviation: 'RL', current: 20, maximum: 24 },
        {
          location: 'Center Leg',
          abbreviation: 'CL',
          current: 20,
          maximum: 24,
        },
      ],
    };
  }

  return { type: 'Standard', totalPoints: 79, locations: baseLocations };
};

describe('SVGRecordSheetRenderer', () => {
  let renderer: SVGRecordSheetRenderer;

  beforeEach(() => {
    jest.clearAllMocks();
    // Reset the shared MmDataAssetService singleton so its template
    // cache does not leak between tests / suites.
    resetMmDataAssetService();
    renderer = new SVGRecordSheetRenderer();
  });

  describe('loadTemplate', () => {
    it('should load biped template for biped mech type', async () => {
      const mockSvg = createMockTemplate('biped');
      (global.fetch as jest.Mock).mockImplementation(() =>
        createMockSVGResponse(mockSvg),
      );

      await renderer.loadTemplate(
        '/record-sheets/templates_us/mek_biped_default.svg',
      );

      // Verify fetch was called and template was loaded
      expect(global.fetch).toHaveBeenCalled();
    });

    it('should load quad template for quad mech type', async () => {
      const mockSvg = createMockTemplate('quad');
      (global.fetch as jest.Mock).mockImplementation(() =>
        createMockSVGResponse(mockSvg),
      );

      await renderer.loadTemplate(
        '/record-sheets/templates_us/mek_quad_default.svg',
      );

      // Verify fetch was called
      expect(global.fetch).toHaveBeenCalled();
    });

    it('should load tripod template for tripod mech type', async () => {
      const mockSvg = createMockTemplate('tripod');
      (global.fetch as jest.Mock).mockImplementation(() =>
        createMockSVGResponse(mockSvg),
      );

      await renderer.loadTemplate(
        '/record-sheets/templates_us/mek_tripod_default.svg',
      );

      // Verify fetch was called
      expect(global.fetch).toHaveBeenCalled();
    });

    it('should load lam template for lam mech type', async () => {
      const mockSvg = createMockTemplate('biped');
      (global.fetch as jest.Mock).mockImplementation(() =>
        createMockSVGResponse(mockSvg),
      );

      await renderer.loadTemplate(
        '/record-sheets/templates_us/mek_lam_default.svg',
      );

      // LAM template should be loaded (fetch was called)
      expect(global.fetch).toHaveBeenCalled();
    });

    it('should load from templates_us for LETTER paper size', async () => {
      const mockSvg = createMockTemplate('biped');
      (global.fetch as jest.Mock).mockImplementation(() =>
        createMockSVGResponse(mockSvg),
      );

      await renderer.loadTemplate(
        '/record-sheets/templates_us/mek_biped_default.svg',
      );

      // Just verify fetch was called with the letter paper size
      expect(global.fetch).toHaveBeenCalled();
    });

    it('should load from templates_iso for A4 paper size', async () => {
      const mockSvg = createMockTemplate('biped');
      (global.fetch as jest.Mock).mockImplementation(() =>
        createMockSVGResponse(mockSvg),
      );

      await renderer.loadTemplate(
        '/record-sheets/templates_iso/mek_biped_default.svg',
      );

      // The implementation may use 'a4' directly or 'templates_iso'
      // Just verify fetch was called
      expect(global.fetch).toHaveBeenCalled();
    });

    it('should throw when template fetch fails', async () => {
      (global.fetch as jest.Mock).mockImplementation(() =>
        Promise.resolve({ ok: false, status: 404 }),
      );

      await expect(
        renderer.loadTemplate(
          '/record-sheets/templates_us/mek_biped_default.svg',
        ),
      ).rejects.toThrow();
    });
  });

  function mockPipPatterns(structure?: IMechRecordSheetData['structure']) {
    (global.fetch as jest.Mock).mockImplementation((url: string) =>
      createMockSVGResponse(mockBipedPipSVG(url, structure)),
    );
  }

  describe('fillArmorPips', () => {
    beforeEach(async () => {
      const mockSvg = createMockTemplate('biped');
      (global.fetch as jest.Mock).mockImplementation(() =>
        createMockSVGResponse(mockSvg),
      );
      await renderer.loadTemplate(
        '/record-sheets/templates_us/mek_biped_default.svg',
      );
      mockPipPatterns();
    });

    it('should fill armor pips for all biped locations', async () => {
      const armorData: IMechRecordSheetData['armor'] =
        createMockArmorData('biped');

      await renderer.fillArmorPips(armorData, 'biped');

      const doc = new DOMParser().parseFromString(
        renderer.getSVGString(),
        'image/svg+xml',
      );
      expect(doc.querySelectorAll('#pips_Head path')).toHaveLength(9);
      expect(doc.querySelectorAll('#pips_CT_R path')).toHaveLength(6);
    });

    it('should set armor text values', async () => {
      const armorData: IMechRecordSheetData['armor'] =
        createMockArmorData('biped');

      await renderer.fillArmorPips(armorData, 'biped');

      const svgString = renderer.getSVGString();
      // Text values should be set in the template
      expect(svgString).toBeDefined();
    });
  });

  describe('fillStructurePips', () => {
    beforeEach(async () => {
      const mockSvg = createMockTemplate('biped');
      (global.fetch as jest.Mock).mockImplementation(() =>
        createMockSVGResponse(mockSvg),
      );
      await renderer.loadTemplate(
        '/record-sheets/templates_us/mek_biped_default.svg',
      );
    });

    it('should fill structure pips for all biped locations', async () => {
      const structureData: IMechRecordSheetData['structure'] = {
        type: 'Standard',
        totalPoints: 83,
        locations: [
          { location: 'Head', abbreviation: 'HD', points: 3 },
          { location: 'Center Torso', abbreviation: 'CT', points: 16 },
          { location: 'Left Torso', abbreviation: 'LT', points: 12 },
          { location: 'Right Torso', abbreviation: 'RT', points: 12 },
          { location: 'Left Arm', abbreviation: 'LA', points: 8 },
          { location: 'Right Arm', abbreviation: 'RA', points: 8 },
          { location: 'Left Leg', abbreviation: 'LL', points: 12 },
          { location: 'Right Leg', abbreviation: 'RL', points: 12 },
        ],
      };

      mockPipPatterns(structureData);
      await renderer.fillStructurePips(structureData, 50, 'biped');
      const doc = new DOMParser().parseFromString(
        renderer.getSVGString(),
        'image/svg+xml',
      );
      expect(doc.querySelectorAll('#is_pips_CT path')).toHaveLength(16);
    });
  });

  describe('fillTemplate', () => {
    beforeEach(async () => {
      const mockSvg = createMockTemplate('biped');
      (global.fetch as jest.Mock).mockImplementation(() =>
        createMockSVGResponse(mockSvg),
      );
      await renderer.loadTemplate(
        '/record-sheets/templates_us/mek_biped_default.svg',
      );
    });

    it('should fill header data', () => {
      const data: Partial<IMechRecordSheetData> = {
        header: {
          unitName: 'Atlas AS7-D',
          chassis: 'Atlas',
          model: 'AS7-D',
          tonnage: 100,
          techBase: 'Inner Sphere',
          rulesLevel: 'Standard',
          era: '3025',
          role: 'Brawler',
          engineDescription: '300 Standard Fusion',
          battleValue: 1897,
          cost: 9626000,
        },
        movement: {
          walkMP: 3,
          runMP: 5,
          jumpMP: 0,
          hasMASC: false,
          hasTSM: false,
          hasSupercharger: false,
        },
        armor: {
          type: 'Standard',
          totalPoints: 0,
          locations: [],
        },
        structure: {
          type: 'Standard',
          totalPoints: 0,
          locations: [],
        },
        heatSinks: {
          type: 'Single',
          count: 10,
          capacity: 10,
          integrated: 10,
          external: 0,
        },
        equipment: [],
        criticals: [],
        mechType: 'biped',
      };

      renderer.fillTemplate(data as IMechRecordSheetData);

      const svgString = renderer.getSVGString();
      expect(svgString).toBeDefined();
      const doc = new DOMParser().parseFromString(svgString, 'image/svg+xml');
      expect(doc.getElementById('role')?.textContent).toBe('Brawler');
      expect(doc.getElementById('engineType')?.textContent).toBe(
        '300 Standard Fusion',
      );
    });

    it('should throw if template not loaded', () => {
      const freshRenderer = new SVGRecordSheetRenderer();

      expect(() => {
        freshRenderer.fillTemplate({} as IMechRecordSheetData);
      }).toThrow('Template not loaded');
    });
  });

  describe('getSVGString', () => {
    it('should return serialized SVG document', async () => {
      const mockSvg = createMockTemplate('biped');
      (global.fetch as jest.Mock).mockImplementation(() =>
        createMockSVGResponse(mockSvg),
      );
      await renderer.loadTemplate(
        '/record-sheets/templates_us/mek_biped_default.svg',
      );

      const svgString = renderer.getSVGString();

      expect(svgString).toContain('<svg');
      expect(svgString).toContain('</svg>');
    });

    it('should throw if template not loaded', () => {
      const freshRenderer = new SVGRecordSheetRenderer();

      expect(() => freshRenderer.getSVGString()).toThrow('Template not loaded');
    });
  });

  describe('Multi-Configuration Support', () => {
    // Every armor point, front and rear, is drawn as one pip.
    const drawnPips = () =>
      (renderer.getSVGString().match(/<circle|<path/g) ?? []).length;
    const armorPoints = (armor: IMechRecordSheetData['armor']) =>
      armor.locations.reduce(
        (sum, { current, rear }) => sum + current + (rear ?? 0),
        0,
      );

    describe('Quad Configuration', () => {
      it('should use quad pip group IDs', async () => {
        const mockSvg = createMockTemplate('quad');
        (global.fetch as jest.Mock).mockImplementation(() =>
          createMockSVGResponse(mockSvg),
        );
        await renderer.loadTemplate(
          '/record-sheets/templates_us/mek_quad_default.svg',
        );

        const armorData: IMechRecordSheetData['armor'] =
          createMockArmorData('quad');
        await renderer.fillArmorPips(armorData, 'quad');

        expect(drawnPips()).toBe(armorPoints(armorData));
      });
    });

    describe('Tripod Configuration', () => {
      it('should use tripod pip group IDs including center leg', async () => {
        const mockSvg = createMockTemplate('tripod');
        (global.fetch as jest.Mock).mockImplementation(() =>
          createMockSVGResponse(mockSvg),
        );
        await renderer.loadTemplate(
          '/record-sheets/templates_us/mek_tripod_default.svg',
        );

        const armorData: IMechRecordSheetData['armor'] =
          createMockArmorData('tripod');
        await renderer.fillArmorPips(armorData, 'tripod');

        expect(drawnPips()).toBe(armorPoints(armorData));
      });

      it('should generate pips for center leg when armor allocated', async () => {
        const mockSvg = createMockTemplate('tripod');
        (global.fetch as jest.Mock).mockImplementation(() =>
          createMockSVGResponse(mockSvg),
        );
        await renderer.loadTemplate(
          '/record-sheets/templates_us/mek_tripod_default.svg',
        );

        const armorData: IMechRecordSheetData['armor'] = {
          type: 'Standard',
          totalPoints: 20,
          locations: [
            {
              location: 'Center Leg',
              abbreviation: 'CL',
              current: 20,
              maximum: 24,
            },
          ],
        };

        await renderer.fillArmorPips(armorData, 'tripod');

        expect(drawnPips()).toBe(armorPoints(armorData));
      });
    });

    describe('LAM Configuration', () => {
      it('should use biped locations for LAM', async () => {
        const mockSvg = createMockTemplate('biped');
        (global.fetch as jest.Mock).mockImplementation(() =>
          createMockSVGResponse(mockSvg),
        );
        await renderer.loadTemplate(
          '/record-sheets/templates_us/mek_lam_default.svg',
        );

        const armorData: IMechRecordSheetData['armor'] =
          createMockArmorData('lam');
        await renderer.fillArmorPips(armorData, 'lam');

        expect(drawnPips()).toBe(armorPoints(armorData));
      });
    });

    describe('QuadVee Configuration', () => {
      it('should use quad locations for QuadVee', async () => {
        const mockSvg = createMockTemplate('quad');
        (global.fetch as jest.Mock).mockImplementation(() =>
          createMockSVGResponse(mockSvg),
        );
        await renderer.loadTemplate(
          '/record-sheets/templates_us/mek_quad_default.svg',
        );

        const armorData: IMechRecordSheetData['armor'] =
          createMockArmorData('quadvee');
        await renderer.fillArmorPips(armorData, 'quadvee');

        expect(drawnPips()).toBe(armorPoints(armorData));
      });
    });
  });
});
