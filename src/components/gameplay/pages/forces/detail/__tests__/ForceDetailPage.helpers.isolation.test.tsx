import { render, screen, waitFor } from '@testing-library/react';
import * as fs from 'fs';
import * as path from 'path';
import React from 'react';

import type { IForce } from '@/types/force';

import ForceDetailPage from '@/components/gameplay/pages/forces/detail/ForceDetailPage';
import { getAssignedUnitIds } from '@/components/gameplay/pages/forces/detail/ForceDetailPage.helpers';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { unitSearchService } from '@/services/units/UnitSearchService';
import { ForcePosition, ForceStatus, ForceType } from '@/types/force';

let activeForce: IForce;

const forceState = {
  loadForces: jest.fn().mockResolvedValue(undefined),
  getForce: jest.fn(() => activeForce),
  updateForce: jest.fn(),
  deleteForce: jest.fn(),
  validateForce: jest.fn().mockResolvedValue(null),
  assignPilot: jest.fn(),
  assignUnit: jest.fn().mockResolvedValue(true),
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
  useRouter: () => ({ query: { id: 'force-1' }, push: jest.fn() }),
}));

jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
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
)!;
const realAerospaceTomahawk = aerospaceIndex.units.find(
  (row) => row.id === 'tomahawk-c',
)!;

describe('ForceDetailPage.helpers — malformed assignment isolation', () => {
  let originalFetch: typeof globalThis.fetch;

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
            units: [realBattleMechTomahawk],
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

    jest.spyOn(customUnitApiService, 'list').mockResolvedValue([]);
    await unitSearchService.rebuildIndex();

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

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
    resetCanonicalUnitService();
  });

  it('skips malformed and blank assignment refs in getAssignedUnitIds without throwing', () => {
    expect(() => getAssignedUnitIds(activeForce)).not.toThrow();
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
