import { render, screen, waitFor, within } from '@testing-library/react';
import * as fs from 'fs';
import * as path from 'path';
import React from 'react';

import type { IForceReference } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { UnitFamily } from '@/types/unit/UnitIndex';

import { ForceCard } from '@/pages-modules/gameplay/encounters/PreBattlePage.sections';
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

const infantryIndex = JSON.parse(
  fs.readFileSync(
    path.join(process.cwd(), 'public/data/units/infantry/index.json'),
    'utf8',
  ),
) as { units: Array<Record<string, unknown>> };

const realBattleMechTomahawk = battlemechIndex.units.find(
  (row) => row.id === 'tomahawk-c',
);
const realAtlas = battlemechIndex.units.find((row) => row.id === 'atlas-as7-d');
const realAerospaceTomahawk = aerospaceIndex.units.find(
  (row) => row.id === 'tomahawk-c',
);
const realInfantry = infantryIndex.units.find(
  (row) => row.id === 'aa-jump-infantry-292nd-league-regulars',
);

if (
  !realBattleMechTomahawk ||
  !realAtlas ||
  !realAerospaceTomahawk ||
  !realInfantry
) {
  throw new Error('Expected shipped catalog entries');
}

function makeForce(
  assignments: IForce['assignments'],
  overrides: Partial<IForce> = {},
): IForce {
  return {
    id: 'force-player',
    name: 'Combined Arms Force',
    forceType: ForceType.Custom,
    status: ForceStatus.Active,
    childIds: [],
    assignments,
    stats: {
      totalBV: 3_200,
      totalTonnage: 205,
      assignedPilots: 0,
      assignedUnits: assignments.filter((a) => Boolean(a.unitId)).length,
      emptySlots: assignments.filter((a) => !a.unitId).length,
      averageSkill: null,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('pre-battle ForceCard — family-qualified identity and missing references', () => {
  let originalFetch: typeof globalThis.fetch;
  let listSpy: jest.SpyInstance;

  beforeEach(async () => {
    jest.clearAllMocks();
    originalFetch = globalThis.fetch;
    resetCanonicalUnitService();

    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost').pathname;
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
      if (url === '/data/units/infantry/index.json') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            version: 'real',
            units: [realInfantry],
          }),
        } as Response;
      }
      return { ok: false, status: 404, json: async () => null } as Response;
    }) as typeof fetch;

    const customRows: Array<ICustomUnitIndexEntry & { family?: UnitFamily }> = [
      {
        id: 'tomahawk-c',
        family: 'vehicles',
        chassis: 'Tomahawk',
        variant: 'Tank-C',
        tonnage: 60,
        techBase: TechBase.INNER_SPHERE,
        era: Era.LATE_SUCCESSION_WARS,
        rulesLevel: RulesLevel.STANDARD,
        unitType: UnitType.VEHICLE,
        weightClass: WeightClass.HEAVY,
        currentVersion: 1,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    listSpy = jest
      .spyOn(customUnitApiService, 'list')
      .mockResolvedValue(customRows);

    await unitSearchService.rebuildIndex();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
    resetCanonicalUnitService();
  });

  it('resolves bare BattleMech, explicit battlemechs: alias, and duplicate IDs across families distinctly', async () => {
    const force = makeForce([
      {
        id: 'a-1',
        unitId: 'tomahawk-c',
        pilotId: null,
        position: ForcePosition.Commander,
        slot: 1,
      },
      {
        id: 'a-2',
        unitId: 'battlemechs:tomahawk-c',
        pilotId: null,
        position: ForcePosition.Executive,
        slot: 2,
      },
      {
        id: 'a-3',
        unitId: 'aerospace:tomahawk-c',
        pilotId: null,
        position: ForcePosition.Lead,
        slot: 3,
      },
      {
        id: 'a-4',
        unitId: 'vehicles:tomahawk-c',
        pilotId: null,
        position: ForcePosition.Member,
        slot: 4,
      },
      {
        id: 'a-5',
        unitId: 'infantry:aa-jump-infantry-292nd-league-regulars',
        pilotId: null,
        position: ForcePosition.Scout,
        slot: 5,
      },
    ]);

    const forceRef: IForceReference = {
      forceId: 'force-player',
      forceName: 'Combined Arms Force',
      totalBV: 3_200,
      unitCount: 5,
    };

    render(
      <ForceCard
        title="Player Force"
        name={forceRef.forceName}
        forceRef={forceRef}
        force={force}
        side="player"
      />,
    );

    const unitList = screen.getByTestId('player-unit-list');
    await waitFor(() => {
      expect(within(unitList).getByText("Tomahawk 'C'")).toBeInTheDocument();
    });

    const rows = Array.from(unitList.children);
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent('Tomahawk C');
    expect(rows[1]).toHaveTextContent('Tomahawk C');
    expect(rows[2]).toHaveTextContent("Tomahawk 'C'");
    expect(rows[3]).toHaveTextContent('Tomahawk Tank-C');
    expect(rows[4]).toHaveTextContent('AA Jump Infantry 292nd League Regulars');
    expect(rows.map((row) => row.lastElementChild?.textContent)).toEqual([
      'Commander',
      'Executive',
      'Lead',
      'Member',
      'Scout',
    ]);
    expect(screen.queryByText(/^Slot \d+$/)).not.toBeInTheDocument();
  });

  it('handles duplicate identical qualified IDs, missing units, and malformed references without breaking sibling slots', async () => {
    const force = makeForce([
      {
        id: 'a-1',
        unitId: 'aerospace:tomahawk-c',
        pilotId: null,
        position: ForcePosition.Lead,
        slot: 1,
      },
      {
        id: 'a-2',
        unitId: 'aerospace:tomahawk-c',
        pilotId: null,
        position: ForcePosition.Member,
        slot: 2,
      },
      {
        id: 'a-3',
        unitId: 'vehicles:missing-tank',
        pilotId: null,
        position: ForcePosition.Member,
        slot: 3,
      },
      {
        id: 'a-4',
        unitId: 'aerospace:',
        pilotId: null,
        position: ForcePosition.Scout,
        slot: 4,
      },
      {
        id: 'a-5',
        unitId: 'battlemechs:atlas-as7-d',
        pilotId: null,
        position: ForcePosition.FireSupport,
        slot: 5,
      },
      {
        id: 'a-6',
        unitId: null,
        pilotId: null,
        position: ForcePosition.Member,
        slot: 6,
      },
    ]);

    const forceRef: IForceReference = {
      forceId: 'force-player',
      forceName: 'Mixed Roster',
      totalBV: 0,
      unitCount: 5,
    };

    render(
      <ForceCard
        title="Player Force"
        name={forceRef.forceName}
        forceRef={forceRef}
        force={force}
        side="player"
      />,
    );

    expect(screen.getByTestId('player-force-bv')).toHaveTextContent(
      '0 Battle Value',
    );

    const unitList = screen.getByTestId('player-unit-list');
    await waitFor(() => {
      expect(within(unitList).getByText('Atlas AS7-D')).toBeInTheDocument();
    });

    const rows = Array.from(unitList.children);
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent("Tomahawk 'C'");
    expect(rows[1]).toHaveTextContent("Tomahawk 'C'");
    expect(rows[2]).toHaveTextContent('Slot 3');
    expect(rows[3]).toHaveTextContent('Slot 4');
    expect(rows[4]).toHaveTextContent('Atlas AS7-D');
  });

  it('falls back to multi-family canonical catalog names when custom unit search initialization fails', async () => {
    listSpy.mockRejectedValue(new Error('custom API offline'));
    await expect(unitSearchService.rebuildIndex()).rejects.toThrow(
      'custom API offline',
    );

    const force = makeForce([
      {
        id: 'a-1',
        unitId: 'battlemechs:tomahawk-c',
        pilotId: null,
        position: ForcePosition.Commander,
        slot: 1,
      },
      {
        id: 'a-2',
        unitId: 'aerospace:tomahawk-c',
        pilotId: null,
        position: ForcePosition.Lead,
        slot: 2,
      },
      {
        id: 'a-3',
        unitId: 'vehicles:tomahawk-c',
        pilotId: null,
        position: ForcePosition.Member,
        slot: 3,
      },
    ]);

    const forceRef: IForceReference = {
      forceId: 'force-player',
      forceName: 'Canonical Fallback Force',
      totalBV: 2_500,
      unitCount: 3,
    };

    render(
      <ForceCard
        title="Player Force"
        name={forceRef.forceName}
        forceRef={forceRef}
        force={force}
        side="player"
      />,
    );

    const unitList = screen.getByTestId('player-unit-list');
    await waitFor(() => {
      expect(within(unitList).getByText('Tomahawk C')).toBeInTheDocument();
    });

    const rows = Array.from(unitList.children);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Tomahawk C');
    expect(rows[1]).toHaveTextContent("Tomahawk 'C'");
    expect(rows[2]).toHaveTextContent('Slot 3');
  });
});
