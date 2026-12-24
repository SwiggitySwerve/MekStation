import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { IAdaptedUnit } from '@/engine/types';

import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import {
  readyCanonicalCatalog,
  fetchCanonicalCatalogSnapshot,
} from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import { getCalculationService } from '@/services/construction/CalculationService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { projectCustomCombatSnapshot } from '@/types/contracts/CustomCombatSnapshot';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

import { listCampaignSavedDesigns } from '../listCampaignSavedDesigns';
import {
  listQuickGameSavedDesigns,
  loadQuickGameSavedDesign,
  SavedQuickGameDesignError,
} from '../quickGameSavedDesigns';

jest.mock('@/lib/campaign/readiness/canonicalCatalogAdmission', () => ({
  ...jest.requireActual('@/lib/campaign/readiness/canonicalCatalogAdmission'),
  fetchCanonicalCatalogSnapshot: jest.fn(),
}));
jest.mock('../listCampaignSavedDesigns');
jest.mock('@/engine/adapters/CompendiumAdapter', () => ({
  ...jest.requireActual('@/engine/adapters/CompendiumAdapter'),
  adaptUnit: jest.fn(),
}));
jest.mock('@/services/equipment/EquipmentRegistry', () => ({
  getEquipmentRegistry: jest.fn(),
}));
jest.mock('@/services/equipment/EquipmentLookupService', () => ({
  getEquipmentLookupService: jest.fn(),
}));
jest.mock('@/utils/construction/bvAdapter', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/construction/bvAdapter')
  >('@/utils/construction/bvAdapter');
  return {
    __esModule: true,
    ...actual,
    calculateUnitBV: jest.fn((source: unknown) =>
      actual.calculateUnitBV(source),
    ),
  };
});

const catalog = jest.mocked(fetchCanonicalCatalogSnapshot);
const list = jest.mocked(listCampaignSavedDesigns);
const mockedAdaptUnit = jest.mocked(adaptUnit);
const mockedGetEquipmentRegistry = jest.mocked(getEquipmentRegistry);
const mockedGetEquipmentLookupService = jest.mocked(getEquipmentLookupService);
const mockedCalculateUnitBV = jest.mocked(calculateUnitBV);

function loadCanonicalJson(relativePath: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(path.join(process.cwd(), relativePath), 'utf8'),
  ) as Record<string, unknown>;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockedGetEquipmentRegistry.mockReturnValue({
    initialize: jest.fn().mockResolvedValue('ready'),
    getError: jest.fn().mockReturnValue(null),
  } as unknown as ReturnType<typeof getEquipmentRegistry>);
  mockedGetEquipmentLookupService.mockReturnValue({
    initialize: jest.fn().mockResolvedValue(undefined),
  } as unknown as ReturnType<typeof getEquipmentLookupService>);
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('only returns references admitted by the server combat catalog', async () => {
  const eligible = {
    id: 'custom-valid',
    name: 'Saved Biped',
    tonnage: 70,
    unitType: 'BattleMech',
  };
  list.mockResolvedValue([
    eligible,
    { id: 'local-draft', name: 'Local only', tonnage: 70 },
    {
      id: 'custom-quad',
      name: 'Refused by the server',
      tonnage: 70,
      unitType: 'BattleMech',
    },
  ]);
  catalog.mockResolvedValue(
    readyCanonicalCatalog(['atlas-as7-d'], [eligible.id]),
  );
  expect(await listQuickGameSavedDesigns()).toEqual([eligible]);
});

it('lists a saved vehicle and fighter under the reference that launches them', async () => {
  const row = { name: 'Saved', tonnage: 60 };
  list.mockResolvedValue([
    { ...row, id: 'custom-tank', unitType: 'Vehicle' },
    { ...row, id: 'custom-fighter', unitType: 'Aerospace' },
    { ...row, id: 'custom-platoon', unitType: 'Infantry' },
  ]);
  catalog.mockResolvedValue(
    readyCanonicalCatalog(
      ['atlas-as7-d'],
      ['vehicles:custom-tank', 'aerospace:custom-fighter'],
    ),
  );
  expect((await listQuickGameSavedDesigns()).map(({ id }) => id)).toEqual([
    'vehicles:custom-tank',
    'aerospace:custom-fighter',
  ]);
});

it('refuses unavailable custom eligibility even when canonical catalog remains ready', async () => {
  list.mockResolvedValue([]);
  catalog.mockResolvedValue(readyCanonicalCatalog(['atlas-as7-d']));
  await expect(listQuickGameSavedDesigns()).rejects.toThrow('unavailable');
});

describe('loadQuickGameSavedDesign live calculateUnitBV path', () => {
  it('uses authoritative live calculateUnitBV for a saved BattleMech without mech-only CalculationService', async () => {
    const raw = loadCanonicalJson(
      'public/data/units/battlemechs/3-succession-wars/standard/Marauder MAD-3R.json',
    );
    const snapshot = projectCustomCombatSnapshot({
      ...raw,
      id: 'custom-marauder',
    });
    expect(snapshot).not.toBeNull();

    const calcServiceSpy = jest.spyOn(
      getCalculationService(),
      'calculateBattleValue',
    );
    mockedAdaptUnit.mockResolvedValue({
      id: 'custom-marauder',
      armor: { center_torso: 35 },
      structure: { center_torso: 23 },
      walkMP: 4,
      customUnitDefinition: snapshot!,
    } as unknown as IAdaptedUnit);

    const request = await loadQuickGameSavedDesign('custom-marauder');

    expect(calcServiceSpy).not.toHaveBeenCalled();
    expect(request.bv).toBe(calculateUnitBV(snapshot!));
    expect(request.bv).toBe(1363);
    expect(request.chassis).toBe('Marauder');
    expect(request.variant).toBe('MAD-3R');
    expect(request.name).toBe('Marauder MAD-3R');
    expect(request.tonnage).toBe(75);
  });

  it('computes live calculateUnitBV for a saved combat vehicle design', async () => {
    const raw = loadCanonicalJson(
      'public/data/units/vehicles/AC-2 Carrier.json',
    );
    const snapshot = projectCustomCombatSnapshot({
      ...raw,
      id: 'custom-ac2-carrier',
      family: 'vehicles',
    });
    expect(snapshot).not.toBeNull();

    mockedAdaptUnit.mockResolvedValue({
      id: 'custom-ac2-carrier',
      armor: { front: 12 },
      structure: { front: 6 },
      walkMP: 3,
      bv: calculateUnitBV(snapshot!),
      customUnitDefinition: snapshot!,
    } as unknown as IAdaptedUnit);

    const request = await loadQuickGameSavedDesign(
      'vehicles:custom-ac2-carrier',
    );

    expect(request.bv).toBe(calculateUnitBV(snapshot!));
    expect(request.bv).toBeGreaterThan(0);
    expect(request.chassis).toBe('AC/2 Carrier');
    expect(request.name).toBe('AC/2 Carrier');
    expect(request.tonnage).toBe(60);
  });

  it('computes live calculateUnitBV for a saved aerospace design', async () => {
    const raw = loadCanonicalJson(
      'public/data/units/aerospace/Ahab AHB-443.json',
    );
    const snapshot = projectCustomCombatSnapshot({
      ...raw,
      id: 'custom-ahab',
      family: 'aerospace',
    });
    expect(snapshot).not.toBeNull();

    mockedAdaptUnit.mockResolvedValue({
      id: 'custom-ahab',
      armor: { nose: 84 },
      structure: { si: 9 },
      walkMP: 5,
      bv: calculateUnitBV(snapshot!),
      customUnitDefinition: snapshot!,
    } as unknown as IAdaptedUnit);

    const request = await loadQuickGameSavedDesign('aerospace:custom-ahab');

    expect(request.bv).toBe(calculateUnitBV(snapshot!));
    expect(request.bv).toBeGreaterThan(0);
    expect(request.chassis).toBe('Ahab');
    expect(request.variant).toBe('AHB-443');
    expect(request.name).toBe('Ahab AHB-443');
    expect(request.tonnage).toBe(90);
  });

  it('preserves a saved design with legitimate 0 BV', async () => {
    const raw = loadCanonicalJson(
      'public/data/units/vehicles/AC-2 Carrier.json',
    );
    const snapshot = projectCustomCombatSnapshot({
      ...raw,
      id: 'custom-zero-bv',
      family: 'vehicles',
    });
    expect(snapshot).not.toBeNull();

    mockedCalculateUnitBV.mockReturnValueOnce(0);
    mockedAdaptUnit.mockResolvedValue({
      id: 'custom-zero-bv',
      armor: { front: 0 },
      structure: { front: 6 },
      walkMP: 3,
      bv: 0,
      customUnitDefinition: snapshot!,
    } as unknown as IAdaptedUnit);

    const request = await loadQuickGameSavedDesign('vehicles:custom-zero-bv');
    expect(request.bv).toBe(0);
  });

  it('propagates a rejected live calculation even if the adapted snapshot reports zero', async () => {
    const raw = loadCanonicalJson(
      'public/data/units/vehicles/AC-2 Carrier.json',
    );
    const snapshot = projectCustomCombatSnapshot({
      ...raw,
      id: 'custom-zero-bv-adapted',
      family: 'vehicles',
    });
    expect(snapshot).not.toBeNull();

    mockedCalculateUnitBV.mockImplementationOnce(() => {
      throw new Error('Invalid Vehicle BV: 0');
    });
    mockedAdaptUnit.mockResolvedValue({
      id: 'custom-zero-bv-adapted',
      armor: { front: 0 },
      structure: { front: 6 },
      walkMP: 3,
      bv: 0,
      customUnitDefinition: snapshot!,
    } as unknown as IAdaptedUnit);

    await expect(
      loadQuickGameSavedDesign('vehicles:custom-zero-bv-adapted'),
    ).rejects.toThrow(
      'Unable to calculate Battle Value for saved design: Invalid Vehicle BV: 0',
    );
  });

  it('fails closed with SavedQuickGameDesignError when live BV is missing or invalid (never free)', async () => {
    const raw = loadCanonicalJson(
      'public/data/units/battlemechs/3-succession-wars/standard/Marauder MAD-3R.json',
    );
    const snapshot = projectCustomCombatSnapshot({
      ...raw,
      id: 'custom-broken-bv',
    });
    expect(snapshot).not.toBeNull();

    mockedCalculateUnitBV.mockImplementationOnce(() => {
      throw new Error('Missing required BV fact: armor');
    });
    mockedAdaptUnit.mockResolvedValue({
      id: 'custom-broken-bv',
      armor: { center_torso: 35 },
      structure: { center_torso: 23 },
      walkMP: 4,
      customUnitDefinition: snapshot!,
    } as unknown as IAdaptedUnit);

    await expect(loadQuickGameSavedDesign('custom-broken-bv')).rejects.toThrow(
      SavedQuickGameDesignError,
    );
  });
});
