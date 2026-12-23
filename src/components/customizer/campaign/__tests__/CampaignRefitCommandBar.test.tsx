import {
  cleanup,
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import React from 'react';

import type { UnitState } from '@/unit-editor/unitState';
import type { MechBuildConfig } from '@/utils/construction/constructionRules/types';

import { navigateToCampaignCustomizerReturn } from '@/lib/campaign/customizer/campaignCustomizerNavigation';
import { buildCampaignEditorUnitState } from '@/lib/campaign/customizer/campaignCustomizerSession';
import { DEFAULT_UNIT_CONFIGURATION } from '@/lib/campaign/refit/unitConfiguration';
import {
  commitRefitOrder,
  quoteRefit,
} from '@/stores/campaign/campaignRefitActions';
import { UnitStoreContext, createUnitStore } from '@/stores/useUnitStore';
import { RefitClass } from '@/types/campaign/Refit';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { RulesLevel } from '@/types/enums/RulesLevel';

import { CampaignCustomizerSessionProvider } from '../CampaignCustomizerSessionContext';
import { CampaignRefitCommandBar } from '../CampaignRefitCommandBar';

const mockPush = jest.fn();

jest.mock('next/router', () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

jest.mock('@/lib/campaign/customizer/campaignCustomizerNavigation', () => ({
  navigateToCampaignCustomizerReturn: jest.fn(),
}));

jest.mock('@/stores/campaign/campaignRefitActions', () => ({
  commitRefitOrder: jest.fn(),
  quoteRefit: jest.fn(),
}));

const mockSaveCampaign = jest.fn();

jest.mock('@/stores/campaign/useCampaignPersistenceStore', () => ({
  hasUnsettledCampaignPersistence: () => false,
  useCampaignPersistenceStore: {
    getState: () => ({ saveCampaign: mockSaveCampaign }),
  },
}));

const mockCommitRefitOrder = commitRefitOrder as jest.MockedFunction<
  typeof commitRefitOrder
>;
const mockNavigateToCampaignCustomizerReturn =
  navigateToCampaignCustomizerReturn as jest.MockedFunction<
    typeof navigateToCampaignCustomizerReturn
  >;

function renderCommandBar(options?: {
  readonly invalid?: boolean;
  readonly changed?: boolean;
  readonly patch?: Partial<UnitState>;
  readonly currentConfiguration?: MechBuildConfig;
}) {
  const unit = {
    unitId: 'campaign-unit-atlas',
    unitName: 'Atlas',
    chassisVariant: 'AS7-D',
    readiness: 'Ready' as const,
  };
  const route = {
    mode: 'campaign-refit' as const,
    campaignId: 'campaign-1',
    unitId: unit.unitId,
    missionId: 'mission-1',
    returnTo: 'mission-readiness' as const,
    campaignDate: '3025-01-03T00:00:00.000Z',
    budget: 1000000,
    rulesLevel: RulesLevel.STANDARD,
    refitConstraints: 'campaign-owned-refit',
    editorUnitId: '11111111-1111-4111-8111-111111111111',
  };
  const state = buildCampaignEditorUnitState({
    editorUnitId: route.editorUnitId,
    unit,
    currentConfiguration:
      options?.currentConfiguration ?? DEFAULT_UNIT_CONFIGURATION,
    rulesLevel: RulesLevel.STANDARD,
  });
  const store = createUnitStore({
    ...state,
    engineRating: options?.invalid ? 9999 : state.engineRating,
    heatSinkCount: options?.changed
      ? state.heatSinkCount + 1
      : state.heatSinkCount,
    ...options?.patch,
  });
  const onTabChange = jest.fn();
  render(
    <CampaignCustomizerSessionProvider
      session={{
        route,
        unit,
        campaignName: 'Gray Death Legion',
        currentConfiguration:
          options?.currentConfiguration ?? DEFAULT_UNIT_CONFIGURATION,
        returnHref: '/gameplay/campaigns/campaign-1/missions/mission-1/launch',
      }}
    >
      <UnitStoreContext.Provider value={store}>
        <CampaignRefitCommandBar onTabChange={onTabChange} />
      </UnitStoreContext.Provider>
    </CampaignCustomizerSessionProvider>,
  );
  return { onTabChange, route, store };
}

describe('CampaignRefitCommandBar', () => {
  beforeEach(() => {
    mockPush.mockReset();
    mockNavigateToCampaignCustomizerReturn.mockReset();
    mockSaveCampaign.mockReset().mockResolvedValue({ status: 'saved' });
    jest.mocked(quoteRefit).mockReset().mockReturnValue({ price: 85_000 });
    mockCommitRefitOrder.mockReset().mockResolvedValue({
      applied: true,
      order: {
        id: 'refit-1',
        unitId: 'campaign-unit-atlas',
        targetConfiguration: DEFAULT_UNIT_CONFIGURATION,
        refitClass: RefitClass.EquipmentSwap,
        estimatedCost: 0,
        estimatedHours: 0,
        hoursCompleted: 0,
        status: 'in-progress',
        createdAt: '3025-01-03T00:00:00.000Z',
      },
    });
  });

  it('commits a valid campaign-origin edit as a refit order and returns to readiness', async () => {
    renderCommandBar({ changed: true });

    expect(screen.getByTestId('campaign-refit-command-bar')).toHaveTextContent(
      'Campaign Refit: Atlas',
    );
    // Build-count moved to its own prominent element (declutter wave) —
    // the context line now carries only the campaign metadata.
    expect(screen.getByTestId('campaign-refit-change-count')).toHaveTextContent(
      '1 build field changed',
    );
    expect(screen.getByTestId('campaign-refit-context')).toHaveTextContent(
      '3025-01-03',
    );
    expect(screen.getByTestId('campaign-refit-context')).toHaveTextContent(
      'Campaign refit limits',
    );
    expect(screen.getByTestId('campaign-refit-context')).not.toHaveTextContent(
      '3025-01-03T00:00:00.000Z',
    );
    expect(screen.getByTestId('campaign-refit-context')).not.toHaveTextContent(
      'campaign-owned-refit',
    );

    fireEvent.click(screen.getByTestId('campaign-refit-save'));

    expect(mockCommitRefitOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        unitId: 'campaign-unit-atlas',
        currentConfiguration: DEFAULT_UNIT_CONFIGURATION,
      }),
    );
    await waitFor(() => expect(mockSaveCampaign).toHaveBeenCalledTimes(1));
    await waitFor(() => {
      expect(mockNavigateToCampaignCustomizerReturn).toHaveBeenCalledWith(
        expect.objectContaining({ push: mockPush }),
        '/gameplay/campaigns/campaign-1/missions/mission-1/launch?unit=campaign-unit-atlas&refresh=deployment-validation&customizerResult=saved&refitOrderId=refit-1',
      );
    });
  });

  it('stays in the customizer when the server refuses the refit save', async () => {
    mockSaveCampaign.mockResolvedValue({
      status: 'conflict',
      conflictServerRecord: {},
      conflict: null,
    });
    renderCommandBar({ changed: true });

    fireEvent.click(screen.getByTestId('campaign-refit-save'));

    expect(
      await screen.findByTestId('campaign-refit-save-error'),
    ).toHaveTextContent('Campaign changed on another client');
    expect(mockNavigateToCampaignCustomizerReturn).not.toHaveBeenCalled();
  });

  it('retries persistence of the same order instead of committing a duplicate', async () => {
    mockSaveCampaign.mockResolvedValueOnce({
      status: 'error',
      errorMessage: 'Save failed.',
    });
    renderCommandBar({ changed: true });
    fireEvent.click(screen.getByTestId('campaign-refit-save'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Save failed.');
    fireEvent.click(screen.getByTestId('campaign-refit-save'));
    await waitFor(() =>
      expect(mockNavigateToCampaignCustomizerReturn).toHaveBeenCalledTimes(1),
    );
    expect(mockCommitRefitOrder).toHaveBeenCalledTimes(1);
    expect(mockSaveCampaign).toHaveBeenCalledTimes(2);
  });

  it('surfaces an open-order rejection without attempting a save', async () => {
    mockCommitRefitOrder.mockResolvedValue({
      applied: false,
      reason: 'This unit already has an open refit order.',
    });
    renderCommandBar({ changed: true });
    fireEvent.click(screen.getByTestId('campaign-refit-save'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This unit already has an open refit order.',
    );
    expect(mockSaveCampaign).not.toHaveBeenCalled();
  });

  it('shows the price, and refuses a refit the campaign cannot pay for', () => {
    renderCommandBar({ changed: true });
    expect(screen.getByTestId('campaign-refit-price')).toHaveTextContent(
      'This refit costs 85,000 C-bills, paid when you order it.',
    );
    cleanup();
    const refusal = 'This costs 85,000 C-bills and the campaign has 10.';
    jest.mocked(quoteRefit).mockReturnValue({ price: 85_000, refusal });
    renderCommandBar({ changed: true });
    expect(screen.getByTestId('campaign-refit-price')).toHaveTextContent(
      refusal,
    );
    expect(screen.getByTestId('campaign-refit-save')).toBeDisabled();
  });

  it('keeps no-delta refit saves disabled', () => {
    renderCommandBar();

    expect(screen.getByTestId('campaign-refit-change-count')).toHaveTextContent(
      '0 build fields changed',
    );
    expect(screen.getByTestId('campaign-refit-no-delta')).toHaveTextContent(
      'No refit order will be created',
    );
    expect(screen.getByTestId('campaign-refit-save')).toBeDisabled();

    fireEvent.click(screen.getByTestId('campaign-refit-save'));

    expect(mockCommitRefitOrder).not.toHaveBeenCalled();
    expect(mockNavigateToCampaignCustomizerReturn).not.toHaveBeenCalled();
  });

  it('counts a donor-only edit against a legacy config without context keys', async () => {
    expect(DEFAULT_UNIT_CONFIGURATION).not.toHaveProperty('configuration');
    expect(DEFAULT_UNIT_CONFIGURATION).not.toHaveProperty('frankenStructure');
    const donor = {
      type: 'STANDARD',
      typeByLocation: { LEFT_ARM: 'ENDO_STEEL' },
    };
    renderCommandBar({ patch: { frankenStructure: donor } });
    expect(screen.getByTestId('campaign-refit-change-count')).toHaveTextContent(
      '1 build field changed',
    );
    expect(screen.getByTestId('campaign-refit-save')).toBeEnabled();
    fireEvent.click(screen.getByTestId('campaign-refit-save'));
    await waitFor(() =>
      expect(mockCommitRefitOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          targetConfiguration: expect.objectContaining({
            frankenStructure: donor,
          }),
        }),
      ),
    );
    await waitFor(() =>
      expect(mockNavigateToCampaignCustomizerReturn).toHaveBeenCalledTimes(1),
    );
  });

  it('keeps nested donor no-ops disabled after re-extraction with different key order', () => {
    const currentConfiguration = {
      ...DEFAULT_UNIT_CONFIGURATION,
      configuration: MechConfiguration.BIPED,
      frankenStructure: {
        type: 'STANDARD',
        typeByLocation: { LEFT_ARM: 'ENDO_STEEL', RIGHT_ARM: 'STANDARD' },
        locationTonnage: { LEFT_ARM: 50, RIGHT_ARM: 50 },
      },
    };
    const { store } = renderCommandBar({ currentConfiguration });
    act(() =>
      store.setState({
        frankenStructure: {
          locationTonnage: { RIGHT_ARM: 50, LEFT_ARM: 50 },
          typeByLocation: { RIGHT_ARM: 'STANDARD', LEFT_ARM: 'ENDO_STEEL' },
          type: 'STANDARD',
        },
      }),
    );
    expect(screen.getByTestId('campaign-refit-change-count')).toHaveTextContent(
      '0 build fields changed',
    );
    expect(screen.getByTestId('campaign-refit-save')).toBeDisabled();
    fireEvent.click(screen.getByTestId('campaign-refit-save'));
    expect(mockCommitRefitOrder).not.toHaveBeenCalled();
  });

  it('blocks an overweight Tripod in the preview before save', () => {
    renderCommandBar({
      patch: {
        configuration: MechConfiguration.TRIPOD,
        engineRating: 300,
        heatSinkCount: 20,
      },
    });
    expect(screen.getByTestId('campaign-refit-save')).toBeDisabled();
    expect(screen.getByTestId('campaign-refit-validation')).toHaveTextContent(
      '50.5t',
    );
  });

  it('revalidates donor-only edits and saves the same donor input', async () => {
    const { store } = renderCommandBar({
      patch: { engineRating: 300, heatSinkCount: 20 },
    });
    expect(screen.getByTestId('campaign-refit-save')).toBeEnabled();
    act(() =>
      store.setState({
        frankenStructure: {
          type: 'STANDARD',
          typeByLocation: { LEFT_ARM: 'REINFORCED' },
          locationTonnage: { LEFT_ARM: 100 },
        },
      }),
    );
    expect(screen.getByTestId('campaign-refit-save')).toBeDisabled();
    const donor: NonNullable<UnitState['frankenStructure']> = {
      type: 'STANDARD',
      typeByLocation: { LEFT_ARM: 'ENDO_STEEL' },
    };
    act(() => store.setState({ frankenStructure: donor }));
    expect(screen.getByTestId('campaign-refit-save')).toBeEnabled();
    fireEvent.click(screen.getByTestId('campaign-refit-save'));
    await waitFor(() =>
      expect(mockCommitRefitOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          targetConfiguration: expect.objectContaining({
            configuration: MechConfiguration.BIPED,
            frankenStructure: donor,
          }),
        }),
      ),
    );
    await waitFor(() =>
      expect(mockNavigateToCampaignCustomizerReturn).toHaveBeenCalledTimes(1),
    );
  });

  it('blocks invalid refit targets with tab-level resolution controls', () => {
    const { onTabChange } = renderCommandBar({ invalid: true });

    expect(screen.getByTestId('campaign-refit-save')).toBeDisabled();
    expect(screen.getByTestId('campaign-refit-validation')).toHaveTextContent(
      'Resolve before saving',
    );

    const resolutionButton = screen
      .getAllByRole('button')
      .find((button) =>
        /^(structure|armor|overview):/i.test(button.textContent ?? ''),
      );
    expect(resolutionButton).toBeDefined();
    fireEvent.click(resolutionButton!);
    expect(onTabChange).toHaveBeenCalledWith(expect.any(String));
    expect(mockCommitRefitOrder).not.toHaveBeenCalled();
  });
});
