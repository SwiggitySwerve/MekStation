/**
 * A new custom campaign unit pins the saved-design revision it received.
 * A design whose index row cannot prove that revision (missing or
 * malformed `currentVersion`) is refused before any write, instead of
 * silently enrolling as version 1.
 *
 * @spec openspec/changes/preserve-design-and-campaign-unit-identity/specs/unit-entity-model/spec.md
 */
import '@testing-library/jest-dom';
import type { NextRouter } from 'next/router';

import { fireEvent, render, screen } from '@testing-library/react';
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

jest.mock('@/services/units/listCampaignSavedDesigns', () => ({
  listCampaignSavedDesigns: jest.fn(),
}));

import CreateCampaignPage from '@/components/gameplay/pages/campaigns/create/CreateCampaignPage';
import { listCampaignSavedDesigns } from '@/services/units/listCampaignSavedDesigns';
import { validateSavedBattleMechIndex } from '@/services/units/savedDesignIndex';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { clientSafeStorage } from '@/stores/utils/clientSafeStorage';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { SelectedUnit } from '../CreateCampaignPage.types';

import {
  resetCampaignCreationSubmitState,
  submitCampaignCreation,
} from '../CreateCampaignPage.submit';

const listMock = listCampaignSavedDesigns as jest.MockedFunction<
  typeof listCampaignSavedDesigns
>;
const mech = UnitType.BATTLEMECH;
// Exercise malformed values at the list API boundary as well as typed rows.
const row = (id: string, currentVersion?: unknown) => ({
  id,
  name: `Design ${id}`,
  tonnage: 70,
  unitType: mech,
  ...(currentVersion === undefined
    ? {}
    : { currentVersion: currentVersion as number }),
});
const originalFetch = global.fetch;

function resetWorld(): void {
  resetCampaignCreationSubmitState();
  resetCampaignStore();
  useCampaignPersistenceStore.getState().reset();
  useCampaignRosterStore.getState().reset();
  usePilotStore.setState({
    pilots: [],
    selectedPilotId: null,
    isLoading: false,
    error: null,
  });
  clientSafeStorage.removeItem('campaign-store');
  clientSafeStorage.removeItem('campaign-roster-store');
  mockRouterPush.mockClear();
  mockShowToast.mockClear();
  listMock.mockReset();
}

function installFetch(): jest.MockedFunction<typeof fetch> {
  const fetchMock = jest.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      const body =
        method === 'PUT'
          ? (JSON.parse(String(init?.body)) as { envelope: unknown }).envelope
          : { success: true };
      void input;
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => body,
      } as Response;
    },
  ) as jest.MockedFunction<typeof fetch>;
  global.fetch = fetchMock;
  return fetchMock;
}

async function openRosterStep(): Promise<void> {
  render(<CreateCampaignPage />);
  fireEvent.change(screen.getByTestId('campaign-name-input'), {
    target: { value: 'Pinned Revision Co.' },
  });
  for (let step = 0; step < 3; step += 1) {
    fireEvent.click(screen.getByTestId('wizard-next-btn'));
  }
  await screen.findByText(/saved designs/i, { selector: '[role="status"]' });
}

function submitInput(
  selectedUnits: SelectedUnit[],
  selectedPilots = [{ id: 'pilot-one', name: 'MechWarrior 1' }],
) {
  return {
    campaignType: CampaignType.MERCENARY,
    description: '',
    name: 'Pinned Revision Co.',
    pilotAssignments: {},
    router: {
      push: jest.fn().mockResolvedValue(true),
    } as unknown as NextRouter,
    selectedPilots,
    selectedPreset: CampaignPreset.STANDARD,
    selectedUnits,
    setIsSubmitting: jest.fn(),
    setLocalError: jest.fn(),
    showToast: jest.fn(),
    store: useCampaignStore(),
  };
}

describe('saved design index keeps unprovable versions visible but unpinned', () => {
  it('reports no version instead of defaulting to 1, and keeps explicit v1/v2', () => {
    const { options, rejected } = validateSavedBattleMechIndex([
      row('missing'),
      row('zero', 0),
      row('negative', -2),
      row('fraction', 1.5),
      row('string', '2'),
      row('nan', Number.NaN),
      row('unsafe', Number.MAX_SAFE_INTEGER + 1),
      row('v1', 1),
      row('v2', 2),
    ]);
    expect(rejected).toEqual([]);
    expect(
      options.map((option) => [option.id, option.currentVersion ?? null]),
    ).toEqual([
      ['missing', null],
      ['zero', null],
      ['negative', null],
      ['fraction', null],
      ['string', null],
      ['nan', null],
      ['unsafe', null],
      ['v1', 1],
      ['v2', 2],
    ]);
  });
});

describe('campaign wizard custom enrollment pins a provable revision', () => {
  beforeEach(() => {
    resetWorld();
    installFetch();
  });
  afterEach(() => {
    resetWorld();
    global.fetch = originalFetch;
  });

  it.each([
    ['missing', undefined],
    ['malformed', 0],
    ['malformed-string', '3'],
  ])(
    'refuses a %s currentVersion with an actionable reason and adds nothing',
    async (id, currentVersion) => {
      listMock.mockResolvedValue([row(id, currentVersion)]);
      await openRosterStep();
      fireEvent.click(
        await screen.findByRole('button', {
          name: `Add saved design Design ${id}`,
        }),
      );
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(`Design ${id}`);
      expect(alert).toHaveTextContent(/save it to the library/i);
      expect(document.querySelector('[data-unit-source="custom"]')).toBeNull();
      expect(screen.getByText('Units (0)')).toBeInTheDocument();
    },
  );

  it('enrolls explicit v1 and v2 with their own pinned revisions and clears the refusal', async () => {
    listMock.mockResolvedValue([row('broken'), row('one', 1), row('two', 2)]);
    await openRosterStep();
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Add saved design Design broken',
      }),
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Add saved design Design one' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Add saved design Design two' }),
    );
    expect(screen.queryByRole('alert')).toBeNull();
    const rows = Array.from(
      document.querySelectorAll('[data-unit-source="custom"]'),
    ).map((node) => [
      node.getAttribute('data-unit-ref'),
      node.getAttribute('data-source-version'),
    ]);
    expect(rows).toEqual([
      ['one', '1'],
      ['two', '2'],
    ]);
  });

  it('still enrolls stock templates as canonical version 1', async () => {
    listMock.mockResolvedValue([]);
    await openRosterStep();
    fireEvent.click(screen.getByTestId('add-unit-light-mech'));
    const added = document.querySelector('[data-unit-source="canonical"]');
    expect(added).toHaveAttribute('data-source-version', '1');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('campaign submit refuses unpinned custom enrollment before writes', () => {
  beforeEach(() => {
    resetWorld();
  });
  afterEach(() => {
    resetWorld();
    global.fetch = originalFetch;
  });

  it.each([
    ['missing', undefined],
    ['malformed', 2.5],
  ])(
    'refuses a %s custom sourceVersion before creating campaign, pilots or roster',
    async (_label, sourceVersion) => {
      const fetchMock = installFetch();
      const input = submitInput([
        {
          id: 'unit-custom',
          name: 'Warhammer WHM-6R Custom',
          tonnage: 70,
          unitRef: 'custom-whm',
          unitSource: 'custom',
          ...(sourceVersion === undefined ? {} : { sourceVersion }),
        },
      ]);
      await submitCampaignCreation(input);
      expect(useCampaignStore().getState().campaign).toBeNull();
      expect(useCampaignRosterStore.getState().units).toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(input.setLocalError).toHaveBeenLastCalledWith(
        expect.stringMatching(
          /Warhammer WHM-6R Custom.*save it to the library/i,
        ),
      );
      expect(input.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: 'error' }),
      );
      expect(input.router.push).not.toHaveBeenCalled();
    },
  );

  it.each([1, 2])(
    'persists an explicit custom v%i and canonical units unchanged',
    async (sourceVersion) => {
      installFetch();
      await submitCampaignCreation(
        submitInput(
          [
            {
              id: 'unit-custom',
              name: 'Warhammer WHM-6R Custom',
              tonnage: 70,
              unitRef: 'custom-whm',
              unitSource: 'custom',
              sourceVersion,
            },
            {
              id: 'unit-legacy',
              name: 'Locust LCT-1V',
              tonnage: 25,
              unitRef: 'locust-lct-1v',
            },
          ],
          [],
        ),
      );
      expect(
        useCampaignRosterStore
          .getState()
          .units.map((unit) => [unit.unitId, unit.sourceVersion]),
      ).toEqual([
        ['unit-custom', sourceVersion],
        ['unit-legacy', 1],
      ]);
    },
  );
});
