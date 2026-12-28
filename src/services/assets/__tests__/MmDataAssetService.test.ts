/**
 * MmDataAssetService Tests
 *
 * Tests for the MegaMek data asset loading service.
 * Tests cover SVG loading, caching, path generation, and configuration management.
 */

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

describe('getArmorPipPath', () => {
  it.each([
    ['LT', 24, 'Armor_LT_24'],
    ['RT', 24, 'Armor_RT_24'],
    ['LL', 20, 'Armor_LLeg_20'],
    ['RL', 20, 'Armor_RLeg_20'],
    ['HD', 9, 'Armor_Head_9'],
    ['CT', 35, 'Armor_CT_35'],
    ['LA', 16, 'Armor_LArm_16'],
    ['RA', 16, 'Armor_RArm_16'],
    ['FLL', 10, 'Armor_FLL_10'],
  ])(
    'should generate the path for %s at %d points',
    (location, points, file) => {
      const path = getMmDataAssetService().getArmorPipPath(location, points);
      expect(path).toBe(`/record-sheets/biped_pips/${file}_Humanoid.svg`);
    },
  );

  it('should generate correct path with rear suffix when isRear is true', () => {
    const path = getMmDataAssetService().getArmorPipPath('CT', 12, true);
    expect(path).toBe('/record-sheets/biped_pips/Armor_CT_R_12_Humanoid.svg');
  });
});

describe('getStructurePipPath', () => {
  it.each([
    [50, 'HD'],
    [75, 'CT'],
    [100, 'LA'],
    [85, 'RT'],
  ])('should generate the path for a %d-ton %s', (tonnage, location) => {
    const path = getMmDataAssetService().getStructurePipPath(tonnage, location);
    expect(path).toBe(
      `/record-sheets/biped_pips/BipedIS${tonnage}_${location}.svg`,
    );
  });
});

describe('getRecordSheetTemplatePath', () => {
  it.each([
    [MechConfiguration.BIPED, undefined, 'templates_us/mek_biped'],
    [MechConfiguration.BIPED, PaperSize.A4, 'templates_iso/mek_biped'],
    [MechConfiguration.QUAD, undefined, 'templates_us/mek_quad'],
    [MechConfiguration.QUAD, PaperSize.A4, 'templates_iso/mek_quad'],
    [MechConfiguration.TRIPOD, undefined, 'templates_us/mek_tripod'],
    [MechConfiguration.LAM, undefined, 'templates_us/mek_lam'],
    [MechConfiguration.QUADVEE, undefined, 'templates_us/mek_quadvee'],
  ])(
    'should return the %s template path on %s paper',
    (config, paper, file) => {
      const path = getMmDataAssetService().getRecordSheetTemplatePath(
        config,
        paper,
      );
      expect(path).toBe(`/record-sheets/${file}_default.svg`);
    },
  );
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

    expect(mockFetch).toHaveBeenCalledWith('/test/path.svg');
    expect(result).toBe(mockSVGContent);
  });

  it('should fall back to CDN when local fails', async () => {
    useSameOriginMirrors(mockFetch);
    const mockSVGContent = '<svg>from cdn</svg>';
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
    const path = getMmDataAssetService().getArmorPipPath('CL', 15);
    expect(path).toBe('/record-sheets/biped_pips/Armor_CL_15_Humanoid.svg');
  });

  it('should handle all quad leg locations', () => {
    expect(getMmDataAssetService().getArmorPipPath('FRL', 10)).toBe(
      '/record-sheets/biped_pips/Armor_FRL_10_Humanoid.svg',
    );
    expect(getMmDataAssetService().getArmorPipPath('RLL', 10)).toBe(
      '/record-sheets/biped_pips/Armor_RLL_10_Humanoid.svg',
    );
    expect(getMmDataAssetService().getArmorPipPath('RRL', 10)).toBe(
      '/record-sheets/biped_pips/Armor_RRL_10_Humanoid.svg',
    );
  });
});
