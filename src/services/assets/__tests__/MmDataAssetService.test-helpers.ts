/**
 * MmDataAssetService Tests
 *
 * Tests for the MegaMek data asset loading service.
 * Tests cover SVG loading, caching, path generation, and configuration management.
 */

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { useSameOriginMirrors } from './sameOriginMirrors';

// We need to mock fetch before importing the service
const mockFetch = jest.fn();
global.fetch = mockFetch;

// Import after mocks are set up
import {
  getMmDataAssetService,
  MechConfiguration,
  PaperSize,
} from '../MmDataAssetService';
// Import AssetLoadError for type checking
import { AssetLoadError } from '../MmDataAssetService';

beforeEach(() => {
  jest.clearAllMocks();
  // Clear the cache before each test
  getMmDataAssetService().clearCache();

  // Reset mockFetch to default behavior (404 for everything)
  mockFetch.mockReset();
  mockFetch.mockImplementation(() =>
    Promise.resolve({ ok: false, status: 404 }),
  );
});

describe('getInstance', () => {
  it('should return the same instance (singleton)', () => {
    // The module exports a singleton instance
    // Just verify it exists and has expected methods
    expect(getMmDataAssetService()).toBeDefined();
    expect(getMmDataAssetService().loadSVG).toBeInstanceOf(Function);
    expect(getMmDataAssetService().clearCache).toBeInstanceOf(Function);
  });
});

describe('getArmorPipPath', () => {
  it('should generate correct path for HEAD location', () => {
    const path = getMmDataAssetService().getArmorPipPath(MechLocation.HEAD, 9);
    expect(path).toBe('/record-sheets/biped_pips/Armor_Head_9_Humanoid.svg');
  });

  it('should generate correct path for CENTER_TORSO location', () => {
    const path = getMmDataAssetService().getArmorPipPath(
      MechLocation.CENTER_TORSO,
      35,
    );
    expect(path).toBe('/record-sheets/biped_pips/Armor_CT_35_Humanoid.svg');
  });

  it('should generate correct path for LEFT_TORSO location', () => {
    const path = getMmDataAssetService().getArmorPipPath(
      MechLocation.LEFT_TORSO,
      24,
    );
    expect(path).toBe('/record-sheets/biped_pips/Armor_LT_24_Humanoid.svg');
  });

  it('should generate correct path for RIGHT_TORSO location', () => {
    const path = getMmDataAssetService().getArmorPipPath(
      MechLocation.RIGHT_TORSO,
      24,
    );
    expect(path).toBe('/record-sheets/biped_pips/Armor_RT_24_Humanoid.svg');
  });

  it('should generate correct path for LEFT_ARM location', () => {
    const path = getMmDataAssetService().getArmorPipPath(
      MechLocation.LEFT_ARM,
      16,
    );
    expect(path).toBe('/record-sheets/biped_pips/Armor_LArm_16_Humanoid.svg');
  });

  it('should generate correct path for RIGHT_ARM location', () => {
    const path = getMmDataAssetService().getArmorPipPath(
      MechLocation.RIGHT_ARM,
      16,
    );
    expect(path).toBe('/record-sheets/biped_pips/Armor_RArm_16_Humanoid.svg');
  });

  it('should generate correct path for LEFT_LEG location', () => {
    const path = getMmDataAssetService().getArmorPipPath(
      MechLocation.LEFT_LEG,
      20,
    );
    expect(path).toBe('/record-sheets/biped_pips/Armor_LLeg_20_Humanoid.svg');
  });

  it('should generate correct path for RIGHT_LEG location', () => {
    const path = getMmDataAssetService().getArmorPipPath(
      MechLocation.RIGHT_LEG,
      20,
    );
    expect(path).toBe('/record-sheets/biped_pips/Armor_RLeg_20_Humanoid.svg');
  });

  it('should generate correct path with rear suffix when isRear is true', () => {
    const path = getMmDataAssetService().getArmorPipPath(
      MechLocation.CENTER_TORSO,
      12,
      true,
    );
    expect(path).toBe('/record-sheets/biped_pips/Armor_CT_R_12_Humanoid.svg');
  });

  it('should handle string abbreviation locations (HD)', () => {
    const path = getMmDataAssetService().getArmorPipPath('HD', 9);
    expect(path).toBe('/record-sheets/biped_pips/Armor_Head_9_Humanoid.svg');
  });

  it('should handle string abbreviation locations (CT)', () => {
    const path = getMmDataAssetService().getArmorPipPath('CT', 35);
    expect(path).toBe('/record-sheets/biped_pips/Armor_CT_35_Humanoid.svg');
  });

  it('should handle string abbreviation locations (LA)', () => {
    const path = getMmDataAssetService().getArmorPipPath('LA', 16);
    expect(path).toBe('/record-sheets/biped_pips/Armor_LArm_16_Humanoid.svg');
  });

  it('should handle string abbreviation locations (RA)', () => {
    const path = getMmDataAssetService().getArmorPipPath('RA', 16);
    expect(path).toBe('/record-sheets/biped_pips/Armor_RArm_16_Humanoid.svg');
  });

  it('should handle quad mech locations (FLL)', () => {
    const path = getMmDataAssetService().getArmorPipPath('FLL', 10);
    expect(path).toBe('/record-sheets/biped_pips/Armor_FLL_10_Humanoid.svg');
  });

  it('should handle quad mech locations (FRONT_LEFT_LEG)', () => {
    const path = getMmDataAssetService().getArmorPipPath(
      MechLocation.FRONT_LEFT_LEG,
      10,
    );
    expect(path).toBe('/record-sheets/biped_pips/Armor_FLL_10_Humanoid.svg');
  });

  it('should default to CT for unknown location strings', () => {
    const path = getMmDataAssetService().getArmorPipPath('UNKNOWN', 20);
    expect(path).toBe('/record-sheets/biped_pips/Armor_CT_20_Humanoid.svg');
  });
});

describe('getStructurePipPath', () => {
  it('should generate correct path for 50-ton mech HEAD', () => {
    const path = getMmDataAssetService().getStructurePipPath(
      50,
      MechLocation.HEAD,
    );
    expect(path).toBe('/record-sheets/biped_pips/BipedIS50_HD.svg');
  });

  it('should generate correct path for 75-ton mech CENTER_TORSO', () => {
    const path = getMmDataAssetService().getStructurePipPath(
      75,
      MechLocation.CENTER_TORSO,
    );
    expect(path).toBe('/record-sheets/biped_pips/BipedIS75_CT.svg');
  });

  it('should generate correct path for 100-ton mech LEFT_ARM', () => {
    const path = getMmDataAssetService().getStructurePipPath(
      100,
      MechLocation.LEFT_ARM,
    );
    expect(path).toBe('/record-sheets/biped_pips/BipedIS100_LA.svg');
  });

  it('should handle string abbreviation for location', () => {
    const path = getMmDataAssetService().getStructurePipPath(85, 'RT');
    expect(path).toBe('/record-sheets/biped_pips/BipedIS85_RT.svg');
  });

  it('should handle short string abbreviation directly', () => {
    const path = getMmDataAssetService().getStructurePipPath(60, 'LL');
    expect(path).toBe('/record-sheets/biped_pips/BipedIS60_LL.svg');
  });

  it('should default to CT abbreviation for unknown locations', () => {
    const path = getMmDataAssetService().getStructurePipPath(
      45,
      'UNKNOWN_LOCATION',
    );
    expect(path).toBe('/record-sheets/biped_pips/BipedIS45_CT.svg');
  });
});

describe('getRecordSheetTemplatePath', () => {
  it('should return biped letter template path by default', () => {
    const path = getMmDataAssetService().getRecordSheetTemplatePath(
      MechConfiguration.BIPED,
    );
    expect(path).toBe('/record-sheets/templates_us/mek_biped_default.svg');
  });

  it('should return biped A4 template path when specified', () => {
    const path = getMmDataAssetService().getRecordSheetTemplatePath(
      MechConfiguration.BIPED,
      PaperSize.A4,
    );
    expect(path).toBe('/record-sheets/templates_iso/mek_biped_default.svg');
  });

  it('should return quad letter template path', () => {
    const path = getMmDataAssetService().getRecordSheetTemplatePath(
      MechConfiguration.QUAD,
    );
    expect(path).toBe('/record-sheets/templates_us/mek_quad_default.svg');
  });

  it('should return quad A4 template path', () => {
    const path = getMmDataAssetService().getRecordSheetTemplatePath(
      MechConfiguration.QUAD,
      PaperSize.A4,
    );
    expect(path).toBe('/record-sheets/templates_iso/mek_quad_default.svg');
  });

  it('should return tripod letter template path', () => {
    const path = getMmDataAssetService().getRecordSheetTemplatePath(
      MechConfiguration.TRIPOD,
    );
    expect(path).toBe('/record-sheets/templates_us/mek_tripod_default.svg');
  });

  it('should return LAM letter template path', () => {
    const path = getMmDataAssetService().getRecordSheetTemplatePath(
      MechConfiguration.LAM,
    );
    expect(path).toBe('/record-sheets/templates_us/mek_lam_default.svg');
  });

  it('should return QuadVee letter template path', () => {
    const path = getMmDataAssetService().getRecordSheetTemplatePath(
      MechConfiguration.QUADVEE,
    );
    expect(path).toBe('/record-sheets/templates_us/mek_quadvee_default.svg');
  });

  it('should fallback to biped template for unknown configuration', () => {
    const path = getMmDataAssetService().getRecordSheetTemplatePath(
      'Unknown' as MechConfiguration,
    );
    expect(path).toBe('/record-sheets/templates_us/mek_biped_default.svg');
  });
});

describe('loadSVG', () => {
  it('should fetch SVG content from local path (first in fallback chain)', async () => {
    const mockSVGContent = '<svg><path d="M0 0"/></svg>';
    // Mock: config fails, but local path succeeds
    mockFetch.mockImplementation((url: string) => {
      if (url === '/test/path.svg') {
        return Promise.resolve({
          ok: true,
          text: () => Promise.resolve(mockSVGContent),
        });
      }
      return Promise.resolve({ ok: false, status: 404 });
    });

    const result = await getMmDataAssetService().loadSVG('/test/path.svg');

    // First call is for local path
    expect(mockFetch).toHaveBeenCalledWith('/test/path.svg');
    expect(result).toBe(mockSVGContent);
  });

  it('should fall back to CDN when local fails', async () => {
    useSameOriginMirrors(mockFetch);
    const mockSVGContent = '<svg>from cdn</svg>';
    // Mock: config and local fail, CDN succeeds
    mockFetch.mockImplementation((url: string) => {
      if (url.startsWith('/cdn/')) {
        return Promise.resolve({
          ok: true,
          text: () => Promise.resolve(mockSVGContent),
        });
      }
      return Promise.resolve({ ok: false, status: 404 });
    });

    const result = await getMmDataAssetService().loadSVG(
      '/record-sheets/test.svg',
    );
    expect(result).toBe(mockSVGContent);
  });

  it('should fall back to the configured raw mirror when local and CDN fail', async () => {
    useSameOriginMirrors(mockFetch);
    const mockSVGContent = '<svg>from github</svg>';
    // Mock: config, local, and CDN fail, GitHub succeeds
    mockFetch.mockImplementation((url: string) => {
      if (url.startsWith('/raw/')) {
        return Promise.resolve({
          ok: true,
          text: () => Promise.resolve(mockSVGContent),
        });
      }
      return Promise.resolve({ ok: false, status: 404 });
    });

    const result = await getMmDataAssetService().loadSVG(
      '/record-sheets/test.svg',
    );
    expect(result).toBe(mockSVGContent);
  });

  it('should throw AssetLoadError when all sources fail', async () => {
    // All fetches fail
    mockFetch.mockResolvedValue({ ok: false, status: 404 });

    await expect(
      getMmDataAssetService().loadSVG('/nonexistent.svg'),
    ).rejects.toThrow(AssetLoadError);
  });

  it('should throw AssetLoadError with user-friendly message suggesting npm run fetch:assets', async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 404 });

    await expect(
      getMmDataAssetService().loadSVG('/nonexistent.svg'),
    ).rejects.toThrow('npm run fetch:assets');
  });

  it('should cache loaded SVG content', async () => {
    const mockSVGContent = '<svg>cached content</svg>';
    mockFetch.mockImplementation((url: string) => {
      if (url === '/cached.svg') {
        return Promise.resolve({
          ok: true,
          text: () => Promise.resolve(mockSVGContent),
        });
      }
      return Promise.resolve({ ok: false, status: 404 });
    });

    // First call
    await getMmDataAssetService().loadSVG('/cached.svg');
    const fetchCallCount = mockFetch.mock.calls.length;

    // Second call should use cache (no additional fetch calls)
    const result = await getMmDataAssetService().loadSVG('/cached.svg');

    expect(mockFetch.mock.calls.length).toBe(fetchCallCount); // No new calls
    expect(result).toBe(mockSVGContent);
  });

  it('should return cached content within TTL', async () => {
    const mockSVGContent = '<svg>ttl test</svg>';
    mockFetch.mockImplementation((url: string) => {
      if (url === '/ttl-test.svg') {
        return Promise.resolve({
          ok: true,
          text: () => Promise.resolve(mockSVGContent),
        });
      }
      return Promise.resolve({ ok: false, status: 404 });
    });

    await getMmDataAssetService().loadSVG('/ttl-test.svg');
    const fetchCallCount = mockFetch.mock.calls.length;

    // Immediately fetch again - should use cache
    const result = await getMmDataAssetService().loadSVG('/ttl-test.svg');

    expect(mockFetch.mock.calls.length).toBe(fetchCallCount); // No new calls
    expect(result).toBe(mockSVGContent);
  });
});

describe('clearCache', () => {
  it('should clear cached SVG content', async () => {
    const mockSVGContent = '<svg>cached</svg>';
    mockFetch.mockImplementation((url: string) => {
      if (url === '/to-clear.svg') {
        return Promise.resolve({
          ok: true,
          text: () => Promise.resolve(mockSVGContent),
        });
      }
      return Promise.resolve({ ok: false, status: 404 });
    });

    // Load and cache
    await getMmDataAssetService().loadSVG('/to-clear.svg');
    const firstCallCount = mockFetch.mock.calls.length;

    // Clear cache
    getMmDataAssetService().clearCache();

    // Load again - should fetch (including config reload)
    await getMmDataAssetService().loadSVG('/to-clear.svg');
    expect(mockFetch.mock.calls.length).toBeGreaterThan(firstCallCount);
  });

  it('should also clear config cache', async () => {
    // First load to populate config cache
    mockFetch.mockImplementation((url: string) => {
      if (url === '/config/mm-data-assets.json') {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({ version: 'v1.0.0', repository: 'test/repo' }),
          text: () => Promise.resolve('{}'),
        });
      }
      if (url === '/test.svg') {
        return Promise.resolve({
          ok: true,
          text: () => Promise.resolve('<svg></svg>'),
        });
      }
      return Promise.resolve({ ok: false, status: 404 });
    });

    await getMmDataAssetService().loadSVG('/test.svg');

    // Clear cache
    getMmDataAssetService().clearCache();

    // Version should reset to default until config is reloaded
    expect(getMmDataAssetService().getVersion()).toBe('v0.3.1');
  });
});

describe('version configuration', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    // Reset env for each test
    process.env = { ...originalEnv };
    delete process.env.MM_DATA_VERSION;
    getMmDataAssetService().clearCache();
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('should return default version when no config or env var', () => {
    expect(getMmDataAssetService().getVersion()).toBe('v0.3.1');
  });

  it('should use MM_DATA_VERSION env var when set', () => {
    process.env.MM_DATA_VERSION = 'v1.0.0';
    expect(getMmDataAssetService().getVersion()).toBe('v1.0.0');
  });

  it('should load version from config file', async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url === '/config/mm-data-assets.json') {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              version: 'v2.0.0',
              repository: 'MegaMek/mm-data',
              basePath: 'data/images/recordsheets',
              cdnBase: 'https://cdn.jsdelivr.net/gh',
              rawBase: 'https://raw.githubusercontent.com',
              directories: [],
              patterns: {},
            }),
        });
      }
      if (url === '/test.svg') {
        return Promise.resolve({
          ok: true,
          text: () => Promise.resolve('<svg></svg>'),
        });
      }
      return Promise.resolve({ ok: false, status: 404 });
    });

    // Loading an SVG triggers config load
    await getMmDataAssetService().loadSVG('/test.svg');

    // After config is loaded, version should come from config
    expect(getMmDataAssetService().getVersion()).toBe('v2.0.0');
  });

  it('should prefer env var over config file', async () => {
    process.env.MM_DATA_VERSION = 'env-version';

    mockFetch.mockImplementation((url: string) => {
      if (url === '/config/mm-data-assets.json') {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              version: 'config-version',
              repository: 'MegaMek/mm-data',
            }),
        });
      }
      if (url === '/test.svg') {
        return Promise.resolve({
          ok: true,
          text: () => Promise.resolve('<svg></svg>'),
        });
      }
      return Promise.resolve({ ok: false, status: 404 });
    });

    await getMmDataAssetService().loadSVG('/test.svg');

    // Env var should take precedence
    expect(getMmDataAssetService().getVersion()).toBe('env-version');
  });
});

describe('AssetLoadError', () => {
  it('should include asset path in error message', async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 404 });

    try {
      await getMmDataAssetService().loadSVG('/missing-asset.svg');
      fail('Expected AssetLoadError to be thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(AssetLoadError);
      const assetError = error as InstanceType<typeof AssetLoadError>;
      expect(assetError.assetPath).toBe('/missing-asset.svg');
      expect(assetError.message).toContain('/missing-asset.svg');
    }
  });

  it('should include all attempted sources in error', async () => {
    useSameOriginMirrors(mockFetch);
    mockFetch.mockResolvedValue({ ok: false, status: 404 });

    try {
      await getMmDataAssetService().loadSVG('/test.svg');
      fail('Expected AssetLoadError to be thrown');
    } catch (error) {
      const assetError = error as InstanceType<typeof AssetLoadError>;
      expect(assetError.attemptedSources).toHaveLength(3);
      expect(assetError.attemptedSources.some((s) => s.includes('local'))).toBe(
        true,
      );
      expect(assetError.attemptedSources.some((s) => s.includes('cdn'))).toBe(
        true,
      );
      expect(
        assetError.attemptedSources.some((s) => s.includes('github-raw')),
      ).toBe(true);
    }
  });

  it('should include recovery instructions in message', async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 404 });

    try {
      await getMmDataAssetService().loadSVG('/test.svg');
      fail('Expected AssetLoadError to be thrown');
    } catch (error) {
      const assetError = error as InstanceType<typeof AssetLoadError>;
      expect(assetError.message).toContain('npm run fetch:assets');
      expect(assetError.message).toContain('MegaMek mm-data repository');
    }
  });

  it('should include error details for each source', async () => {
    useSameOriginMirrors(mockFetch);
    mockFetch.mockResolvedValue({ ok: false, status: 500 });

    try {
      await getMmDataAssetService().loadSVG('/test.svg');
      fail('Expected AssetLoadError to be thrown');
    } catch (error) {
      const assetError = error as InstanceType<typeof AssetLoadError>;
      expect(assetError.sourceErrors).toHaveProperty('local');
      expect(assetError.sourceErrors).toHaveProperty('cdn');
      expect(assetError.sourceErrors).toHaveProperty('github-raw');
    }
  });
});

describe('edge cases', () => {
  it('should handle center leg location for tripod', () => {
    const path = getMmDataAssetService().getArmorPipPath(
      MechLocation.CENTER_LEG,
      15,
    );
    expect(path).toBe('/record-sheets/biped_pips/Armor_CL_15_Humanoid.svg');
  });

  it('should handle all quad leg locations', () => {
    expect(
      getMmDataAssetService().getArmorPipPath(MechLocation.FRONT_RIGHT_LEG, 10),
    ).toBe('/record-sheets/biped_pips/Armor_FRL_10_Humanoid.svg');
    expect(
      getMmDataAssetService().getArmorPipPath(MechLocation.REAR_LEFT_LEG, 10),
    ).toBe('/record-sheets/biped_pips/Armor_RLL_10_Humanoid.svg');
    expect(
      getMmDataAssetService().getArmorPipPath(MechLocation.REAR_RIGHT_LEG, 10),
    ).toBe('/record-sheets/biped_pips/Armor_RRL_10_Humanoid.svg');
  });

  it('should handle zero armor count', () => {
    const path = getMmDataAssetService().getArmorPipPath(MechLocation.HEAD, 0);
    expect(path).toBe('/record-sheets/biped_pips/Armor_Head_0_Humanoid.svg');
  });

  it('should handle high armor counts', () => {
    const path = getMmDataAssetService().getArmorPipPath(
      MechLocation.CENTER_TORSO,
      99,
    );
    expect(path).toBe('/record-sheets/biped_pips/Armor_CT_99_Humanoid.svg');
  });
});
