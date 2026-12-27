import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import * as fs from 'fs';
import * as path from 'path';
import React from 'react';

import type { IForce } from '@/types/force';
import type { IUnitIndexEntry, UnitFamily } from '@/types/unit/UnitIndex';

import ForceDetailPage from '@/pages-modules/gameplay/forces/detail/ForceDetailPage';
import {
  buildAvailableUnits,
  buildUnitMap,
  getAssignedUnitIds,
  withBattleValues,
} from '@/pages-modules/gameplay/forces/detail/ForceDetailPage.helpers';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { unitSearchService } from '@/services/units/UnitSearchService';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import { ForcePosition, ForceStatus, ForceType } from '@/types/force';
import { ICustomUnitIndexEntry } from '@/types/persistence/UnitPersistence';
import { Era } from '@/types/temporal/Era';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

const mockShowToast = jest.fn();
const mockPush = jest.fn();

const mockAssignUnit = jest.fn();
let activeForce: IForce;

const forceState = {
  loadForces: jest.fn().mockResolvedValue(undefined),
  getForce: jest.fn(() => activeForce),
  updateForce: jest.fn(),
  deleteForce: jest.fn(),
  validateForce: jest.fn().mockResolvedValue(null),
  assignPilot: jest.fn(),
  assignUnit: mockAssignUnit,
  clearAssignment: jest.fn(),
  swapAssignments: jest.fn(),
  isLoading: false,
  error: null,
  clearError: jest.fn(),
};

const pilotState = {
  loadPilots: jest.fn().mockResolvedValue(undefined),
  pilots: [],
};

jest.mock('next/router', () => ({
  useRouter: () => ({ query: { id: 'force-1' }, push: mockPush }),
}));

jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

jest.mock('@/stores/useForceStore', () => ({
  useForceSelector: (selector: (state: typeof forceState) => unknown) =>
    selector(forceState),
}));

jest.mock('@/stores/usePilotStore', () => ({
  usePilotSelector: (selector: (state: typeof pilotState) => unknown) =>
    selector(pilotState),
}));

const battlemechIndex = JSON.parse(
  fs.readFileSync(
    path.join(process.cwd(), 'public/data/units/battlemechs/index.json'),
    'utf8',
  ),
) as { units: Array<Record<string, unknown>> };

const aerospaceIndex = JSON.parse(
  fs.readFileSync(
    path.join(process.cwd(), 'public/data/units/aerospace/index.json'),
    'utf8',
  ),
) as { units: Array<Record<string, unknown>> };

const realBattleMechTomahawk = battlemechIndex.units.find(
  (row) => row.id === 'tomahawk-c',
);
const realAerospaceTomahawk = aerospaceIndex.units.find(
  (row) => row.id === 'tomahawk-c',
);
const realAtlas = battlemechIndex.units.find((row) => row.id === 'atlas-as7-d');

if (!realBattleMechTomahawk || !realAerospaceTomahawk || !realAtlas) {
  throw new Error('Expected shipped catalog entries');
}

describe('ForceDetailPage helpers — family identity and explicit BV absence', () => {
  const mechTomahawk: IUnitIndexEntry = {
    id: 'tomahawk-c',
    name: 'Tomahawk C',
    chassis: 'Tomahawk',
    variant: 'C',
    tonnage: 100,
    techBase: TechBase.CLAN,
    weightClass: WeightClass.ASSAULT,
    unitType: UnitType.BATTLEMECH,
    filePath:
      '/data/units/battlemechs/4-clan-invasion/advanced/Tomahawk C.json',
  };

  const aeroTomahawk: IUnitIndexEntry = {
    id: 'tomahawk-c',
    family: 'aerospace',
    name: "Tomahawk 'C'",
    chassis: 'Tomahawk',
    variant: "'C'",
    tonnage: 45,
    techBase: TechBase.CLAN,
    weightClass: WeightClass.LIGHT,
    unitType: UnitType.AEROSPACE,
    filePath: "/data/units/aerospace/Tomahawk 'C'.json",
  };

  const customVehicleTomahawk: IUnitIndexEntry = {
    id: 'tomahawk-c',
    family: 'vehicles',
    name: 'Tomahawk Tank-C',
    chassis: 'Tomahawk',
    variant: 'Tank-C',
    tonnage: 60,
    techBase: TechBase.INNER_SPHERE,
    weightClass: WeightClass.HEAVY,
    unitType: UnitType.VEHICLE,
    filePath: '',
  };

  const zeroBVInfantry: IUnitIndexEntry = {
    id: 'custom-inf-zero',
    family: 'infantry',
    name: 'Zero BV Platoon',
    chassis: 'Zero BV',
    variant: 'Platoon',
    tonnage: 0,
    bv: 0,
    techBase: TechBase.INNER_SPHERE,
    weightClass: WeightClass.LIGHT,
    unitType: UnitType.INFANTRY,
    filePath: '',
  };

  it('keys buildUnitMap and buildAvailableUnits by canonical reference without colliding duplicate IDs or fabricating 0 BV', () => {
    const entries = [
      mechTomahawk,
      aeroTomahawk,
      customVehicleTomahawk,
      zeroBVInfantry,
    ];

    const unitMap = buildUnitMap(entries);
    expect(unitMap.size).toBe(4);
    expect(unitMap.get('tomahawk-c')).toEqual({
      name: 'Tomahawk C',
      tonnage: 100,
    });
    expect(unitMap.get('tomahawk-c')?.bv).toBeUndefined();
    expect(unitMap.get('aerospace:tomahawk-c')).toEqual({
      name: "Tomahawk 'C'",
      tonnage: 45,
    });
    expect(unitMap.get('aerospace:tomahawk-c')?.bv).toBeUndefined();
    expect(unitMap.get('vehicles:tomahawk-c')).toEqual({
      name: 'Tomahawk Tank-C',
      tonnage: 60,
    });
    expect(unitMap.get('infantry:custom-inf-zero')).toEqual({
      name: 'Zero BV Platoon',
      bv: 0,
      tonnage: 0,
    });

    const available = buildAvailableUnits(entries);
    expect(available.map((u) => u.id)).toEqual([
      'tomahawk-c',
      'aerospace:tomahawk-c',
      'vehicles:tomahawk-c',
      'infantry:custom-inf-zero',
    ]);
    expect(available[0].bv).toBeUndefined();
    expect(available[1].bv).toBeUndefined();
    expect(available[3].bv).toBe(0);
  });

  it('adds the Battle Values by family, and keeps the value a unit has', () => {
    const units = withBattleValues(
      [mechTomahawk, aeroTomahawk, zeroBVInfantry],
      {
        'tomahawk-c': 2951,
        'aerospace:tomahawk-c': 1234,
        'infantry:custom-inf-zero': 7,
      },
    );
    expect(units.map(({ bv }) => bv)).toEqual([2951, 1234, 0]);
    expect(withBattleValues([mechTomahawk], {})).toEqual([mechTomahawk]);
  });

  it('says that a design is Mixed, Clan or Inner Sphere', () => {
    const available = buildAvailableUnits([
      { ...mechTomahawk, techBase: TechBase.INNER_SPHERE, isMixedTech: true },
      mechTomahawk,
      { ...mechTomahawk, techBase: TechBase.INNER_SPHERE },
    ]);
    expect(available.map(({ techBase }) => techBase)).toEqual([
      'Mixed',
      'Clan',
      'IS',
    ]);
  });

  it('normalizes legacy and qualified assignment references in getAssignedUnitIds', () => {
    const force = {
      id: 'force-1',
      name: 'Mixed Lance',
      forceType: ForceType.Lance,
      status: ForceStatus.Active,
      childIds: [],
      assignments: [
        {
          id: 'a1',
          unitId: 'battlemechs:tomahawk-c',
          pilotId: null,
          position: ForcePosition.Lead,
          slot: 1,
        },
        {
          id: 'a2',
          unitId: 'aerospace:tomahawk-c',
          pilotId: null,
          position: ForcePosition.Member,
          slot: 2,
        },
        {
          id: 'a3',
          unitId: 'custom-1',
          pilotId: null,
          position: ForcePosition.Member,
          slot: 3,
        },
      ],
    } as unknown as IForce;

    expect(getAssignedUnitIds(force)).toEqual([
      'tomahawk-c',
      'aerospace:tomahawk-c',
      'custom-1',
    ]);
  });

  it('throws explicitly on invalid family, family/unitType conflict, or invalid BV', () => {
    expect(() =>
      buildUnitMap([{ ...mechTomahawk, family: 'starships' as UnitFamily }]),
    ).toThrow(/invalid unit family/i);

    expect(() =>
      buildAvailableUnits([{ ...aeroTomahawk, id: 'vehicles:tomahawk-c' }]),
    ).toThrow(/conflicts with requested family/i);

    expect(() => buildUnitMap([{ ...aeroTomahawk, id: 'aerospace:' }])).toThrow(
      /requires an id/i,
    );

    expect(() => buildUnitMap([{ ...mechTomahawk, bv: Number.NaN }])).toThrow(
      /invalid bv/i,
    );

    expect(() => buildAvailableUnits([{ ...mechTomahawk, bv: -10 }])).toThrow(
      /invalid bv/i,
    );
  });
});

describe('ForceDetailPage — live production search + detail integration', () => {
  let originalFetch: typeof globalThis.fetch;
  let listSpy: jest.SpyInstance;
  let battleValues: Record<string, number>;

  beforeEach(async () => {
    jest.clearAllMocks();
    originalFetch = globalThis.fetch;
    battleValues = {};
    resetCanonicalUnitService();

    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost').pathname;
      if (url === '/api/catalog') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, data: battleValues }),
        } as Response;
      }
      if (url === '/data/units/battlemechs/index.json') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            version: 'real',
            units: [realBattleMechTomahawk, realAtlas],
          }),
        } as Response;
      }
      if (url === '/data/units/aerospace/index.json') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            version: 'real',
            units: [realAerospaceTomahawk],
          }),
        } as Response;
      }
      return { ok: false, status: 404, json: async () => null } as Response;
    }) as typeof fetch;

    const customRows: Array<ICustomUnitIndexEntry & { family?: UnitFamily }> = [
      {
        id: 'custom-tank-1',
        family: 'vehicles',
        chassis: 'Schrek',
        variant: 'Custom-V1',
        tonnage: 80,
        techBase: TechBase.INNER_SPHERE,
        era: Era.LATE_SUCCESSION_WARS,
        rulesLevel: RulesLevel.STANDARD,
        unitType: UnitType.VEHICLE,
        weightClass: WeightClass.ASSAULT,
        currentVersion: 1,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'custom-aero-2',
        family: 'aerospace',
        chassis: 'Stuka',
        variant: 'Custom-A2',
        tonnage: 100,
        techBase: TechBase.INNER_SPHERE,
        era: Era.CLAN_INVASION,
        rulesLevel: RulesLevel.STANDARD,
        unitType: UnitType.AEROSPACE,
        weightClass: WeightClass.HEAVY,
        currentVersion: 1,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    listSpy = jest
      .spyOn(customUnitApiService, 'list')
      .mockResolvedValue(customRows);

    // Ensure singleton search index starts fresh for each test
    await unitSearchService.rebuildIndex();

    mockAssignUnit.mockResolvedValue(true);
    activeForce = {
      id: 'force-1',
      name: 'Combined Arms Lance',
      forceType: ForceType.Lance,
      status: ForceStatus.Active,
      childIds: [],
      assignments: [
        {
          id: 'slot-1',
          unitId: 'tomahawk-c',
          pilotId: null,
          position: ForcePosition.Commander,
          slot: 1,
        },
        {
          id: 'slot-2',
          unitId: 'aerospace:tomahawk-c',
          pilotId: null,
          position: ForcePosition.Lead,
          slot: 2,
        },
        {
          id: 'slot-3',
          unitId: 'vehicles:custom-tank-1',
          pilotId: null,
          position: ForcePosition.Member,
          slot: 3,
        },
        {
          id: 'slot-4',
          unitId: null,
          pilotId: null,
          position: ForcePosition.Scout,
          slot: 4,
        },
      ],
      stats: {
        complete: true,
        missingUnits: [],
        totalBV: 5400,
        totalTonnage: 225,
        assignedPilots: 0,
        assignedUnits: 3,
        emptySlots: 1,
        averageSkill: null,
      },
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
    resetCanonicalUnitService();
  });

  it('shows the Battle Values of the unit database in the slots and the picker', async () => {
    battleValues = { 'atlas-as7-d': 1897, 'aerospace:tomahawk-c': 1234 };
    render(<ForceDetailPage />);

    expect(await screen.findByText('1,234 BV')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Select Unit' }));
    const atlas = await screen.findByRole('button', { name: /Atlas AS7-D/ });
    expect(atlas).toHaveTextContent('1,897');
  });

  it('renders both tomahawk-c families and custom non-Mech slots distinctly, and selects qualified non-Mech references in UnitSelector without fabricating 0 BV', async () => {
    render(<ForceDetailPage />);

    // Observe actual production ForceBuilder + AssignmentSlot outputs for all 3 assigned families
    await waitFor(() => {
      expect(screen.getByText('Tomahawk C')).toBeInTheDocument();
    });
    expect(screen.getByText('100t')).toBeInTheDocument();
    expect(screen.getByText("Tomahawk 'C'")).toBeInTheDocument();
    expect(screen.getByText('45t')).toBeInTheDocument();
    expect(screen.getByText('Schrek Custom-V1')).toBeInTheDocument();
    expect(screen.getByText('80t')).toBeInTheDocument();
    expect(screen.queryByText('0 BV')).not.toBeInTheDocument();

    // Open UnitSelector on empty slot 4
    fireEvent.click(screen.getByRole('button', { name: 'Select Unit' }));
    const dialogHeading = await screen.findByRole('heading', {
      name: 'Assign Unit',
    });
    const dialogRoot = dialogHeading.closest<HTMLElement>('[role="dialog"]')!;

    // Unassigned canonical BattleMech (Atlas AS7-D) and unassigned custom Aerospace (Stuka Custom-A2) are both selectable
    expect(
      (await within(dialogRoot).findAllByText('Atlas AS7-D')).length,
    ).toBeGreaterThanOrEqual(1);
    const stukaMatches = within(dialogRoot).getAllByText('Stuka Custom-A2');
    expect(stukaMatches.length).toBeGreaterThanOrEqual(1);
    expect(within(dialogRoot).getByText('Aerospace')).toBeInTheDocument();

    // Absent BV renders unavailable marker rather than fabricated "0"
    expect(
      within(dialogRoot).getAllByLabelText('Battle Value unavailable').length,
    ).toBeGreaterThanOrEqual(2);

    // Selecting the custom Aerospace unit assigns its qualified family reference
    fireEvent.click(stukaMatches[0]);
    await waitFor(() => {
      expect(mockAssignUnit).toHaveBeenCalledWith(
        'slot-4',
        'aerospace:custom-aero-2',
      );
    });

    // Reopen UnitSelector, toggle "Show Assigned", verify both tomahawk-c identities appear distinctly
    fireEvent.click(screen.getByRole('button', { name: 'Select Unit' }));
    const reopenedHeading = await screen.findByRole('heading', {
      name: 'Assign Unit',
    });
    const reopenedRoot =
      reopenedHeading.closest<HTMLElement>('[role="dialog"]')!;
    fireEvent.click(within(reopenedRoot).getByLabelText('Show Assigned'));
    expect(
      within(reopenedRoot).getByText('Showing 5 of 5 units'),
    ).toBeInTheDocument();
    expect(
      within(reopenedRoot).getAllByText('Tomahawk C').length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      within(reopenedRoot).getAllByText("Tomahawk 'C'").length,
    ).toBeGreaterThanOrEqual(1);

    // Selecting unassigned BattleMech preserves legacy unqualified Mech ID
    fireEvent.click(within(reopenedRoot).getAllByText('Atlas AS7-D')[0]);
    await waitFor(() => {
      expect(mockAssignUnit).toHaveBeenCalledWith('slot-4', 'atlas-as7-d');
    });
  });

  it('distinguishes legitimate 0 BV from unavailable BV in UnitSelector and resolves explicit battlemechs: assignment refs in ForceBuilder', async () => {
    listSpy.mockResolvedValueOnce([
      {
        id: 'custom-zero-bv',
        family: 'infantry',
        chassis: 'ZeroBV',
        variant: 'Squad-0',
        tonnage: 0,
        bv: 0,
        techBase: TechBase.INNER_SPHERE,
        era: Era.LATE_SUCCESSION_WARS,
        rulesLevel: RulesLevel.STANDARD,
        unitType: UnitType.INFANTRY,
        weightClass: WeightClass.LIGHT,
        currentVersion: 1,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      } as ICustomUnitIndexEntry & { family?: UnitFamily; bv?: number },
    ]);
    await unitSearchService.rebuildIndex();
    activeForce = {
      ...activeForce,
      assignments: [
        {
          id: 'slot-1',
          unitId: 'battlemechs:tomahawk-c',
          pilotId: null,
          position: ForcePosition.Commander,
          slot: 1,
        },
        {
          id: 'slot-2',
          unitId: 'aerospace:tomahawk-c',
          pilotId: null,
          position: ForcePosition.Lead,
          slot: 2,
        },
        {
          id: 'slot-3',
          unitId: null,
          pilotId: null,
          position: ForcePosition.Scout,
          slot: 3,
        },
      ],
    };

    render(<ForceDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Tomahawk C')).toBeInTheDocument();
    });
    expect(screen.getByText("Tomahawk 'C'")).toBeInTheDocument();
    expect(screen.getByText('100t')).toBeInTheDocument();
    expect(screen.getByText('45t')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Select Unit' }));
    const dialogHeading = await screen.findByRole('heading', {
      name: 'Assign Unit',
    });
    const dialogRoot = dialogHeading.closest<HTMLElement>('[role="dialog"]')!;

    // Zero-BV infantry displays literal "0", while Atlas (absent BV) displays unavailable marker "—"
    expect(await within(dialogRoot).findByText('0')).toBeInTheDocument();
    expect(
      within(dialogRoot).getByLabelText('Battle Value unavailable'),
    ).toBeInTheDocument();
  });

  it('falls back to all canonical families when custom unit initialization fails', async () => {
    listSpy.mockRejectedValue(new Error('custom API down'));
    // Force uninitialized state via failed rebuild so ForceDetailPage's initialize() hits catch
    await expect(unitSearchService.rebuildIndex()).rejects.toThrow(
      'custom API down',
    );

    render(<ForceDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Tomahawk C')).toBeInTheDocument();
    });
    expect(screen.getByText("Tomahawk 'C'")).toBeInTheDocument();
    expect(screen.getByText('100t')).toBeInTheDocument();
    expect(screen.getByText('45t')).toBeInTheDocument();
  });

  describe('malformed assignment isolation', () => {
    beforeEach(() => {
      activeForce = {
        id: 'force-1',
        name: 'Corrupted Slot Force',
        forceType: ForceType.Lance,
        status: ForceStatus.Active,
        childIds: [],
        assignments: [
          {
            id: 'slot-1',
            unitId: 'battlemechs:tomahawk-c',
            pilotId: null,
            position: ForcePosition.Commander,
            slot: 1,
          },
          {
            id: 'slot-2',
            unitId: 'aerospace:',
            pilotId: null,
            position: ForcePosition.Lead,
            slot: 2,
          },
          {
            id: 'slot-3',
            unitId: 'aerospace:tomahawk-c',
            pilotId: null,
            position: ForcePosition.Member,
            slot: 3,
          },
          {
            id: 'slot-4',
            unitId: '   ',
            pilotId: null,
            position: ForcePosition.Scout,
            slot: 4,
          },
        ],
        stats: {
          complete: false,
          missingUnits: [],
          totalBV: 0,
          totalTonnage: 145,
          assignedPilots: 0,
          assignedUnits: 4,
          emptySlots: 0,
          averageSkill: null,
        },
        createdAt: '2026-12-12T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
      };
    });

    it('skips malformed and blank assignment refs in getAssignedUnitIds without throwing', () => {
      expect(getAssignedUnitIds(activeForce)).toEqual([
        'tomahawk-c',
        'aerospace:tomahawk-c',
      ]);
    });

    it('renders ForceDetailPage and valid sibling slots even when one slot holds a malformed reference', async () => {
      expect(() => render(<ForceDetailPage />)).not.toThrow();

      await waitFor(() => {
        expect(screen.getByText('Tomahawk C')).toBeInTheDocument();
      });
      expect(screen.getByText("Tomahawk 'C'")).toBeInTheDocument();
    });
  });
});
