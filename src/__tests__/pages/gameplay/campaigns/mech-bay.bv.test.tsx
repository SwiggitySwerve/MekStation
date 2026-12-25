import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import type { IRefitOrder } from '@/types/campaign/Refit';
import type { IUnitIndexEntry } from '@/types/unit/UnitIndex';

import { STANDARD_50_TON_CONFIGURATION } from '@/lib/campaign/refit/__tests__/standardConfiguration.test-helpers';
import { parseCustomCombatDefinition } from '@/services/units/customCombatDefinition';
import { RefitClass } from '@/types/campaign/Refit';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

import atlas from '../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';

const mockLoadCampaign = jest.fn();
const mockRawCanonicalGetIndex = jest.fn();
const mockCancelRefitOrder = jest.fn();
const mockSaveCampaign = jest.fn();
const mockBaySaveError = jest.fn<React.ReactElement | null, []>(() => null);
const mockFetchAssignedDesign = jest.fn();
const mockGetCustomVersion = jest.fn();
const mockCampaign = {
  id: 'campaign-1',
  name: 'BV Smoke Campaign',
  missions: new Map(),
  options: {},
  unitConfigurations: {},
  refitOrders: [] as readonly IRefitOrder[],
  currentDate: new Date('3025-01-01T00:00:00.000Z'),
  finances: {
    balance: {
      amount: 1_000_000,
    },
  },
};
const mockRosterState = {
  units: [
    {
      unitId: 'roster-atlas',
      unitRef: 'atlas-as7-d',
      unitName: 'Atlas',
      chassisVariant: 'AS7-D',
      readiness: 'Ready' as const,
    },
  ],
  pilots: [],
  getActiveMission: () => null,
};

jest.mock('@/stores/campaign/campaignRefitActions', () => ({
  cancelCampaignRefitOrder: (...args: unknown[]) =>
    mockCancelRefitOrder(...args),
}));

jest.mock('@/stores/campaign/useCampaignPersistenceStore', () => ({
  useCampaignPersistenceStore: {
    getState: () => ({ saveCampaign: mockSaveCampaign }),
  },
}));

jest.mock('@/lib/campaign/readiness/useReadinessAuthority', () => ({
  useReadinessAuthority: () => ({ kind: 'snapshot' }),
}));

jest.mock('@/lib/campaign/fetchAssignedDesign', () => ({
  fetchAssignedDesign: (...args: unknown[]) => mockFetchAssignedDesign(...args),
}));

jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: {
    list: async () => [],
    getById: jest.fn(),
    getVersion: (...args: unknown[]) => mockGetCustomVersion(...args),
  },
}));

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getIndex: mockRawCanonicalGetIndex,
  }),
}));

jest.mock('@/stores/campaign/useCampaignRosterStore', () => ({
  useCampaignRosterStore: (
    selector: (state: typeof mockRosterState) => unknown,
  ) => selector(mockRosterState),
}));

jest.mock('@/lib/campaign/bays/campaignBaySelectors', () => ({
  selectRepairBay: () => [],
}));

jest.mock('@/lib/campaign/readiness/missionReadinessProjection', () => ({
  buildMissionReadinessProjection: () => ({
    units: mockRosterState.units.map((unit) => ({
      unit,
      reasons: [],
      status: 'eligible',
      repairTicketCount: 0,
      blockingRepairTicketCount: 0,
    })),
  }),
}));

jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () => ({
  useCampaignPageShell: () => ({
    campaign: mockCampaign,
    breadcrumbs: [],
    isClient: true,
    isLoadingCampaign: false,
    routeCampaignId: 'campaign-1',
  }),
  useCampaignLoadStatus: () => ({
    saveState: 'idle',
    errorMessage: null,
    loadCampaign: mockLoadCampaign,
  }),
  renderPendingCampaignPage: () => null,
  getLoadedCampaign: (shell: { campaign: typeof mockCampaign }) =>
    shell.campaign,
  renderCampaignBaySaveError: () => mockBaySaveError(),
  CampaignPageFrameFromShell: ({
    children,
    frame,
  }: {
    readonly children: React.ReactNode;
    readonly frame: { readonly subtitle: string };
  }) => (
    <div data-testid="campaign-page-frame">
      <p data-testid="frame-subtitle">{frame.subtitle}</p>
      {children}
    </div>
  ),
}));

import MechBayPage from '@/pages/gameplay/campaigns/[id]/mech-bay';

const originalFetch = global.fetch;

function makeUnitIndexEntry(
  entry: Partial<IUnitIndexEntry> & Pick<IUnitIndexEntry, 'id' | 'tonnage'>,
): IUnitIndexEntry {
  return entry as IUnitIndexEntry;
}

describe('MechBayPage BV loading', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCampaign.refitOrders = [];
    mockBaySaveError.mockReturnValue(null);
    mockRawCanonicalGetIndex.mockResolvedValue([
      makeUnitIndexEntry({
        id: 'atlas-as7-d',
        tonnage: 100,
      }),
    ]);
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/units?includeBV=true') {
        return {
          ok: true,
          json: async () => ({
            success: true,
            data: [
              makeUnitIndexEntry({
                id: 'atlas-as7-d',
                tonnage: 100,
                bv: 1897,
              }),
            ],
          }),
        } as Response;
      }

      return {
        ok: false,
        json: async () => ({ success: false }),
      } as Response;
    }) as jest.MockedFunction<typeof fetch>;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('keeps cancellation retry mounted when the campaign save error replaces the bay', async () => {
    const order: IRefitOrder = {
      id: 'retry-refit',
      unitId: 'roster-atlas',
      status: 'in-progress',
      targetConfiguration: STANDARD_50_TON_CONFIGURATION,
      refitClass: RefitClass.EquipmentSwap,
      estimatedCost: 1000,
      estimatedHours: 20,
      hoursCompleted: 7,
      createdAt: '3025-01-01',
    };
    const cancelled = { ...order, status: 'cancelled' as const };
    mockCampaign.refitOrders = [order];
    mockCancelRefitOrder
      .mockResolvedValueOnce({ applied: true, order: cancelled })
      .mockResolvedValueOnce({ applied: false, order: cancelled });
    mockSaveCampaign
      .mockResolvedValueOnce({ status: 'error', errorMessage: 'Offline.' })
      .mockResolvedValueOnce({ status: 'saved' });
    const { rerender } = render(<MechBayPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Refit' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Refit cancellation was not saved.',
    );
    mockCampaign.refitOrders = [cancelled];
    mockBaySaveError.mockReturnValue(<div>Campaign save failed.</div>);
    rerender(<MechBayPage />);
    expect(screen.getByText('Campaign save failed.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry Save' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Refit cancellation saved.',
    );
    expect(mockCancelRefitOrder).toHaveBeenNthCalledWith(
      2,
      'campaign-1',
      'retry-refit',
    );
    expect(mockSaveCampaign).toHaveBeenCalledTimes(2);
  });

  it('says that values are loading, and only then that the catalog has none', async () => {
    let answer: (rows: object[]) => void = () => undefined;
    const rows = new Promise<object[]>((resolve) => {
      answer = resolve;
    });
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ success: true, data: await rows }),
    })) as unknown as jest.MockedFunction<typeof fetch>;
    render(<MechBayPage />);
    const row = screen.getByTestId('mech-bay-loadout-roster-atlas');
    expect(row).toHaveTextContent('BV: loading…');
    answer([]);
    await waitFor(() => expect(row).toHaveTextContent('BV: not cataloged'));
  });

  it('reads the weight and BV of a bought vehicle from its own family', async () => {
    const mechsOnly = mockRosterState.units;
    mockRosterState.units = [
      ...mechsOnly,
      {
        unitId: 'bought-tank',
        unitRef: 'vehicles:drillson-heavy-hover-tank',
        unitName: 'Drillson Heavy Hover Tank',
        chassisVariant: 'Standard',
        readiness: 'Ready' as const,
      },
    ];
    const answerMechs = global.fetch;
    global.fetch = jest.fn(async (input: RequestInfo | URL) =>
      String(input) === '/api/units?includeBV=true&family=vehicles'
        ? ({
            ok: true,
            json: async () => ({
              success: true,
              data: [{ id: 'drillson-heavy-hover-tank', tonnage: 50, bv: 949 }],
            }),
          } as Response)
        : answerMechs(input),
    ) as jest.MockedFunction<typeof fetch>;
    try {
      render(<MechBayPage />);
      const tank = await screen.findByTestId('mech-bay-loadout-bought-tank');
      await waitFor(() => expect(tank).toHaveTextContent('BV: 949'));
      expect(tank).toHaveTextContent('Weight: 50 tons');
      expect(
        screen.getByTestId('mech-bay-loadout-roster-atlas'),
      ).toHaveTextContent('BV: 1,897');
    } finally {
      mockRosterState.units = mechsOnly;
    }
  });

  it('counts destroyed units apart in a co-op campaign', async () => {
    const mechsOnly = mockRosterState.units;
    mockRosterState.units = [
      ...mechsOnly,
      { ...mechsOnly[0], unitId: 'wreck', readiness: 'Destroyed' as 'Ready' },
    ];
    Object.assign(mockCampaign, { coopSession: { mode: 'host' } });
    try {
      render(<MechBayPage />);
      expect(screen.getByTestId('frame-subtitle')).toHaveTextContent(
        'BV Smoke Campaign — 2 units, 1 destroyed',
      );
    } finally {
      mockRosterState.units = mechsOnly;
      Reflect.deleteProperty(mockCampaign, 'coopSession');
    }
    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
  });

  // After a refit, or an Add of a saved design, the library list has no BV:
  // the number comes from the construction the unit is bound to.
  it.each([
    ['the copy the campaign pinned', 'bound'],
    ['its saved version when nothing is pinned', 'unbound'],
  ])('reads a custom unit BV from %s', async (_name, kind) => {
    const design = { ...atlas, id: 'custom-refit', variant: 'Refit' };
    const expected = calculateUnitBV(
      parseCustomCombatDefinition(design, 'custom-refit'),
    );
    mockFetchAssignedDesign.mockResolvedValue(
      kind === 'bound' ? { kind, unitSource: 'custom', design } : { kind },
    );
    mockGetCustomVersion.mockResolvedValue({ version: 2, data: design });
    const mechsOnly = mockRosterState.units;
    mockRosterState.units = [
      {
        ...mechsOnly[0],
        unitId: 'refitted',
        unitRef: 'custom-refit',
        ...{ unitSource: 'custom', sourceVersion: 2 },
      },
    ];
    try {
      render(<MechBayPage />);
      const row = await screen.findByTestId('mech-bay-loadout-refitted');
      await waitFor(() =>
        expect(row).toHaveTextContent(
          `BV: ${expected.toLocaleString()} (available)`,
        ),
      );
      if (kind === 'unbound')
        expect(mockGetCustomVersion).toHaveBeenCalledWith('custom-refit', 2);
    } finally {
      mockRosterState.units = mechsOnly;
    }
  });
});
