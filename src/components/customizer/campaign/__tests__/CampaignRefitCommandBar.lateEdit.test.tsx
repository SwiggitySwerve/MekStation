/**
 * Editing goes on while a refit is ordered. These tests run the order itself:
 * the library save, the campaign's trade save and the return to the campaign.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { navigateToCampaignCustomizerReturn } from '@/lib/campaign/customizer/campaignCustomizerNavigation';
import { extractMechBuildConfigFromUnitState } from '@/lib/campaign/customizer/campaignCustomizerSession';
import { loadCampaignRefitDesign } from '@/lib/campaign/customizer/campaignRefitAssignedDesign';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { acknowledgeTradeSave } from '@/stores/campaign/__tests__/acknowledgeTradeSave.test-helpers';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { getUnitEditHistory } from '@/stores/unit/unitEditHistory';
import {
  createUnitFromFullState,
  getUnitStore,
} from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { UnitStoreContext } from '@/stores/useUnitStore';
import { Money } from '@/types/campaign/Money';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { generateUUID } from '@/utils/uuid';

import atlas from '../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { CampaignCustomizerSessionProvider } from '../CampaignCustomizerSessionContext';
import { CampaignRefitCommandBar } from '../CampaignRefitCommandBar';
import { REFIT_DESIGN_CHANGED } from '../saveRefitDesign';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/lib/campaign/customizer/campaignCustomizerNavigation', () => ({
  navigateToCampaignCustomizerReturn: jest.fn(),
}));

const unit: IRosterUnitProjection = {
  unitId: 'roster-atlas',
  unitRef: atlas.id,
  unitSource: 'canonical',
  unitName: 'Atlas AS7-D',
  chassisVariant: 'AS7-D',
  readiness: 'Ready',
};
const live = () => campaignStore().getState().campaign!;

/** The steps of an order that wait for an answer, in their order. */
const STEPS = ['name', 'design', 'check', 'campaign'] as const;
type Step = (typeof STEPS)[number];
/** What the player does while the order waits at a step. */
let during: Partial<Record<Step, () => void>>;
let steps: Step[];
let editorId: string;
type SavedArmor = Partial<Record<MechLocation, number>>;
/** The left and right arm armor of each design sent to the library. */
let savedArms: unknown[];

async function answer<T>(step: Step, value: () => T): Promise<Awaited<T>> {
  if (!steps.includes(step)) {
    steps.push(step);
    await Promise.resolve();
    act(() => during[step]?.());
  }
  return await value();
}

const editor = () => getUnitStore(editorId)!;
const setArm = (arm: MechLocation, armor: number) =>
  editor().getState().setLocationArmor(arm, armor);
const editRightArm = () => setArm(MechLocation.RIGHT_ARM, 29);
const arms = ({ armorAllocation: armor } = editor().getState()) => [
  armor[MechLocation.LEFT_ARM],
  armor[MechLocation.RIGHT_ARM],
];

async function orderRefit(rightAfter?: () => void): Promise<void> {
  fireEvent.click(screen.getByTestId('campaign-refit-save'));
  if (rightAfter) act(rightAfter);
  await act(async () => {
    const deadline = Date.now() + 10_000;
    const settled = () =>
      jest.mocked(navigateToCampaignCustomizerReturn).mock.calls.length > 0 ||
      screen.queryByRole('alert');
    while (!settled() && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 5));
  });
}

beforeEach(async () => {
  during = {};
  steps = [];
  savedArms = [];
  jest.mocked(navigateToCampaignCustomizerReturn).mockReset();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  useCampaignPersistenceStore.getState().reset();
  campaignStore().getState().createCampaign('Refit', 'mercenary');
  const forces = campaignStore().getState().getForcesStore()!;
  forces.getState().updateForce(live().rootForceId, { unitIds: [unit.unitId] });
  campaignStore()
    .getState()
    .updateCampaign({
      forces: new Map(forces.getState().forces),
      finances: { transactions: [], balance: new Money(1_000_000) },
    });
  useCampaignRosterStore.getState().initRoster(live().id);
  useCampaignRosterStore.getState().addUnit(unit);
  useCampaignPersistenceStore.setState({
    dirty: false,
    saveCampaign: () => answer('campaign', acknowledgeTradeSave),
  });

  let saved: unknown;
  jest
    .spyOn(customUnitApiService, 'suggestCloneName')
    .mockImplementation(async (chassis, variant) =>
      answer('name', () => ({
        chassis,
        variant,
        suggestedVariant: `${variant} Refit`,
      })),
    );
  jest
    .spyOn(customUnitApiService, 'create')
    .mockImplementation(async (design) => {
      saved = JSON.parse(JSON.stringify(design));
      const { allocation } = (saved as { armor: { allocation: SavedArmor } })
        .armor;
      savedArms.push([
        allocation[MechLocation.LEFT_ARM],
        allocation[MechLocation.RIGHT_ARM],
      ]);
      return answer('design', () => ({
        success: true,
        id: 'custom-refit',
        version: 1,
      }));
    });
  jest
    .spyOn(customUnitApiService, 'getVersion')
    .mockImplementation(async (id, version) =>
      answer('check', () => ({
        version,
        savedAt: '3025-01-01T00:00:00.000Z',
        notes: null,
        revertSource: null,
        data: { ...(saved as object), id } as never,
      })),
    );

  editorId = generateUUID();
  const rulesLevel = RulesLevel.STANDARD;
  const opened = await loadCampaignRefitDesign({
    campaignId: live().id,
    unit,
    editorUnitId: editorId,
    rulesLevel,
    read: async () =>
      ({ kind: 'bound', unitSource: 'canonical', design: atlas }) as never,
  });
  if (opened.kind !== 'assigned') throw new Error(JSON.stringify(opened));
  createUnitFromFullState(opened.state);
  useTabManagerStore
    .getState()
    .addTab({ id: editorId, name: unit.unitName, tonnage: 100 });
  render(
    <CampaignCustomizerSessionProvider
      session={{
        route: {
          mode: 'campaign-refit',
          campaignId: live().id,
          unitId: unit.unitId,
          returnTo: 'mission-readiness',
          missionId: 'mission-1',
          campaignDate: '3025-01-03T00:00:00.000Z',
          budget: 1_000_000,
          rulesLevel,
          refitConstraints: 'campaign-owned-refit',
          editorUnitId: editorId,
        },
        unit,
        campaignName: live().name,
        currentConfiguration: extractMechBuildConfigFromUnitState(opened.state),
        openedDesign: opened.state,
      }}
    >
      <UnitStoreContext.Provider value={editor()}>
        <CampaignRefitCommandBar onTabChange={jest.fn()} issues={null} />
      </UnitStoreContext.Provider>
    </CampaignCustomizerSessionProvider>,
  );
  act(() => setArm(MechLocation.LEFT_ARM, 30));
  expect(arms()).toEqual([30, 34]);
});

afterEach(() => {
  jest.restoreAllMocks();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

function expectOrdered(): void {
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(steps).toEqual(STEPS);
  expect(live().refitOrders).toMatchObject([
    { status: 'in-progress', targetDesign: { unitRef: 'custom-refit' } },
  ]);
  expect(savedArms).toEqual([[30, 34]]);
  expect(navigateToCampaignCustomizerReturn).toHaveBeenCalledTimes(1);
}

it('leaves the editor without unsaved changes when nothing was edited meanwhile', async () => {
  expect(editor().getState().isModified).toBe(true);
  await orderRefit();
  expectOrdered();
  expect(editor().getState().isModified).toBe(false);
});

it.each(['check', 'campaign'] as const)(
  'keeps an edit made after the design was saved as unsaved (%s)',
  async (step) => {
    during[step] = editRightArm;
    await orderRefit();
    expectOrdered();
    expect(arms()).toEqual([30, 29]);
    expect(editor().getState().isModified).toBe(true);
    // Taking it back leaves the ordered design, which is saved.
    act(() => getUnitEditHistory(editor()).getState().undo());
    expect(arms()).toEqual([30, 34]);
    expect(editor().getState().isModified).toBe(false);
  },
);

it('orders nothing when the design changes while it is being saved', async () => {
  during.design = editRightArm;
  await orderRefit();
  expect(screen.getByRole('alert')).toHaveTextContent(
    'newer browser draft changes remain',
  );
  expect(live().refitOrders ?? []).toEqual([]);
  expect(navigateToCampaignCustomizerReturn).not.toHaveBeenCalled();
  expect(editor().getState().isModified).toBe(true);
});

/** Fits a PPC, which costs 200,000 C-bills, where the AC/20 was. */
function swapCannonForPpc(): void {
  const { equipment, removeEquipment, addEquipment, updateEquipmentLocation } =
    editor().getState();
  const cannon = equipment.find(({ equipmentId }) => equipmentId === 'ac-20')!;
  removeEquipment(cannon.instanceId);
  const ppc = getEquipmentLookupService().getById('ppc')!;
  updateEquipmentLocation(
    addEquipment(ppc),
    cannon.location as MechLocation,
    cannon.slots!.slice(0, 3),
  );
}
const holdsPpc = (design: unknown) =>
  (design as typeof atlas).equipment.some(({ id }) => id === 'ppc');

it.each(['right after the press', 'while a name is looked up'])(
  'orders only the design it priced, and one edited %s at its own price',
  async (moment) => {
    if (moment === 'right after the press') await orderRefit(swapCannonForPpc);
    else {
      during.name = swapCannonForPpc;
      await orderRefit();
    }
    expect(screen.getByRole('alert')).toHaveTextContent(REFIT_DESIGN_CHANGED);
    expect(savedArms).toEqual([]);
    expect(live().refitOrders ?? []).toEqual([]);
    expect(live().finances.balance.amount).toBe(1_000_000);
    expect(navigateToCampaignCustomizerReturn).not.toHaveBeenCalled();
    // The newer edit is kept, still unsaved, and the bar shows its price.
    expect(editor().getState().isModified).toBe(true);
    expect(screen.getByTestId('campaign-refit-price')).toHaveTextContent(
      'This refit costs 200,000 C-bills',
    );

    await orderRefit();
    expectOrdered();
    expect(
      holdsPpc(jest.mocked(customUnitApiService.create).mock.calls[0][0]),
    ).toBe(true);
    expect(live().refitOrders).toMatchObject([{ price: 200_000 }]);
    expect(live().finances.balance.amount).toBe(800_000);
    expect(editor().getState().isModified).toBe(false);
  },
);

it('orders the design it priced when an edit was taken back in time', async () => {
  during.name = () => {
    editRightArm();
    setArm(MechLocation.RIGHT_ARM, 34);
  };
  await orderRefit();
  expectOrdered();
  expect(editor().getState().isModified).toBe(false);
});
