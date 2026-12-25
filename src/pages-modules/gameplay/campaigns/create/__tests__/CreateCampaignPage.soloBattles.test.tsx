/**
 * "Solo Campaign Battles" path of the creation wizard.
 * The solo submit sends one validated SoloEnrollment to the server through
 * the client helper and never writes the browser campaign or pilot stores.
 * The ordinary wizard is unchanged when the choice is off.
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

const mockRouterPush = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    query: {},
    pathname: '/gameplay/campaigns/create',
  }),
}));

const mockShowToast = jest.fn();
jest.mock('@/components/shared/Toast', () => {
  const actual = jest.requireActual('@/components/shared/Toast');
  return { ...actual, useToast: () => ({ showToast: mockShowToast }) };
});

// Only the solo client boundary is mocked; the wizard and its stores are real.
const mockCreateSoloWorkspace = jest.fn();
const mockReadSoloSignIn = jest.fn();
const mockDownload = jest.fn();
jest.mock('@/utils/downloadTextFile', () => ({
  downloadTextFile: (file: unknown) => mockDownload(file),
}));
jest.mock('@/pages-modules/gameplay/campaigns/solo/soloClient', () => ({
  createSoloWorkspace: (...args: unknown[]) => mockCreateSoloWorkspace(...args),
  readSoloSignIn: (id: string) => mockReadSoloSignIn(id),
}));

jest.mock('@/services/units/listCampaignSavedDesigns', () => ({
  listCampaignSavedDesigns: jest.fn(),
}));

import CreateCampaignPage from '@/pages-modules/gameplay/campaigns/create/CreateCampaignPage';
import { listCampaignSavedDesigns } from '@/services/units/listCampaignSavedDesigns';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { clientSafeStorage } from '@/stores/utils/clientSafeStorage';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { soloEnrollmentSchema } from '@/types/campaign/SoloEnrollment';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

const listMock = listCampaignSavedDesigns as jest.MockedFunction<
  typeof listCampaignSavedDesigns
>;
const CAMPAIGN_ID = '7d0c1f2a-4b5e-4c6d-8e9f-0a1b2c3d4e5f';
const originalFetch = global.fetch;
let uuidSpy: jest.SpyInstance;

function resetWorld(): void {
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  usePilotStore.setState({
    pilots: [],
    selectedPilotId: null,
    isLoading: false,
    error: null,
  });
  clientSafeStorage.removeItem('campaign-store');
  clientSafeStorage.removeItem('campaign-roster-store');
  mockRouterPush.mockReset().mockResolvedValue(true);
  mockShowToast.mockClear();
  mockCreateSoloWorkspace.mockReset();
  mockReadSoloSignIn.mockReset().mockResolvedValue('c'.repeat(64));
  mockDownload.mockReset();
  listMock.mockReset().mockResolvedValue([]);
}

beforeEach(() => {
  resetWorld();
  global.fetch = jest.fn() as jest.MockedFunction<typeof fetch>;
  uuidSpy = jest
    .spyOn(globalThis.crypto, 'randomUUID')
    .mockReturnValue(CAMPAIGN_ID);
});
afterEach(() => {
  uuidSpy.mockRestore();
  global.fetch = originalFetch;
  resetWorld();
});

const next = () => fireEvent.click(screen.getByTestId('wizard-next-btn'));
const submit = async () => {
  await act(async () => {
    fireEvent.click(screen.getByTestId('wizard-submit-btn'));
  });
};

async function openWizard({
  solo,
  name = 'Solo Lance',
}: {
  solo: boolean;
  name?: string;
}): Promise<void> {
  render(<CreateCampaignPage />);
  fireEvent.change(screen.getByTestId('campaign-name-input'), {
    target: { value: name },
  });
  fireEvent.change(screen.getByTestId('campaign-description-input'), {
    target: { value: 'Raid on the depot' },
  });
  if (solo)
    fireEvent.click(
      screen.getByRole('checkbox', { name: /Solo Campaign Battles/ }),
    );
  next(); // -> Type
}

/** From the Type step to the Roster step, optionally changing one rule. */
async function toRoster(changeRule = false): Promise<void> {
  next(); // -> Preset
  if (changeRule) {
    fireEvent.click(
      within(
        screen.getByRole('radiogroup', {
          name: 'Ranged penalty per pilot wound',
        }),
      ).getByRole('radio', { name: '0' }),
    );
  }
  next(); // -> Roster
  await screen.findByText(/saved designs/i, { selector: '[role="status"]' });
}

const addTemplate = (index: number) =>
  fireEvent.click(
    screen.getAllByRole('button', { name: /^Add stock template / })[index],
  );
const unitRows = () => screen.getAllByTestId(/^roster-unit-/);

function lastEnrollment() {
  const call = mockCreateSoloWorkspace.mock.calls.at(-1)!;
  return { campaignId: call[0] as string, enrollment: call[1] };
}

function expectStoresUntouched(): void {
  expect(useCampaignStore().getState().campaign).toBeNull();
  expect(usePilotStore.getState().pilots).toEqual([]);
  expect(useCampaignRosterStore.getState().units).toEqual([]);
  // The roster step reads the published unit catalog; nothing else is asked.
  expect(
    jest
      .mocked(global.fetch)
      .mock.calls.filter(([url]) => !String(url).startsWith('/data/units/')),
  ).toEqual([]);
}

describe('solo campaign battles choice', () => {
  it('offers solo battles in production and leaves the ordinary wizard available', async () => {
    const env = jest.replaceProperty(process, 'env', {
      ...process.env,
      NODE_ENV: 'production',
    });
    try {
      render(<CreateCampaignPage />);
      expect(
        screen.getByRole('checkbox', { name: /Solo Campaign Battles/ }),
      ).not.toBeChecked();
      fireEvent.change(screen.getByTestId('campaign-name-input'), {
        target: { value: 'Solo Lance' },
      });
      next();
    } finally {
      env.restore();
    }
    next(); // -> Preset
    expect(screen.queryByTestId('battle-rules-editor')).toBeNull();
    next(); // -> Roster
    next(); // -> Review
    expect(screen.queryByTestId('battle-rules-summary')).toBeNull();
    await submit();
    expect(mockCreateSoloWorkspace).not.toHaveBeenCalled();
    expect(useCampaignStore().getState().campaign?.name).toBe('Solo Lance');
  });

  it('describes the mode honestly without calling it development only', () => {
    render(<CreateCampaignPage />);
    const toggle = screen.getByRole('checkbox', {
      name: 'Solo Campaign Battles',
    });
    expect(toggle).not.toBeChecked();
    expect(toggle).not.toHaveAccessibleDescription(/development only/i);
    expect(toggle).toHaveAccessibleDescription(/still in development/i);
    expect(toggle).toHaveAccessibleDescription(
      /opens solo operations instead of the ordinary campaign dashboard/i,
    );
    expect(toggle).toHaveAccessibleDescription(
      /computer-controlled opponents/i,
    );
    expect(toggle).toHaveAccessibleDescription(
      /at least one unit and one pilot/i,
    );
    expect(toggle).toHaveAccessibleDescription(
      /damage.*carr(y|ies) into later missions/i,
    );
    expect(toggle).toHaveAccessibleDescription(
      /server.*only the browser or app that created it can open it/i,
    );
  });

  it('is off by default and keeps the ordinary path', async () => {
    render(<CreateCampaignPage />);
    const toggle = screen.getByRole('checkbox', {
      name: /Solo Campaign Battles/,
    });
    expect(toggle).not.toBeChecked();
    fireEvent.change(screen.getByTestId('campaign-name-input'), {
      target: { value: 'Ordinary Co.' },
    });
    next();
    next();
    expect(screen.queryByTestId('battle-rules-editor')).toBeNull();
    next();
    next();
    expect(screen.queryByTestId('battle-rules-summary')).toBeNull();
    await submit();
    expect(mockCreateSoloWorkspace).not.toHaveBeenCalled();
    expect(useCampaignStore().getState().campaign?.name).toBe('Ordinary Co.');
  });
});

describe('solo campaign creation submit', () => {
  it('creates with default rules and one automatically assigned pilot', async () => {
    let finish!: () => void;
    mockCreateSoloWorkspace.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    await openWizard({ solo: true });
    fireEvent.click(screen.getByRole('button', { name: 'Pirate Band' }));
    await toRoster();
    addTemplate(0);
    fireEvent.click(screen.getByTestId('add-pilot-btn'));
    const unitId = unitRows()[0].getAttribute('data-testid')!.slice(12);
    next(); // -> Review

    const summary = screen.getByTestId('battle-rules-summary');
    expect(summary).toHaveTextContent('Using defaults');
    expect(screen.queryByTestId('solo-enrollment-issues')).toBeNull();

    await submit();
    expect(mockCreateSoloWorkspace).toHaveBeenCalledTimes(1);
    // Creation is awaited before routing.
    expect(mockRouterPush).not.toHaveBeenCalled();
    expect(screen.getByTestId('wizard-submit-btn')).toBeDisabled();

    const { campaignId, enrollment } = lastEnrollment();
    expect(campaignId).toBe(CAMPAIGN_ID);
    expect(soloEnrollmentSchema.parse(enrollment)).toEqual(enrollment);
    expect(enrollment).toEqual({
      name: 'Solo Lance',
      description: 'Raid on the depot',
      campaignType: CampaignType.PIRATE,
      selectedPreset: CampaignPreset.STANDARD,
      selectedUnits: [
        {
          id: unitId,
          unitRef: expect.any(String),
          unitSource: 'canonical',
          sourceVersion: 1,
          name: expect.any(String),
          tonnage: expect.any(Number),
        },
      ],
      selectedPilots: [{ id: expect.any(String), name: 'MechWarrior 1' }],
      pilotAssignments: {},
      selection: { baseId: 'mekstation', baseVersion: 1, overrides: {} },
      startDate: '3025-01-01',
    });

    expect(mockDownload).not.toHaveBeenCalled();
    await act(async () => finish());
    const [[file]] = mockDownload.mock.calls;
    expect(file.filename).toBe('Solo Lance-recovery.json');
    expect(JSON.parse(file.content)).toMatchObject({
      campaignId: CAMPAIGN_ID,
      signIn: 'c'.repeat(64),
    });
    expect(mockRouterPush).toHaveBeenCalledWith(
      `/gameplay/campaigns/${CAMPAIGN_ID}/operations`,
    );
    expectStoresUntouched();
  });

  it('opens the new campaign even when its recovery file could not be saved, and says so', async () => {
    mockCreateSoloWorkspace.mockResolvedValue(undefined);
    mockReadSoloSignIn.mockRejectedValue(new Error('offline'));
    await openWizard({ solo: true });
    await toRoster();
    addTemplate(0);
    fireEvent.click(screen.getByTestId('add-pilot-btn'));
    next(); // -> Review
    await submit();
    expect(mockDownload).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith({
      message: expect.stringContaining('Its recovery file was not saved.'),
      variant: 'success',
    });
    expect(mockRouterPush).toHaveBeenCalledTimes(1);
  });

  it('sends changed rules and every explicit assignment', async () => {
    mockCreateSoloWorkspace.mockResolvedValue(undefined);
    uuidSpy.mockReturnValue('a/b c');
    await openWizard({ solo: true });
    await toRoster(true);
    addTemplate(0);
    addTemplate(1);
    fireEvent.click(screen.getByTestId('add-pilot-btn'));
    fireEvent.click(screen.getByTestId('add-pilot-btn'));
    const [first, second] = unitRows();
    const pilots = within(first)
      .getAllByRole('option')
      .map((option) => option.getAttribute('value'))
      .filter(Boolean) as string[];
    fireEvent.change(
      within(first).getByRole('combobox', { name: /Assign pilot/ }),
      { target: { value: pilots[1] } },
    );
    fireEvent.change(
      within(second).getByRole('combobox', { name: /Assign pilot/ }),
      { target: { value: pilots[0] } },
    );
    next(); // -> Review
    expect(screen.getByTestId('battle-rules-summary')).toHaveTextContent(
      '1 house rule',
    );

    await submit();
    const { enrollment } = lastEnrollment();
    const firstId = first.getAttribute('data-testid')!.slice(12);
    const secondId = second.getAttribute('data-testid')!.slice(12);
    expect(enrollment.pilotAssignments).toEqual({
      [firstId]: pilots[1],
      [secondId]: pilots[0],
    });
    expect(
      enrollment.selectedPilots.map((p: { name: string }) => p.name),
    ).toEqual(['MechWarrior 1', 'MechWarrior 2']);
    expect(enrollment.selection).toEqual({
      baseId: 'mekstation',
      baseVersion: 1,
      overrides: { rangedPenaltyPerWound: 0 },
    });
    expect(mockRouterPush).toHaveBeenCalledWith(
      '/gameplay/campaigns/a%2Fb%20c/operations',
    );
    expectStoresUntouched();
  });

  it('keeps a pinned custom design revision in the enrollment', async () => {
    mockCreateSoloWorkspace.mockResolvedValue(undefined);
    listMock.mockResolvedValue([
      {
        id: 'custom-whm-7',
        name: 'Warhammer Custom',
        tonnage: 70,
        unitType: UnitType.BATTLEMECH,
        currentVersion: 3,
      },
    ] as never);
    await openWizard({ solo: true });
    await toRoster();
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Add saved design Warhammer Custom',
      }),
    );
    fireEvent.click(screen.getByTestId('add-pilot-btn'));
    next();
    await submit();
    expect(lastEnrollment().enrollment.selectedUnits).toEqual([
      expect.objectContaining({
        unitRef: 'custom-whm-7',
        unitSource: 'custom',
        sourceVersion: 3,
        name: 'Warhammer Custom',
        tonnage: 70,
      }),
    ]);
  });

  it('names unassigned units at review and sends nothing', async () => {
    await openWizard({ solo: true });
    await toRoster();
    addTemplate(0);
    addTemplate(1);
    fireEvent.click(screen.getByTestId('add-pilot-btn'));
    const secondName = within(unitRows()[1])
      .getByRole('combobox', { name: /Assign pilot/ })
      .getAttribute('aria-label')!
      .replace('Assign pilot to ', '');
    next();

    const issues = screen.getByTestId('solo-enrollment-issues');
    expect(issues).toHaveAttribute('role', 'alert');
    expect(issues).toHaveTextContent(`Assign a pilot to "${secondName}".`);
    await submit();
    expect(mockCreateSoloWorkspace).not.toHaveBeenCalled();
    expect(mockRouterPush).not.toHaveBeenCalled();
    expectStoresUntouched();
  });

  it('explains an empty roster instead of sending it', async () => {
    await openWizard({ solo: true });
    await toRoster();
    next();
    const issues = screen.getByTestId('solo-enrollment-issues');
    expect(issues).toHaveTextContent('Add at least one unit to the roster.');
    expect(issues).toHaveTextContent('Add at least one pilot.');
    await submit();
    expect(mockCreateSoloWorkspace).not.toHaveBeenCalled();
  });

  it('retries a lost response with the same campaign id', async () => {
    mockCreateSoloWorkspace
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(undefined);
    uuidSpy
      .mockReturnValueOnce(CAMPAIGN_ID)
      .mockReturnValueOnce('different-id');
    await openWizard({ solo: true });
    await toRoster();
    addTemplate(0);
    fireEvent.click(screen.getByTestId('add-pilot-btn'));
    next();

    await submit();
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to fetch');
    expect(mockRouterPush).not.toHaveBeenCalled();
    expect(screen.getByTestId('wizard-submit-btn')).toBeEnabled();

    await submit();
    expect(mockCreateSoloWorkspace).toHaveBeenCalledTimes(2);
    expect(mockCreateSoloWorkspace.mock.calls[1][0]).toBe(CAMPAIGN_ID);
    expect(mockCreateSoloWorkspace.mock.calls[1][1]).toEqual(
      mockCreateSoloWorkspace.mock.calls[0][1],
    );
    expect(mockRouterPush).toHaveBeenCalledWith(
      `/gameplay/campaigns/${CAMPAIGN_ID}/operations`,
    );
    expectStoresUntouched();
  });
});
