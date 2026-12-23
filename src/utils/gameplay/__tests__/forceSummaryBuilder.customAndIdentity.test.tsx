let bvOverride: ((source: unknown) => number | undefined) | null = null;

jest.mock('@/utils/construction/bvAdapter', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/construction/bvAdapter')
  >('@/utils/construction/bvAdapter');
  return {
    ...actual,
    calculateUnitBV: (source: unknown) => {
      const overridden = bvOverride?.(source);
      return overridden !== undefined
        ? overridden
        : actual.calculateUnitBV(source);
    },
  };
});

import { render, screen, waitFor } from '@testing-library/react';
import * as fs from 'fs';
import * as path from 'path';
import React from 'react';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { AssignedDesignUnit } from '@/types/campaign/AssignedDesign';
import type { IEncounter } from '@/types/encounter';
import type { IAssignment, IForce } from '@/types/force';

import { ForceComparisonPanel } from '@/components/gameplay/ForceComparisonPanel';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import {
  mapBattleArmorDefinitionToState,
  mapProtoMechDefinitionToState,
} from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { UnitContract } from '@/types/contracts';
import { ForcePosition, ForceStatus, ForceType } from '@/types/force';
import { GameSide } from '@/types/gameplay';
import { Era } from '@/types/temporal/Era';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import {
  buildForceSummary,
  buildForceSummaryInput,
  type IBuildForceSummaryArgs,
} from '@/utils/gameplay/forceSummaryBuilder';
import {
  serializeCustomAerospaceState,
  serializeCustomSmallUnitState,
  serializeCustomVehicleState,
} from '@/utils/serialization/CustomUnitSerializer';

const nodeCatalog = getNodeCanonicalUnitService();

function loadDiskCanonical(ref: string): IFullUnit {
  const unit = nodeCatalog.getByIdSync(ref);
  if (!unit) {
    throw new Error(`Expected canonical fixture: ${ref}`);
  }
  return unit;
}

function makeForce(assignments: readonly IAssignment[]): IForce {
  return {
    id: 'force-1',
    name: 'Test Combined Force',
    forceType: ForceType.Custom,
    status: ForceStatus.Active,
    childIds: [],
    assignments,
    stats: {
      totalBV: 0,
      totalTonnage: 0,
      assignedPilots: 0,
      assignedUnits: assignments.filter((a) => Boolean(a.unitId)).length,
      emptySlots: assignments.filter((a) => !a.unitId).length,
      averageSkill: null,
    },
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
  };
}

function makeAssignment(
  slot: number,
  unitId: string | null,
  extra: Partial<IAssignment> = {},
): IAssignment {
  return {
    id: `slot-${slot}`,
    pilotId: null,
    unitId,
    position: slot === 1 ? ForcePosition.Lead : ForcePosition.Member,
    slot,
    ...extra,
  };
}

function buildCustomFixtures() {
  const canonicalMechTomahawk = loadDiskCanonical('battlemechs:tomahawk-c');
  const canonicalAeroTomahawk = loadDiskCanonical('aerospace:tomahawk-c');
  const canonicalAtlas = loadDiskCanonical('battlemechs:atlas-as7-d');
  const canonicalVehicle = loadDiskCanonical('vehicles:ac-2-carrier');
  const canonicalInfantry = loadDiskCanonical(
    'infantry:aa-jump-infantry-292nd-league-regulars',
  );
  const canonicalBA = loadDiskCanonical(
    'battlearmor:achileus-light-battle-armor-wobsqd4',
  );
  const canonicalProto = loadDiskCanonical('protomechs:basilisk');

  const customMech: IFullUnit = {
    ...canonicalAtlas,
    id: 'custom-mech-1',
    chassis: 'Atlas',
    variant: 'Custom-M1',
    model: 'Custom-M1',
  };

  const tankState = mapToVehicleState(canonicalVehicle);
  const customVehicleRaw = serializeCustomVehicleState(
    { ...tankState, jumpMP: 3 },
    {
      id: 'custom-tank-1',
      chassis: 'AC/2 Carrier',
      variant: 'Jump-V1',
      era: Era.CLAN_INVASION,
    },
  );
  const customVehicle: IFullUnit = {
    ...(customVehicleRaw as unknown as IFullUnit),
    id: 'custom-tank-1',
    chassis: 'AC/2 Carrier',
    variant: 'Jump-V1',
  };

  const customDuplicateVehicle: IFullUnit = {
    ...(serializeCustomVehicleState(tankState, {
      id: 'tomahawk-c',
      chassis: 'Tomahawk',
      variant: 'Tank-C',
      era: Era.CLAN_INVASION,
    }) as unknown as IFullUnit),
    id: 'tomahawk-c',
    chassis: 'Tomahawk',
    variant: 'Tank-C',
  };

  const aeroContract = UnitContract.parse(canonicalAeroTomahawk);
  if (!isDefinitionForFamily('aerospace', aeroContract)) {
    throw new Error('Expected aerospace fixture');
  }
  const customAeroRaw = serializeCustomAerospaceState(
    mapAerospaceDefinitionToState(aeroContract),
    {
      id: 'custom-aero-1',
      chassis: 'Tomahawk',
      variant: 'Custom-A1',
      era: Era.CLAN_INVASION,
    },
  );
  const customAero: IFullUnit = {
    ...(customAeroRaw as unknown as IFullUnit),
    id: 'custom-aero-1',
    chassis: 'Tomahawk',
    variant: 'Custom-A1',
  };

  const infContract = UnitContract.parse(canonicalInfantry);
  if (!isDefinitionForFamily('infantry', infContract)) {
    throw new Error('Expected infantry fixture');
  }
  const infConfig = mapInfantryDefinition(infContract);
  const customInfRaw = serializeCustomSmallUnitState(
    { ...createDefaultInfantryState(infConfig), ...infConfig },
    {
      id: 'custom-inf-1',
      chassis: 'AA Jump',
      variant: 'Custom-Inf1',
      era: Era.CLAN_INVASION,
    },
  );
  const customInfantry: IFullUnit = {
    ...(customInfRaw as unknown as IFullUnit),
    id: 'custom-inf-1',
    chassis: 'AA Jump',
    variant: 'Custom-Inf1',
  };

  const baContract = UnitContract.parse(canonicalBA);
  if (!isDefinitionForFamily('battlearmor', baContract)) {
    throw new Error('Expected battlearmor fixture');
  }
  const customBA: IFullUnit = {
    ...(serializeCustomSmallUnitState(
      mapBattleArmorDefinitionToState(baContract),
      {
        id: 'custom-ba-1',
        chassis: 'Achileus',
        variant: 'Custom-BA1',
        era: Era.CLAN_INVASION,
      },
    ) as unknown as IFullUnit),
    id: 'custom-ba-1',
    chassis: 'Achileus',
    variant: 'Custom-BA1',
  };

  const protoContract = UnitContract.parse(canonicalProto);
  if (!isDefinitionForFamily('protomechs', protoContract)) {
    throw new Error('Expected protomechs fixture');
  }
  const customProto: IFullUnit = {
    ...(serializeCustomSmallUnitState(
      mapProtoMechDefinitionToState(protoContract),
      {
        id: 'custom-proto-1',
        chassis: 'Basilisk',
        variant: 'Custom-PM1',
        era: Era.CLAN_INVASION,
      },
    ) as unknown as IFullUnit),
    id: 'custom-proto-1',
    chassis: 'Basilisk',
    variant: 'Custom-PM1',
  };

  return {
    canonicalMechTomahawk,
    canonicalAeroTomahawk,
    canonicalAtlas,
    canonicalInfantry,
    customMech,
    customVehicle,
    customDuplicateVehicle,
    customAero,
    customInfantry,
    customBA,
    customProto,
  };
}

function installDiskCanonicalFetch(
  fixtures: Readonly<
    Record<
      string,
      { readonly indexRow: Record<string, unknown>; readonly full: IFullUnit }
    >
  >,
): void {
  const byFamily = new Map<string, Array<Record<string, unknown>>>();
  const byPath = new Map<string, IFullUnit>();

  for (const [key, { indexRow, full }] of Object.entries(fixtures)) {
    const [family] = key.split(':');
    const list = byFamily.get(family) ?? [];
    list.push(indexRow);
    byFamily.set(family, list);
    const rawPath = String(indexRow.path);
    const sitePath = rawPath.startsWith('/data/')
      ? rawPath
      : `/data/units/${family}/${rawPath}`;
    byPath.set(sitePath, full);
  }

  globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const pathname = decodeURIComponent(
      new URL(String(input), 'http://localhost').pathname,
    );
    const indexMatch = /^\/data\/units\/([^/]+)\/index\.json$/.exec(pathname);
    if (indexMatch) {
      const units = byFamily.get(indexMatch[1]);
      if (units) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ version: 'test', units }),
        } as Response;
      }
      return { ok: false, status: 404, json: async () => null } as Response;
    }
    const full = byPath.get(pathname);
    if (full) {
      return {
        ok: true,
        status: 200,
        json: async () => full,
      } as Response;
    }
    return { ok: false, status: 404, json: async () => null } as Response;
  }) as typeof fetch;
}

describe('forceSummaryBuilder — custom units, family isolation, assigned snapshots, and zero stats', () => {
  const fixtures = buildCustomFixtures();
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    bvOverride = null;
    resetCanonicalUnitService();

    const mechIndex = JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/units/battlemechs/index.json'),
        'utf8',
      ),
    ) as { units: Array<Record<string, unknown>> };
    const aeroIndex = JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/units/aerospace/index.json'),
        'utf8',
      ),
    ) as { units: Array<Record<string, unknown>> };
    const infIndex = JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/units/infantry/index.json'),
        'utf8',
      ),
    ) as { units: Array<Record<string, unknown>> };

    const mechTomahawkRow = mechIndex.units.find((u) => u.id === 'tomahawk-c')!;
    const atlasRow = mechIndex.units.find((u) => u.id === 'atlas-as7-d')!;
    const aeroTomahawkRow = aeroIndex.units.find((u) => u.id === 'tomahawk-c')!;
    const infRow = infIndex.units.find(
      (u) => u.id === 'aa-jump-infantry-292nd-league-regulars',
    )!;

    installDiskCanonicalFetch({
      'battlemechs:tomahawk-c': {
        indexRow: mechTomahawkRow,
        full: fixtures.canonicalMechTomahawk,
      },
      'battlemechs:atlas-as7-d': {
        indexRow: atlasRow,
        full: fixtures.canonicalAtlas,
      },
      'aerospace:tomahawk-c': {
        indexRow: aeroTomahawkRow,
        full: fixtures.canonicalAeroTomahawk,
      },
      'infantry:aa-jump-infantry-292nd-league-regulars': {
        indexRow: infRow,
        full: fixtures.canonicalInfantry,
      },
    });
  });

  afterEach(() => {
    bvOverride = null;
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
    resetCanonicalUnitService();
  });

  it('resolves assigned custom units across families by their correct family in ForceComparisonPanel without invalid flags', async () => {
    const customById = new Map<string, IFullUnit>([
      ['custom-mech-1', fixtures.customMech],
      ['custom-tank-1', fixtures.customVehicle],
      ['custom-aero-1', fixtures.customAero],
      ['custom-inf-1', fixtures.customInfantry],
      ['custom-ba-1', fixtures.customBA],
      ['custom-proto-1', fixtures.customProto],
    ]);
    const getByIdSpy = jest
      .spyOn(customUnitApiService, 'getById')
      .mockImplementation(async (id) => customById.get(id) ?? null);

    const force = makeForce([
      makeAssignment(1, 'custom-mech-1'),
      makeAssignment(2, 'vehicles:custom-tank-1'),
      makeAssignment(3, 'aerospace:custom-aero-1'),
      makeAssignment(4, 'infantry:custom-inf-1'),
      makeAssignment(5, 'battlearmor:custom-ba-1'),
      makeAssignment(6, 'protomechs:custom-proto-1'),
    ]);

    const input = await buildForceSummaryInput({
      side: GameSide.Player,
      force,
      pilots: [],
    });

    expect(input.units).toHaveLength(6);
    expect(input.units.every((u) => !u.invalid)).toBe(true);
    expect(input.units.map((u) => u.designation)).toEqual([
      'Atlas Custom-M1',
      'AC/2 Carrier Jump-V1',
      'Tomahawk Custom-A1',
      'AA Jump Custom-Inf1',
      'Achileus Custom-BA1',
      'Basilisk Custom-PM1',
    ]);
    expect(input.units[0].battleValue).toBe(
      calculateUnitBV(fixtures.customMech),
    );
    expect(input.units[1].battleValue).toBe(
      calculateUnitBV(fixtures.customVehicle),
    );
    expect(input.units[2].battleValue).toBe(
      calculateUnitBV(fixtures.customAero),
    );
    expect(input.units[3].battleValue).toBe(
      calculateUnitBV(fixtures.customInfantry),
    );
    expect(input.units[3].tonnage).toBe(0);
    expect(input.units[4].battleValue).toBe(calculateUnitBV(fixtures.customBA));
    expect(input.units[5].battleValue).toBe(
      calculateUnitBV(fixtures.customProto),
    );

    const summary = await buildForceSummary({
      side: GameSide.Player,
      force,
      pilots: [],
    });
    expect(summary.unitCount).toBe(6);
    expect(summary.warnings).not.toContain('Force contains unknown units');
    expect(getByIdSpy).toHaveBeenCalledWith('custom-tank-1');
    expect(getByIdSpy).not.toHaveBeenCalledWith('vehicles:custom-tank-1');

    render(
      <ForceComparisonPanel
        player={summary}
        opponent={null}
        defaultCollapsed={false}
      />,
    );
    expect(
      screen.getByTestId('force-comparison-player-totalBV'),
    ).toHaveTextContent(summary.totalBV.toLocaleString());
  });

  it('isolates duplicate IDs across families and rejects wrong-family custom references', async () => {
    const customById = new Map<string, IFullUnit>([
      ['tomahawk-c', fixtures.customDuplicateVehicle],
      ['custom-tank-1', fixtures.customVehicle],
    ]);
    jest
      .spyOn(customUnitApiService, 'getById')
      .mockImplementation(async (id) => customById.get(id) ?? null);

    const force = makeForce([
      makeAssignment(1, 'tomahawk-c'),
      makeAssignment(2, 'battlemechs:tomahawk-c'),
      makeAssignment(3, 'aerospace:tomahawk-c'),
      makeAssignment(4, 'vehicles:tomahawk-c'),
      // Wrong family for custom Vehicle custom-tank-1: must fail closed
      makeAssignment(5, 'custom-tank-1'),
      makeAssignment(6, 'aerospace:custom-tank-1'),
    ]);

    const input = await buildForceSummaryInput({
      side: GameSide.Player,
      force,
      pilots: [],
    });

    expect(input.units).toHaveLength(6);
    // Slot 1 & 2: canonical BattleMech Tomahawk C (100t)
    expect(input.units[0].invalid).toBeUndefined();
    expect(input.units[0]).toMatchObject({
      designation: 'Tomahawk C',
      tonnage: 100,
      battleValue: calculateUnitBV(fixtures.canonicalMechTomahawk),
    });
    expect(input.units[1].invalid).toBeUndefined();
    expect(input.units[1]).toMatchObject({
      designation: 'Tomahawk C',
      tonnage: 100,
      battleValue: calculateUnitBV(fixtures.canonicalMechTomahawk),
    });
    // Slot 3: canonical Aerospace Tomahawk 'C' (45t)
    expect(input.units[2].invalid).toBeUndefined();
    expect(input.units[2]).toMatchObject({
      designation: "Tomahawk 'C'",
      tonnage: 45,
      battleValue: calculateUnitBV(fixtures.canonicalAeroTomahawk),
    });
    // Slot 4: custom Vehicle Tomahawk Tank-C (60t)
    expect(input.units[3].invalid).toBeUndefined();
    expect(input.units[3]).toMatchObject({
      designation: 'Tomahawk Tank-C',
      tonnage: 60,
      battleValue: calculateUnitBV(fixtures.customDuplicateVehicle),
    });
    // Slots 5 & 6: wrong-family lookup of custom-tank-1 rejected cleanly
    expect(input.units[4].invalid).toBe(true);
    expect(input.units[5].invalid).toBe(true);
  });

  it('honors assigned campaign snapshot identity over mutated library saves and fails closed on refused/mismatched snapshots', async () => {
    const mutatedLibraryVehicle: IFullUnit = {
      ...fixtures.customVehicle,
      chassis: 'Mutated Library',
      variant: 'V2-Later',
    };
    const assignedSnapshotVehicle: IFullUnit = {
      ...fixtures.customDuplicateVehicle,
      id: 'custom-tank-1',
      chassis: 'Assigned Snapshot',
      variant: 'V1-Immutable',
    };
    const snapshotBV = calculateUnitBV(assignedSnapshotVehicle);
    const mutatedBV = calculateUnitBV(mutatedLibraryVehicle);
    expect(snapshotBV).not.toBe(mutatedBV);

    const getByIdSpy = jest
      .spyOn(customUnitApiService, 'getById')
      .mockResolvedValue(mutatedLibraryVehicle);
    const getVersionSpy = jest
      .spyOn(customUnitApiService, 'getVersion')
      .mockResolvedValue({
        version: 2,
        savedAt: '2026-12-12T00:00:00.000Z',
        notes: null,
        revertSource: null,
        data: assignedSnapshotVehicle,
      });

    const roster: AssignedDesignUnit[] = [
      {
        unitId: 'ru-bound-custom',
        unitRef: 'vehicles:custom-tank-1',
        unitSource: 'custom',
        sourceVersion: 1,
      },
      {
        unitId: 'ru-bound-canonical-alias',
        unitRef: 'atlas-as7-d',
        unitSource: 'canonical',
      },
      {
        unitId: 'ru-refused',
        unitRef: 'vehicles:custom-tank-1',
        unitSource: 'custom',
        sourceVersion: 1,
      },
      {
        unitId: 'ru-unbound-versioned',
        unitRef: 'vehicles:custom-tank-1',
        unitSource: 'custom',
        sourceVersion: 2,
      },
    ];

    const readCampaignDesign = jest.fn(async (unit: AssignedDesignUnit) => {
      if (unit.unitId === 'ru-bound-custom') {
        return {
          kind: 'bound' as const,
          unitSource: 'custom' as const,
          design: assignedSnapshotVehicle as Record<string, unknown>,
          digest: 'a'.repeat(64),
        };
      }
      if (unit.unitId === 'ru-bound-canonical-alias') {
        return {
          kind: 'bound' as const,
          unitSource: 'canonical' as const,
          design: fixtures.canonicalAtlas,
          digest: 'b'.repeat(64),
        };
      }
      if (unit.unitId === 'ru-refused') {
        return {
          kind: 'refused' as const,
          message: 'assigned copy digest mismatch',
        };
      }
      return { kind: 'unbound' as const };
    });

    const force = makeForce([
      makeAssignment(1, 'vehicles:custom-tank-1', {
        campaignId: 'camp-1',
        rosterUnitId: 'ru-bound-custom',
      }),
      makeAssignment(2, 'battlemechs:atlas-as7-d', {
        campaignId: 'camp-1',
        rosterUnitId: 'ru-bound-canonical-alias',
      }),
      makeAssignment(3, 'vehicles:custom-tank-1', {
        campaignId: 'camp-1',
        rosterUnitId: 'ru-refused',
      }),
      makeAssignment(4, 'vehicles:custom-tank-1', {
        campaignId: 'camp-1',
        rosterUnitId: 'ru-unbound-versioned',
      }),
      // Cross-campaign mismatch must fail closed
      makeAssignment(5, 'vehicles:custom-tank-1', {
        campaignId: 'camp-other',
        rosterUnitId: 'ru-bound-custom',
      }),
    ]);

    const input = await buildForceSummaryInput({
      side: GameSide.Player,
      force,
      pilots: [],
      campaignId: 'camp-1',
      campaignRoster: roster,
      readCampaignDesign,
    } as IBuildForceSummaryArgs);

    expect(input.units[0].invalid).toBeUndefined();
    expect(input.units[0]).toMatchObject({
      designation: 'Assigned Snapshot V1-Immutable',
      battleValue: snapshotBV,
      tonnage: 60,
    });
    expect(input.units[1].invalid).toBeUndefined();
    expect(input.units[1]).toMatchObject({
      designation: 'Atlas AS7-D',
      battleValue: calculateUnitBV(fixtures.canonicalAtlas),
      tonnage: 100,
    });
    expect(input.units[2].invalid).toBe(true);
    expect(input.units[3].invalid).toBeUndefined();
    expect(input.units[3]).toMatchObject({
      designation: 'Assigned Snapshot V1-Immutable',
      battleValue: snapshotBV,
    });
    expect(input.units[4].invalid).toBe(true);
    expect(getVersionSpy).toHaveBeenCalledWith('custom-tank-1', 2);
    expect(getByIdSpy).not.toHaveBeenCalled();

    // Missing campaign roster (`null`) refuses roster-linked slots instead of falling back to latest library
    const unloadedInput = await buildForceSummaryInput({
      side: GameSide.Player,
      force: makeForce([
        makeAssignment(1, 'vehicles:custom-tank-1', {
          campaignId: 'camp-1',
          rosterUnitId: 'ru-bound-custom',
        }),
      ]),
      pilots: [],
      campaignId: 'camp-1',
      campaignRoster: null,
    } as IBuildForceSummaryArgs);
    expect(unloadedInput.units[0].invalid).toBe(true);
    expect(getByIdSpy).not.toHaveBeenCalled();
  });

  it('isolates malformed refs, missing/throwing custom loads, and BV failures per slot without breaking valid siblings', async () => {
    jest
      .spyOn(customUnitApiService, 'getById')
      .mockImplementation(async (id) => {
        if (id === 'custom-api-boom') {
          throw new Error('custom API 500');
        }
        if (id === 'custom-broken-bv') {
          return {
            ...fixtures.customMech,
            id: 'custom-broken-bv',
            armor: undefined,
          };
        }
        if (id === 'custom-conflict-family') {
          return {
            ...fixtures.customVehicle,
            id: 'custom-conflict-family',
            family: 'aerospace',
          };
        }
        return null;
      });

    const force = makeForce([
      makeAssignment(1, 'aerospace:'),
      makeAssignment(2, 'vehicles:custom-api-boom'),
      makeAssignment(3, 'custom-broken-bv'),
      makeAssignment(4, 'vehicles:custom-conflict-family'),
      makeAssignment(5, 'battlemechs:atlas-as7-d'),
      makeAssignment(6, 'infantry:aa-jump-infantry-292nd-league-regulars'),
    ]);

    const summary = await buildForceSummary({
      side: GameSide.Player,
      force,
      pilots: [],
    });

    expect(summary.unitCount).toBe(2);
    expect(summary.totalBV).toBe(
      calculateUnitBV(fixtures.canonicalAtlas) +
        calculateUnitBV(fixtures.canonicalInfantry),
    );
    expect(summary.totalTonnage).toBe(100);
    expect(summary.warnings).toContain('Force contains unknown units');
  });

  it('preserves legitimate explicit zero BV and Infantry zero tonnage while rejecting non-Infantry missing/negative stats', async () => {
    const carcassMech: IFullUnit = {
      ...fixtures.canonicalAtlas,
      id: 'carcass-mech',
      chassis: 'Atlas',
      variant: 'Carcass',
    };
    const nanBvMech: IFullUnit = {
      ...fixtures.canonicalAtlas,
      id: 'nan-bv-mech',
    };
    const noTonnageMech: IFullUnit = {
      ...fixtures.canonicalAtlas,
      id: 'no-tonnage-mech',
      tonnage: undefined as unknown as number,
    };
    const negativeInfantry: IFullUnit = {
      ...fixtures.canonicalInfantry,
      id: 'neg-inf',
      tonnage: -1,
    };

    bvOverride = (source) => {
      const id = (source as { id?: string }).id;
      if (id === 'carcass-mech') return -0;
      if (id === 'nan-bv-mech') return Number.NaN;
      return undefined;
    };

    const preloaded = new Map<string, IFullUnit>([
      ['carcass-mech', carcassMech],
      ['nan-bv-mech', nanBvMech],
      ['no-tonnage-mech', noTonnageMech],
      ['infantry:neg-inf', negativeInfantry],
      [
        'infantry:aa-jump-infantry-292nd-league-regulars',
        fixtures.canonicalInfantry,
      ],
    ]);

    const input = await buildForceSummaryInput({
      side: GameSide.Player,
      force: makeForce([
        makeAssignment(1, 'battlemechs:carcass-mech'),
        makeAssignment(2, 'nan-bv-mech'),
        makeAssignment(3, 'no-tonnage-mech'),
        makeAssignment(4, 'infantry:neg-inf'),
        makeAssignment(5, 'infantry:aa-jump-infantry-292nd-league-regulars'),
      ]),
      pilots: [],
      preloadedUnits: preloaded,
    });

    // Legitimate 0 BV (normalized from -0) is valid
    expect(input.units[0].invalid).toBeUndefined();
    expect(Object.is(input.units[0].battleValue, 0)).toBe(true);
    expect(input.units[0].tonnage).toBe(100);
    // NaN BV, missing non-Infantry tonnage, and negative Infantry tonnage fail closed
    expect(input.units[1].invalid).toBe(true);
    expect(input.units[2].invalid).toBe(true);
    expect(input.units[3].invalid).toBe(true);
    // Legitimate Infantry undefined tonnage resolves to 0
    expect(input.units[4].invalid).toBeUndefined();
    expect(Object.is(input.units[4].tonnage, 0)).toBe(true);
  });

  it('keeps forceSummaryBuilder and assignedUnitLookup free of server/SQLite imports', () => {
    const serverImportPattern =
      /^(?:import|export)\b[^\n]*(?:SQLiteService|NodeCanonicalUnitService|ForceRepository|better-sqlite3|['"](?:node:)?fs['"])/m;
    const builderSource = fs.readFileSync(
      path.join(process.cwd(), 'src/utils/gameplay/forceSummaryBuilder.ts'),
      'utf8',
    );
    expect(builderSource).not.toMatch(serverImportPattern);
    const lookupPath = path.join(
      process.cwd(),
      'packages/engine/src/services/units/assignedUnitLookup.ts',
    );
    expect(fs.existsSync(lookupPath)).toBe(true);
    const lookupSource = fs.readFileSync(lookupPath, 'utf8');
    expect(lookupSource).not.toMatch(serverImportPattern);
  });
});

// Keep type-only import referenced to avoid unused warnings while documenting caller contract
export type _EncounterCheck = IEncounter;
