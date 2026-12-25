/**
 * Pins the equipment registry's readiness contract on failed and partial loads.
 *
 * A failed or partial catalog fetch must NEVER mark the registry ready, must
 * expose an error state readers can display, must cause heat reads to throw
 * EquipmentRegistryNotReadyError instead of returning silent 0 weapon heat,
 * and must retry cleanly on the next initialize().
 */

import type { IEditableMech } from '@/services/construction/editableMech.types';

import { CalculationService } from '@/services/construction/CalculationService';
import { EquipmentRegistryNotReadyError } from '@/services/equipment/EquipmentRegistryNotReadyError';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { TechBase } from '@/types/enums/TechBase';
import { disableTestMode, enableTestMode } from '@/utils/logger';

import { isMountedEquipmentCatalogReady } from '../catalogMountedEquipment';
import {
  getEquipmentLoader,
  resetEquipmentLoader,
} from '../EquipmentLoaderService';
import {
  getEquipmentLookupService,
  resetEquipmentLookupService,
} from '../EquipmentLookupService';
import {
  getEquipmentRegistry,
  resetEquipmentRegistry,
} from '../EquipmentRegistry';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/equipmentFetchReader.test-helpers',
  ).fetchEquipmentJson,
}));

interface ControlledResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}

const laserWeapon = {
  id: 'medium-laser',
  name: 'Medium Laser',
  category: 'Energy',
  subType: 'Laser',
  techBase: 'INNER_SPHERE',
  rulesLevel: 'INTRODUCTORY',
  damage: 5,
  heat: 3,
  ranges: { minimum: 0, short: 3, medium: 6, long: 9 },
  weight: 1,
  criticalSlots: 1,
  costCBills: 40000,
  battleValue: 46,
  introductionYear: 2470,
};

const ppcWeapon = {
  id: 'ppc',
  name: 'PPC',
  category: 'Energy',
  subType: 'PPC',
  techBase: 'INNER_SPHERE',
  rulesLevel: 'INTRODUCTORY',
  damage: 10,
  heat: 10,
  ranges: { minimum: 3, short: 6, medium: 12, long: 18 },
  weight: 7,
  criticalSlots: 3,
  costCBills: 200000,
  battleValue: 176,
  introductionYear: 2460,
};

const twoFileIndex = {
  files: {
    weapons: {
      laser: 'weapons/energy-laser.json',
      ppc: 'weapons/energy-ppc.json',
    },
    ammunition: {},
    electronics: {},
    miscellaneous: {},
  },
};

function okJson(payload: unknown): ControlledResponse {
  return { ok: true, status: 200, json: async () => payload };
}

function failStatus(status: number): ControlledResponse {
  return { ok: false, status, json: async () => undefined };
}

function makeMechWithPpc(): IEditableMech {
  return {
    id: 'test-mech',
    chassis: 'Test',
    variant: 'TST-1',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    walkMP: 4,
    engineRating: 200,
    engineType: EngineType.STANDARD,
    structureType: InternalStructureType.STANDARD,
    gyroType: GyroType.STANDARD,
    cockpitType: CockpitType.STANDARD,
    heatSinkType: HeatSinkType.SINGLE,
    heatSinkCount: 10,
    armorType: ArmorTypeEnum.STANDARD,
    armorAllocation: {
      head: 9,
      centerTorso: 20,
      centerTorsoRear: 6,
      leftTorso: 15,
      leftTorsoRear: 5,
      rightTorso: 15,
      rightTorsoRear: 5,
      leftArm: 10,
      rightArm: 10,
      leftLeg: 14,
      rightLeg: 14,
    },
    equipment: [
      {
        equipmentId: 'ppc',
        location: 'rightArm',
        slotIndex: 0,
      },
    ],
    isDirty: false,
  };
}

describe('EquipmentRegistry failed and partial load handling', () => {
  const originalFetch = global.fetch;
  let errorSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    resetEquipmentLoader();
    resetEquipmentRegistry();
    resetEquipmentLookupService();
    enableTestMode();
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    errorSpy.mockRestore();
    warnSpy.mockRestore();
    disableTestMode();
  });

  it('stays not-ready on a partial load, refuses silent heat, and recovers on retry', async () => {
    let failPpc = true;
    global.fetch = jest.fn(
      async (url: string | URL): Promise<ControlledResponse> => {
        const request = String(url);
        if (request.endsWith('/index.json')) {
          return okJson(twoFileIndex);
        }
        if (request.endsWith('/weapons/energy-laser.json')) {
          return okJson({ items: [laserWeapon] });
        }
        if (request.endsWith('/weapons/energy-ppc.json')) {
          return failPpc ? failStatus(503) : okJson({ items: [ppcWeapon] });
        }
        throw new Error(`Unexpected request: ${request}`);
      },
    ) as unknown as typeof fetch;

    const registry = getEquipmentRegistry();
    const firstOutcome = await registry.initialize();

    expect(firstOutcome).toBe('failed');
    expect(registry.isReady()).toBe(false);
    expect(registry.getError()).toBeInstanceOf(Error);
    expect(registry.getError()?.message).toContain('weapons/energy-ppc.json');

    // Heat reads must throw EquipmentRegistryNotReadyError instead of silently
    // computing 0 weapon heat against the partial catalog.
    const calc = new CalculationService();
    const mech = makeMechWithPpc();
    expect(() => calc.calculateHeatProfile(mech)).toThrow(
      EquipmentRegistryNotReadyError,
    );

    // Once the failing file recovers, the next initialize() retries and succeeds.
    failPpc = false;
    const retryOutcome = await registry.initialize();

    expect(retryOutcome).toBe('ready');
    expect(registry.isReady()).toBe(true);
    expect(registry.getError()).toBeNull();

    const heat = calc.calculateHeatProfile(mech);
    expect(heat.alphaStrikeHeat).toBe(10);
    expect(heat.heatGenerated).toBe(12);
  });

  it('counts a missing index.json as a failure even if default files would otherwise succeed', async () => {
    let failIndex = true;
    global.fetch = jest.fn(
      async (url: string | URL): Promise<ControlledResponse> => {
        const request = String(url);
        if (request.endsWith('/index.json')) {
          return failIndex ? failStatus(503) : okJson(twoFileIndex);
        }
        if (request.endsWith('/weapons/energy-ppc.json')) {
          return okJson({ items: [ppcWeapon] });
        }
        return okJson({ items: [laserWeapon] });
      },
    ) as unknown as typeof fetch;

    const registry = getEquipmentRegistry();
    const firstOutcome = await registry.initialize();

    expect(firstOutcome).toBe('failed');
    expect(registry.isReady()).toBe(false);
    expect(registry.getError()?.message).toContain('index.json');

    const calc = new CalculationService();
    expect(() => calc.calculateHeatProfile(makeMechWithPpc())).toThrow(
      EquipmentRegistryNotReadyError,
    );

    failIndex = false;
    const retryOutcome = await registry.initialize();
    expect(retryOutcome).toBe('ready');
    expect(registry.isReady()).toBe(true);
    expect(registry.getError()).toBeNull();
  });

  it('stays not-ready when every equipment fetch throws a network error', async () => {
    global.fetch = jest.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;

    const registry = getEquipmentRegistry();
    const outcome = await registry.initialize();

    expect(outcome).toBe('failed');
    expect(registry.isReady()).toBe(false);
    expect(registry.getError()).toBeInstanceOf(Error);

    const calc = new CalculationService();
    expect(() => calc.calculateHeatProfile(makeMechWithPpc())).toThrow(
      EquipmentRegistryNotReadyError,
    );
  });

  // A loaded index.json that omits a category (or lists it as a non-object)
  // cannot say which files make the catalog complete, so it must not be
  // completed from a built-in file list.
  it.each([
    [
      'missing weapons',
      { files: { ammunition: {}, electronics: {}, miscellaneous: {} } },
    ],
    [
      'non-object miscellaneous',
      {
        files: {
          weapons: { laser: 'weapons/energy-laser.json' },
          ammunition: {},
          electronics: {},
          miscellaneous: 'miscellaneous/other.json',
        },
      },
    ],
  ])(
    'fails on an index.json with %s instead of using default file lists',
    async (_label, index) => {
      const requests: string[] = [];
      global.fetch = jest.fn(
        async (url: string | URL): Promise<ControlledResponse> => {
          const request = String(url);
          requests.push(request);
          if (request.endsWith('/index.json')) return okJson(index);
          return okJson({ items: [laserWeapon] });
        },
      ) as unknown as typeof fetch;

      const registry = getEquipmentRegistry();
      const outcome = await registry.initialize();

      expect(outcome).toBe('failed');
      expect(registry.isReady()).toBe(false);
      expect(registry.getError()?.message).toContain('index.json');
      expect(requests).toHaveLength(1);
    },
  );

  it('fails an index.json whose four categories are present but list no items', async () => {
    global.fetch = jest.fn(
      async (url: string | URL): Promise<ControlledResponse> => {
        const request = String(url);
        if (request.endsWith('/index.json')) {
          return okJson({
            files: {
              weapons: {},
              ammunition: {},
              electronics: {},
              miscellaneous: {},
            },
          });
        }
        throw new Error(`Unexpected request: ${request}`);
      },
    ) as unknown as typeof fetch;

    const registry = getEquipmentRegistry();
    const outcome = await registry.initialize();

    expect(outcome).toBe('failed');
    expect(registry.isReady()).toBe(false);
    expect(registry.getError()?.message).toContain(
      'equipment catalog files list no items (0 loaded)',
    );
    expect(getEquipmentLoader().getIsLoaded()).toBe(false);
  });

  it('stops being ready when the loader drops its catalog after a ready load', async () => {
    global.fetch = jest.fn(
      async (url: string | URL): Promise<ControlledResponse> => {
        const request = String(url);
        if (request.endsWith('/index.json')) return okJson(twoFileIndex);
        if (request.endsWith('/weapons/energy-laser.json')) {
          return okJson({ items: [laserWeapon] });
        }
        return okJson({ items: [ppcWeapon] });
      },
    ) as unknown as typeof fetch;

    const registry = getEquipmentRegistry();
    expect(await registry.initialize()).toBe('ready');
    expect(isMountedEquipmentCatalogReady()).toBe(true);

    getEquipmentLoader().clear();

    expect(registry.isReady()).toBe(false);
    expect(isMountedEquipmentCatalogReady()).toBe(false);
  });

  it('lets EquipmentLookupService retry after a failed initialize()', async () => {
    let failIndex = true;
    global.fetch = jest.fn(
      async (url: string | URL): Promise<ControlledResponse> => {
        const request = String(url);
        if (request.endsWith('/index.json')) {
          return failIndex ? failStatus(503) : okJson(twoFileIndex);
        }
        if (request.endsWith('/weapons/energy-laser.json')) {
          return okJson({ items: [laserWeapon] });
        }
        return okJson({ items: [ppcWeapon] });
      },
    ) as unknown as typeof fetch;

    const lookup = getEquipmentLookupService();
    await lookup.initialize();
    expect(lookup.isInitialized()).toBe(false);
    expect(lookup.getLoadResult()?.success).toBe(false);

    failIndex = false;
    await lookup.initialize();
    expect(lookup.isInitialized()).toBe(true);
    expect(lookup.getLoadResult()?.success).toBe(true);
    expect(lookup.getDataSource()).toBe('json');
  });

  it('shares one load between concurrent initialize() calls', async () => {
    let indexFetches = 0;
    global.fetch = jest.fn(
      async (url: string | URL): Promise<ControlledResponse> => {
        const request = String(url);
        if (request.endsWith('/index.json')) {
          indexFetches += 1;
          return okJson(twoFileIndex);
        }
        if (request.endsWith('/weapons/energy-laser.json')) {
          return okJson({ items: [laserWeapon] });
        }
        return okJson({ items: [ppcWeapon] });
      },
    ) as unknown as typeof fetch;

    const registry = getEquipmentRegistry();
    const outcomes = await Promise.all([
      registry.initialize(),
      registry.initialize(),
    ]);

    expect(outcomes).toEqual(['ready', 'ready']);
    expect(indexFetches).toBe(1);
  });
});
