import {
  cleanup,
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';

import type { IUnitValidationResult } from '@/types/validation/UnitValidationInterfaces';
import type { UnitState } from '@/unit-editor/unitState';
import type { MechBuildConfig } from '@/utils/construction/constructionRules/types';

import { useUnitValidation } from '@/hooks/useUnitValidation';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { navigateToCampaignCustomizerReturn } from '@/lib/campaign/customizer/campaignCustomizerNavigation';
import {
  buildCampaignEditorUnitState,
  describeRefitChanges,
  extractMechBuildConfigFromUnitState,
} from '@/lib/campaign/customizer/campaignCustomizerSession';
import { loadCampaignRefitDesign } from '@/lib/campaign/customizer/campaignRefitAssignedDesign';
import { STANDARD_50_TON_CONFIGURATION } from '@/lib/campaign/refit/__tests__/standardConfiguration.test-helpers';
import { refitPartsCost } from '@/lib/campaign/refit/refitParts';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  commitRefitOrder,
  quoteRefit,
} from '@/stores/campaign/campaignRefitActions';
import { registerCampaignStoreAccessor } from '@/stores/campaign/campaignStoreAccessor';
import { UnitStoreContext, createUnitStore } from '@/stores/useUnitStore';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { RefitClass } from '@/types/campaign/Refit';
import { CockpitType } from '@/types/construction/CockpitType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';
import { createMountedEquipment } from '@/types/equipment/MountedEquipment';

import atlasDesign from '../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { CampaignCustomizerSessionProvider } from '../CampaignCustomizerSessionContext';
import { CampaignRefitCommandBar } from '../CampaignRefitCommandBar';
import { useRefitPartLimits } from '../refitWorkOf';

const mockPush = jest.fn();

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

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
  refitNeedsStarMap: () => false,
}));

const mockCommitRefitOrder = commitRefitOrder as jest.MockedFunction<
  typeof commitRefitOrder
>;
const mockNavigateToCampaignCustomizerReturn =
  navigateToCampaignCustomizerReturn as jest.MockedFunction<
    typeof navigateToCampaignCustomizerReturn
  >;

/** The part limits as the editor's issue list reads them. */
function IssueList() {
  return <p data-testid="issue-list">{useRefitPartLimits()?.join(' ')}</p>;
}

function renderCommandBar(options?: {
  readonly invalid?: boolean;
  readonly changed?: boolean;
  readonly patch?: Partial<UnitState>;
  readonly currentConfiguration?: MechBuildConfig;
  /** What the editor's issue list shows. */
  readonly issues?: IUnitValidationResult;
  /** The design the editor opened; the editor starts from it. */
  readonly opened?: Partial<UnitState>;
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
  const built = buildCampaignEditorUnitState({
    editorUnitId: route.editorUnitId,
    unit,
    currentConfiguration:
      options?.currentConfiguration ?? STANDARD_50_TON_CONFIGURATION,
    rulesLevel: RulesLevel.STANDARD,
  });
  const state = { ...built, ...options?.opened };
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
          options?.currentConfiguration ?? STANDARD_50_TON_CONFIGURATION,
        openedDesign: options?.opened ? state : null,
      }}
    >
      <UnitStoreContext.Provider value={store}>
        <CampaignRefitCommandBar
          onTabChange={onTabChange}
          issues={options?.issues ?? null}
        />
        <IssueList />
      </UnitStoreContext.Provider>
    </CampaignCustomizerSessionProvider>,
  );
  return { onTabChange, route, store };
}

describe('CampaignRefitCommandBar', () => {
  beforeEach(() => {
    mockPush.mockReset();
    mockNavigateToCampaignCustomizerReturn.mockReset();
    jest.mocked(quoteRefit).mockReset().mockReturnValue({
      price: 85_000,
      fromStores: [],
      barred: [],
      onTheWay: [],
      toBuy: [],
      leftOver: [],
      limits: [],
    });
    mockCommitRefitOrder.mockReset().mockResolvedValue({
      applied: true,
      order: {
        id: 'refit-1',
        unitId: 'campaign-unit-atlas',
        targetConfiguration: STANDARD_50_TON_CONFIGURATION,
        refitClass: RefitClass.EquipmentSwap,
        estimatedCost: 0,
        estimatedHours: 0,
        hoursCompleted: 0,
        status: 'in-progress',
        createdAt: '3025-01-03T00:00:00.000Z',
      },
    });
  });

  it('says only published refits may be ordered, and blocks any other', async () => {
    jest.spyOn(getCanonicalUnitService(), 'getIndex').mockResolvedValue([]);
    registerCampaignStoreAccessor(
      () =>
        ({
          getState: () => ({
            campaign: { options: { publishedRefitsOnly: true } },
          }),
        }) as never,
    );
    renderCommandBar({ changed: true });

    await waitFor(() =>
      expect(screen.getByTestId('campaign-refit-published')).toHaveTextContent(
        'there is no published',
      ),
    );
    expect(screen.getByTestId('campaign-refit-unpublished')).toBeVisible();
    expect(screen.getByTestId('campaign-refit-save')).toBeDisabled();
    registerCampaignStoreAccessor(() => null as never);
  });

  it('commits a valid campaign-origin edit as a refit order and returns to readiness', async () => {
    renderCommandBar({ changed: true });

    expect(screen.getByTestId('campaign-refit-command-bar')).toHaveTextContent(
      'Campaign Refit: Atlas',
    );
    // Build-count moved to its own prominent element (declutter wave) —
    // the context line now carries only the campaign metadata.
    expect(screen.getByTestId('campaign-refit-change-count')).toHaveTextContent(
      '1 change to this unit',
    );
    expect(screen.getByTestId('campaign-refit-context')).toHaveTextContent(
      formatCampaignDate('3025-01-03'),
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
        work: expect.objectContaining({ refitClass: RefitClass.C }),
      }),
    );
    await waitFor(() => {
      expect(mockNavigateToCampaignCustomizerReturn).toHaveBeenCalledWith(
        expect.objectContaining({ push: mockPush }),
        '/gameplay/campaigns/campaign-1/missions/mission-1/launch?unit=campaign-unit-atlas&refresh=deployment-validation&customizerResult=saved&refitOrderId=refit-1',
      );
    });
  });

  it('stays in the customizer with the edit when the order is refused, and can order again', async () => {
    mockCommitRefitOrder.mockResolvedValueOnce({
      applied: false,
      reason: 'The refit was not paid for in full.',
    });
    renderCommandBar({ changed: true });
    fireEvent.click(screen.getByTestId('campaign-refit-save'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The refit was not paid for in full.',
    );
    expect(mockNavigateToCampaignCustomizerReturn).not.toHaveBeenCalled();
    expect(screen.getByTestId('campaign-refit-change-count')).toHaveTextContent(
      '1 change to this unit',
    );
    fireEvent.click(screen.getByTestId('campaign-refit-save'));
    await waitFor(() =>
      expect(mockNavigateToCampaignCustomizerReturn).toHaveBeenCalledTimes(1),
    );
  });

  it.each([
    [10, 'must roll 10 or more on two dice'],
    [1, 'must roll 3 or more on two dice'],
    [13, 'it has to be done twice'],
  ])('says what a roll of %i asks of the technician', (target, words) => {
    const quote = {
      price: 0,
      fromStores: [],
      barred: [],
      onTheWay: [],
      toBuy: [],
      leftOver: [],
      limits: [],
      target,
    };
    jest.mocked(quoteRefit).mockReturnValue(quote);
    renderCommandBar({ changed: true });
    expect(screen.getByTestId('campaign-refit-check')).toHaveTextContent(words);
  });

  it('says work waits for the parts it buys', () => {
    jest.mocked(quoteRefit).mockReturnValue({
      price: 85_000,
      fromStores: [],
      barred: [],
      onTheWay: [],
      toBuy: [{ partId: 'ppc', value: 85_000 }],
      leftOver: [],
      limits: [],
    });
    renderCommandBar({ changed: true });
    expect(screen.getByTestId('campaign-refit-delivery')).toHaveTextContent(
      'Work starts when the parts you buy have arrived.',
    );
  });

  it('says what whole lots leave over for the stores', () => {
    jest.mocked(quoteRefit).mockReturnValue({
      price: 50_000,
      fromStores: [],
      barred: [],
      onTheWay: [],
      toBuy: [{ partId: 'armor', value: 50_000 }],
      leftOver: [
        { partId: 'standard-armor', partName: 'Armor Points', quantity: 72 },
      ],
      limits: [],
    });
    renderCommandBar({ changed: true });
    expect(screen.getByTestId('campaign-refit-left-over')).toHaveTextContent(
      'Armor and ammunition are bought in whole lots. Left over for your stores: 72 × Armor Points.',
    );
  });

  it('says which part it would wait for without end', () => {
    jest.mocked(quoteRefit).mockReturnValue({
      price: 85_000,
      fromStores: [],
      barred: ['ER PPC', 'LB 10-X AC'],
      onTheWay: [],
      toBuy: [{ partId: 'er-ppc', value: 85_000 }],
      leftOver: [],
      limits: [],
    });
    renderCommandBar({ changed: true });
    expect(screen.getByTestId('campaign-refit-barred')).toHaveTextContent(
      'This campaign finds no extinct parts, and nobody makes ER PPC, LB 10-X AC now. Work would wait until you cancel the refit.',
    );
    // As in MekHQ, it can still be ordered.
    expect(screen.getByTestId('campaign-refit-save')).toBeEnabled();
  });

  it('names the ordered spares it takes, and waits for them too', () => {
    jest.mocked(quoteRefit).mockReturnValue({
      price: 0,
      fromStores: [],
      barred: [],
      onTheWay: [{ partId: 'ppc', name: 'PPC', quantity: 2 }],
      toBuy: [],
      leftOver: [],
      limits: [],
    });
    renderCommandBar({ changed: true });
    expect(screen.getByTestId('campaign-refit-on-the-way')).toHaveTextContent(
      'Already on the way to your stores: 2 × PPC.',
    );
    expect(screen.getByTestId('campaign-refit-delivery')).toHaveTextContent(
      'Work starts when they have arrived.',
    );
  });

  it('shows the price, and refuses a refit the campaign cannot pay for', () => {
    renderCommandBar({ changed: true });
    expect(screen.getByTestId('campaign-refit-price')).toHaveTextContent(
      'This refit costs 85,000 C-bills, paid when you order it.',
    );
    cleanup();
    const refusal = 'This costs 85,000 C-bills and the campaign has 10.';
    jest.mocked(quoteRefit).mockReturnValue({
      price: 85_000,
      fromStores: [],
      barred: [],
      onTheWay: [],
      toBuy: [],
      leftOver: [],
      limits: [],
      refusal,
    });
    renderCommandBar({ changed: true });
    expect(screen.getByTestId('campaign-refit-price')).toHaveTextContent(
      refusal,
    );
    expect(screen.getByTestId('campaign-refit-save')).toBeDisabled();
    expect(screen.getByText('Valid Target')).toBeInTheDocument();
  });

  it('blocks a target the campaign may not buy, like the issue list', () => {
    const limit = 'Small Cockpit is not made before 3060.';
    jest.mocked(quoteRefit).mockReturnValue({
      price: 85_000,
      fromStores: [],
      barred: [],
      onTheWay: [],
      toBuy: [],
      leftOver: [],
      limits: [limit],
      refusal: limit,
    });
    renderCommandBar({ changed: true });
    expect(screen.getByText('Blocked Target')).toBeInTheDocument();
    expect(screen.getByTestId('issue-list')).toHaveTextContent(limit);
  });

  it('blocks a target while the editor lists an error', () => {
    const message = 'Heat Sink overlaps a fixed system in Head, slot 4.';
    const { onTabChange } = renderCommandBar({
      changed: true,
      issues: {
        results: [{ errors: [{ category: 'Slots', message }] }],
      } as unknown as IUnitValidationResult,
    });
    expect(screen.getByText('Blocked Target')).toBeInTheDocument();
    expect(screen.getByTestId('campaign-refit-save')).toBeDisabled();
    fireEvent.click(screen.getByText(`Critical Slots: ${message}`));
    expect(onTabChange).toHaveBeenCalledWith('criticals');
  });

  it('orders a target whose parts are newer than its year', async () => {
    await getEquipmentRegistry().initialize();
    const patch = {
      year: 2500,
      internalStructureType: InternalStructureType.ENDO_COMPOSITE,
    };
    const { store } = renderCommandBar({ changed: true, patch });
    const { result: editor } = renderHook(
      () => useUnitValidation({ debounceMs: 0 }).result,
      {
        wrapper: ({ children }) => (
          <UnitStoreContext.Provider value={store}>
            {children}
          </UnitStoreContext.Provider>
        ),
      },
    );
    const years = editor.current?.results.find(
      ({ ruleId }) => ruleId === 'VAL-BM-011',
    );
    expect(years?.warnings.map(({ message }) => message)).toContain(
      'Endo-Composite exists from 3067, this design is from 2500',
    );
    cleanup();

    renderCommandBar({
      changed: true,
      patch,
      issues: { ...editor.current!, results: [years!] },
    });
    expect(screen.queryByText('Blocked Target')).toBeNull();
    fireEvent.click(screen.getByTestId('campaign-refit-save'));
    await waitFor(() => expect(mockCommitRefitOrder).toHaveBeenCalledTimes(1));
  });

  it('names the parts that come from stores', () => {
    renderCommandBar({ changed: true });
    expect(screen.queryByTestId('campaign-refit-stores')).toBeNull();
    cleanup();
    jest.mocked(quoteRefit).mockReturnValue({
      price: 0,
      barred: [],
      onTheWay: [],
      toBuy: [],
      fromStores: [
        { partId: 'medium-laser', name: 'Medium Laser', quantity: 1 },
        { partId: 'heat-sink', name: 'Heat Sink', quantity: 2 },
      ],
      leftOver: [],
      limits: [],
    });
    renderCommandBar({ changed: true });
    expect(screen.getByTestId('campaign-refit-stores')).toHaveTextContent(
      'From your stores: Medium Laser, 2 × Heat Sink.',
    );
  });

  it('keeps no-delta refit saves disabled', () => {
    renderCommandBar();

    expect(screen.getByTestId('campaign-refit-change-count')).toHaveTextContent(
      '0 changes to this unit',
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
    expect(STANDARD_50_TON_CONFIGURATION).not.toHaveProperty('configuration');
    expect(STANDARD_50_TON_CONFIGURATION).not.toHaveProperty(
      'frankenStructure',
    );
    const donor = {
      type: 'STANDARD',
      typeByLocation: { LEFT_ARM: 'ENDO_STEEL' },
    };
    renderCommandBar({ patch: { frankenStructure: donor } });
    expect(screen.getByTestId('campaign-refit-change-count')).toHaveTextContent(
      '1 change to this unit',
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
      ...STANDARD_50_TON_CONFIGURATION,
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
      '0 changes to this unit',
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

const laser = {
  id: 'medium-laser',
  name: 'Medium Laser',
  category: EquipmentCategory.ENERGY_WEAPON,
  weight: 1,
  criticalSlots: 1,
  heat: 3,
  techBase: TechBase.INNER_SPHERE,
} as IEquipmentItem;

const mounted = (instanceId: string, location: MechLocation, slot: number) => ({
  ...createMountedEquipment(laser, instanceId),
  location,
  slots: [slot],
});

describe('CampaignRefitCommandBar loadout changes', () => {
  const opened = {
    equipment: [
      mounted('left', MechLocation.LEFT_ARM, 4),
      mounted('right', MechLocation.RIGHT_ARM, 4),
    ],
  };
  const count = () => screen.getByTestId('campaign-refit-change-count');
  const save = () => screen.getByTestId('campaign-refit-save');

  beforeEach(() => {
    jest
      .mocked(quoteRefit)
      .mockReset()
      .mockImplementation((work) => ({
        price: refitPartsCost(createDefaultCampaignOptions(), work),
        fromStores: [],
        barred: [],
        onTheWay: [],
        toBuy: [],
        leftOver: [],
        limits: [],
      }));
    mockCommitRefitOrder
      .mockReset()
      .mockResolvedValue({ applied: false, reason: 'Stop here.' });
  });

  it('saves a weapon-only change, with its price, class and reason', async () => {
    const { store } = renderCommandBar({ opened });
    act(() => {
      store.getState().removeEquipment('left');
      const id = store
        .getState()
        .addEquipment({ ...laser, id: 'ppc', name: 'PPC' });
      store.getState().updateEquipmentLocation(id, MechLocation.LEFT_ARM, [4]);
    });
    expect(count()).toHaveTextContent('1 change to this unit');
    expect(screen.getByTestId('campaign-refit-price')).toHaveTextContent(
      'This refit costs 200,000 C-bills, paid when you order it.',
    );
    expect(screen.getByTestId('campaign-refit-class')).toHaveTextContent(
      'Class B Refit: field work. It takes 12 hours.Adding PPC to the Left Arm, where something was removed',
    );
    expect(save()).toBeEnabled();
    fireEvent.click(save());
    await waitFor(() =>
      expect(mockCommitRefitOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          work: expect.objectContaining({
            refitClass: RefitClass.B,
            hours: 12,
          }),
        }),
      ),
    );
  });

  it('shows no change for the design as it was opened', () => {
    renderCommandBar({ opened });
    expect(count()).toHaveTextContent('0 changes to this unit');
    expect(save()).toBeDisabled();
    expect(screen.queryByTestId('campaign-refit-price')).toBeNull();
    expect(screen.getByTestId('campaign-refit-no-delta')).toHaveTextContent(
      'No refit order will be created until you change something on this unit.',
    );
  });

  it('shows no change after a weapon is added and removed again', () => {
    const { store } = renderCommandBar({ opened });
    let id = '';
    act(() => {
      id = store.getState().addEquipment(laser);
    });
    expect(count()).toHaveTextContent('1 change to this unit');
    act(() => store.getState().removeEquipment(id));
    expect(count()).toHaveTextContent('0 changes to this unit');
    expect(save()).toBeDisabled();
  });

  it('counts a weapon turned to face the rear', () => {
    const { store } = renderCommandBar({ opened });
    act(() => store.getState().setEquipmentRearMounted('left', true));
    expect(count()).toHaveTextContent('1 change to this unit');
    expect(save()).toBeEnabled();
  });

  it('saves armor moved between two locations with the same total', () => {
    const { store } = renderCommandBar({ opened });
    const armor = store.getState().armorAllocation;
    act(() =>
      store.setState({
        armorAllocation: {
          ...armor,
          [MechLocation.LEFT_ARM]: armor[MechLocation.LEFT_ARM] - 2,
          [MechLocation.RIGHT_ARM]: armor[MechLocation.RIGHT_ARM] + 2,
        },
      }),
    );
    expect(count()).toHaveTextContent('1 change to this unit');
    expect(screen.getByTestId('campaign-refit-price')).toHaveTextContent(
      'This refit is free.',
    );
    expect(save()).toBeEnabled();
  });

  it('orders a changed arm actuator like any part', () => {
    const { store } = renderCommandBar({ opened });
    act(() =>
      store.getState().setArmActuator(MechLocation.LEFT_ARM, 'hand', false),
    );
    expect(count()).toHaveTextContent('1 change to this unit');
    expect(screen.getByTestId('campaign-refit-class')).toHaveTextContent(
      'Class A Refit: field work. It takes 3 hours.Removing components',
    );
    expect(save()).toBeEnabled();
  });

  it('says that bigger work costs a quality level', () => {
    const { store } = renderCommandBar({ opened });
    act(() => store.getState().setCockpitType(CockpitType.SMALL));
    expect(screen.getByTestId('campaign-refit-class')).toHaveTextContent(
      /^Class E Refit: .* hours\. The unit loses one quality level, because no refit kit is used\./,
    );
  });

  it('refuses a change of quirks alone, and says why', () => {
    const { store } = renderCommandBar({ opened });
    act(() => store.setState({ quirks: ['easy_maintain'] }));
    expect(count()).toHaveTextContent('1 change to this unit');
    expect(screen.getByTestId('campaign-refit-no-work')).toHaveTextContent(
      'These changes need no work on the unit: quirks belong to a design',
    );
    expect(save()).toBeDisabled();
    expect(screen.queryByTestId('campaign-refit-price')).toBeNull();
    expect(screen.queryByTestId('campaign-refit-class')).toBeNull();
  });

  it('refuses a design made too heavy by its weapons', () => {
    const { store } = renderCommandBar({ opened: {} });
    act(() => {
      const id = store.getState().addEquipment({ ...laser, weight: 40 });
      store
        .getState()
        .updateEquipmentLocation(id, MechLocation.RIGHT_TORSO, [0]);
    });
    expect(screen.getByTestId('campaign-refit-overweight')).toHaveTextContent(
      /^This design is [\d.]+ tons too heavy\. Remove something before ordering\.$/,
    );
    expect(screen.getByText('Blocked Target')).toBeInTheDocument();
    expect(screen.getByTestId('campaign-refit-save')).toBeDisabled();
    expect(screen.queryByTestId('campaign-refit-price')).toBeNull();
  });

  it('names each kind of unplaced item once, with its number', () => {
    const { store } = renderCommandBar({ opened });
    act(() => {
      store.getState().addEquipment(laser);
      store.getState().addEquipment(laser);
    });
    expect(screen.getByTestId('campaign-refit-unplaced')).toHaveTextContent(
      `Place these items on the unit before ordering: 2 × ${laser.name}.`,
    );
    expect(screen.getByText('Blocked Target')).toBeInTheDocument();
  });

  it('asks for a new weapon to be placed before the refit is ordered', () => {
    const { store } = renderCommandBar({ opened });
    act(() => {
      store.getState().addEquipment(laser);
    });
    expect(screen.getByTestId('campaign-refit-unplaced')).toHaveTextContent(
      'Place these items on the unit before ordering: Medium Laser.',
    );
    expect(screen.queryByTestId('campaign-refit-price')).toBeNull();
    expect(save()).toBeDisabled();
  });
});

/** The real design, opened and edited through the editor's own store. */
async function openAtlas() {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
  const loaded = await loadCampaignRefitDesign({
    campaignId: 'campaign-1',
    unit: {
      unitId: 'unit-atlas',
      unitName: 'Atlas',
      chassisVariant: 'AS7-D',
      readiness: 'Ready',
      unitRef: 'atlas-as7-d',
      unitSource: 'canonical',
    },
    editorUnitId: '3f8b2c1e-4d5a-4b6c-9e7f-0a1b2c3d4e5f',
    rulesLevel: RulesLevel.STANDARD,
    read: async () => ({
      kind: 'bound',
      unitSource: 'canonical',
      design: atlasDesign as never,
      digest: 'a'.repeat(64),
    }),
  });
  if (loaded.kind !== 'assigned') throw new Error(JSON.stringify(loaded));
  const opened = loaded.state;
  const store = createUnitStore(opened);
  const changes = () =>
    describeRefitChanges(
      extractMechBuildConfigFromUnitState(opened),
      extractMechBuildConfigFromUnitState(store.getState()),
      opened,
      store.getState(),
    );
  return { opened, store, changes };
}

const NOTHING = { count: 0, unplaced: [] };

describe('describeRefitChanges on an opened design', () => {
  it('finds nothing whatever the ids and order of the items', async () => {
    const { store, changes } = await openAtlas();
    expect(changes()).toEqual(NOTHING);
    store.setState({
      equipment: [...store.getState().equipment]
        .reverse()
        .map((item, index) => ({ ...item, instanceId: `new-${index}` })),
    });
    expect(changes()).toEqual(NOTHING);
  });

  it('counts one removed weapon as one loadout change', async () => {
    const { store, changes } = await openAtlas();
    const laser = store
      .getState()
      .equipment.find((item) => item.equipmentId === 'medium-laser')!;
    store.getState().removeEquipment(laser.instanceId);
    expect(changes()).toEqual({ count: 1, unplaced: [] });
  });

  it('leaves the heat sinks placed when their number goes up and back', async () => {
    const { store, changes } = await openAtlas();
    const { heatSinkCount, setHeatSinkCount } = store.getState();
    setHeatSinkCount(heatSinkCount + 2);
    expect(changes()).toEqual({
      count: 1,
      unplaced: ['Heat Sink', 'Heat Sink'],
    });
    setHeatSinkCount(heatSinkCount);
    expect(changes()).toEqual(NOTHING);
  });

  it('asks for a place for each slot of a new frame', async () => {
    const { store, changes } = await openAtlas();
    store
      .getState()
      .setInternalStructureType(InternalStructureType.ENDO_STEEL_IS);
    const { count, unplaced } = changes();
    expect(count).toBe(1);
    expect(unplaced).toHaveLength(14);
  });
});
