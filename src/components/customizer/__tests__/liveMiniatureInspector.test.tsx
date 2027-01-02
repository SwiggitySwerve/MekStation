import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import type { IMiniatureCredit } from '@/components/gameplay/miniatureAssets/pack';
import type { IEditedMiniatureProps } from '@/components/gameplay/miniatureWorkshop/loadout/types';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { ToastProvider } from '@/components/shared/Toast';
import { unitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { buildDuplicateUnitState } from '@/stores/unit/duplicateUnitState';
import { createUnitStore, UnitStoreContext } from '@/stores/useUnitStore';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { createDefaultUnitState } from '@/unit-editor/unitState';

import { UnitEditorWithRouting } from '../UnitEditorWithRouting';

interface IMiniatureProps extends IEditedMiniatureProps {
  onCredit: (credit?: IMiniatureCredit) => void;
}

const miniatureModule = { loaded: false };
const renderMiniature = jest.fn((_props: IMiniatureProps) => (
  <div data-testid="edited-miniature" />
));

// The workshop leaf loads through one local seam so the panel can be tested
// before the leaf exists and so the load is observable.
jest.mock('../miniature/loadEditedMiniature', () => ({
  loadEditedMiniature: () => {
    miniatureModule.loaded = true;
    return Promise.resolve({
      default: (props: IMiniatureProps) => renderMiniature(props),
    });
  },
}));
jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: () => ({ isReady: false }),
}));
jest.mock('../campaign/CampaignRefitCommandBar', () => ({
  CampaignRefitCommandBar: () => null,
}));
jest.mock('../equipment/ResponsiveLoadoutTray', () => ({
  ResponsiveLoadoutTray: ({
    onSelectEquipment,
  }: {
    onSelectEquipment: (id: string | null) => void;
  }) => (
    <button type="button" onClick={() => onSelectEquipment('laser-1')}>
      Select Laser
    </button>
  ),
}));
jest.mock('../preview/RecordSheetCanvasPreview', () => ({
  RecordSheetCanvasPreview: () => <canvas />,
  useRecordSheetCanvasRenderer: () => ({ current: null }),
  useRecordSheetToolbarActions: (_input: unknown, paperSize: string) => ({
    paperSize,
  }),
}));

function laser(): IMountedEquipmentInstance {
  return {
    instanceId: 'laser-1',
    equipmentId: 'medium-laser',
    name: 'Medium Laser',
    category: EquipmentCategory.ENERGY_WEAPON,
    weight: 1,
    criticalSlots: 1,
    heat: 3,
    techBase: TechBase.INNER_SPHERE,
    location: MechLocation.RIGHT_TORSO,
    slots: [4],
    isRearMounted: false,
    isRemovable: true,
    isOmniPodMounted: false,
  };
}

function makeStore(id: string, chassis: string, tonnage: number) {
  const state = createDefaultUnitState({
    id,
    name: chassis,
    tonnage,
    techBase: TechBase.INNER_SPHERE,
  });
  const store = createUnitStore({
    ...state,
    chassis,
    equipment: [...state.equipment, laser()],
  });
  return store;
}

type Store = ReturnType<typeof makeStore>;

function editor(store: Store, tab: 'overview' | 'armor' | 'equipment') {
  return (
    <ToastProvider>
      <UnitStoreContext.Provider value={store}>
        <UnitEditorWithRouting activeTabId={tab} onTabChange={jest.fn()} />
      </UnitStoreContext.Provider>
    </ToastProvider>
  );
}

function lastProps(): IMiniatureProps {
  const calls = renderMiniature.mock.calls;
  return calls[calls.length - 1][0];
}

function laserMount() {
  return lastProps().loadout.equipment.find(
    (item) => item.instanceId === 'laser-1',
  );
}

beforeEach(() => {
  renderMiniature.mockClear();
  window.localStorage.clear();
});

it('keeps the default workspace and loads the model only on demand', async () => {
  const store = makeStore('atlas', 'Atlas', 100);
  render(editor(store, 'overview'));

  const toggle = screen.getByRole('button', { name: 'Show Model' });
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(
    screen.queryByRole('region', { name: 'Live Model' }),
  ).not.toBeInTheDocument();
  expect(miniatureModule.loaded).toBe(false);

  await userEvent.click(toggle);
  expect(await screen.findByTestId('edited-miniature')).toBeInTheDocument();
  expect(miniatureModule.loaded).toBe(true);
  expect(screen.getByRole('button', { name: 'Hide Model' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(lastProps()).toMatchObject({
    chassis: 'Atlas',
    tonnage: 100,
    configuration: MechConfiguration.BIPED,
  });
  expect(lastProps().loadout).toMatchObject({
    detail: 4,
    showInternals: false,
  });
  expect(laserMount()).toMatchObject({
    location: MechLocation.RIGHT_TORSO,
    slots: [4],
    isRearMounted: false,
  });
});

it('mirrors unsaved moves, rear toggles, unassigns and removals live across tabs', async () => {
  const store = makeStore('atlas', 'Atlas', 100);
  const { rerender } = render(editor(store, 'overview'));
  await userEvent.click(screen.getByRole('button', { name: 'Show Model' }));
  await screen.findByTestId('edited-miniature');
  const panel = screen.getByRole('region', { name: 'Live Model' });

  rerender(editor(store, 'armor'));
  expect(screen.getByRole('region', { name: 'Live Model' })).toBe(panel);

  act(() =>
    store
      .getState()
      .updateEquipmentLocation('laser-1', MechLocation.LEFT_ARM, [5]),
  );
  expect(laserMount()).toMatchObject({
    location: MechLocation.LEFT_ARM,
    slots: [5],
  });

  act(() => store.getState().setEquipmentRearMounted('laser-1', true));
  expect(laserMount()?.isRearMounted).toBe(true);

  rerender(editor(store, 'equipment'));
  act(() => store.getState().clearEquipmentLocation('laser-1'));
  expect(laserMount()?.location).toBeUndefined();
  expect(laserMount()?.slots).toBeUndefined();
  expect(within(panel).getByRole('status')).toHaveTextContent(
    /1 unassigned item is not shown on the model/i,
  );

  act(() => store.getState().removeEquipment('laser-1'));
  expect(laserMount()).toBeUndefined();
  expect(within(panel).queryByText(/unassigned/i)).not.toBeInTheDocument();
  expect(store.getState().isModified).toBe(true);
});

it('shows the selected item location and passes the selection to the model', async () => {
  const store = makeStore('atlas', 'Atlas', 100);
  render(editor(store, 'overview'));
  await userEvent.click(screen.getByRole('button', { name: 'Show Model' }));
  await screen.findByTestId('edited-miniature');
  const panel = screen.getByRole('region', { name: 'Live Model' });

  await userEvent.click(screen.getByRole('button', { name: 'Select Laser' }));
  expect(lastProps().loadout.selectedInstanceId).toBe('laser-1');
  expect(panel).toHaveTextContent('Medium Laser');
  expect(panel).toHaveTextContent('Right Torso');

  act(() => store.getState().clearEquipmentLocation('laser-1'));
  expect(panel).toHaveTextContent(/Medium Laser.*Unassigned/);
});

// @spec docs/miniature-weapon-mounts.md
it('identifies the current draft and groups its live angle with the rotation controls', async () => {
  const store = makeStore('archangel', 'Archangel', 100);
  store.setState({ model: 'C-ANG-OA Dominus' });
  render(editor(store, 'overview'));
  await userEvent.click(screen.getByRole('button', { name: 'Show Model' }));
  await screen.findByTestId('edited-miniature');
  const panel = screen.getByRole('region', { name: 'Live Model' });
  expect(panel).toHaveTextContent('Archangel C-ANG-OA Dominus');
  expect(panel).not.toHaveTextContent('Unsaved edits shown');
  const rotation = within(panel).getByRole('group', { name: 'Rotation' });
  const slider = within(rotation).getByRole('slider', { name: 'Model Angle' });
  await userEvent.click(
    within(rotation).getByRole('button', { name: 'Rotate Left' }),
  );
  expect(slider).toHaveAttribute('aria-valuetext', '113 degrees');
  expect(within(rotation).getByText('113°')).toBeVisible();
  expect(
    within(panel).getByRole('group', { name: 'Image detail' }),
  ).toBeVisible();
});

// @spec src/components/gameplay/miniatureWorkshop/RULES.md
it('tracks the live draft name and keeps the source designation for a renamed unit', async () => {
  const store = makeStore('dasher', 'Dasher II', 40);
  store.setState({ model: '3', name: 'Dasher II 3 (Copy)' });
  render(editor(store, 'overview'));
  await userEvent.click(screen.getByRole('button', { name: 'Show Model' }));
  await screen.findByTestId('edited-miniature');
  const panel = screen.getByRole('region', { name: 'Live Model' });
  expect(within(panel).getByText('Dasher II 3 (Copy)')).toBeVisible();
  expect(within(panel).queryByText('Dasher II 3')).toBeNull();
  act(() => store.getState().setName('Ice Scout'));
  expect(within(panel).getByText('Ice Scout')).toBeVisible();
  expect(within(panel).getByText('Dasher II 3')).toBeVisible();
  expect(panel).not.toHaveTextContent('(Copy)');
  expect(lastProps().chassis).toBe('Dasher II');
});

// @spec src/components/gameplay/miniatureWorkshop/RULES.md
it('uses the editor name without an Unknown model when no draft name is set', async () => {
  const store = makeStore('arcas', 'Arcas', 65);
  store.setState({ name: '', model: 'Unknown' });
  render(editor(store, 'overview'));
  await userEvent.click(screen.getByRole('button', { name: 'Show Model' }));
  const panel = screen.getByRole('region', { name: 'Live Model' });
  expect(within(panel).getByText('Arcas')).toBeVisible();
  expect(panel).not.toHaveTextContent('Unknown');
});

it('rotates, changes detail and exposes internals by touch or keyboard', async () => {
  const user = userEvent.setup();
  const store = makeStore('atlas', 'Atlas', 100);
  render(editor(store, 'overview'));
  await user.click(screen.getByRole('button', { name: 'Show Model' }));
  await screen.findByTestId('edited-miniature');
  const start = lastProps().angle;

  await user.click(screen.getByRole('button', { name: 'Rotate Right' }));
  expect(lastProps().angle).toBe((start + 30) % 360);
  await user.click(screen.getByRole('button', { name: 'Rotate Left' }));
  expect(lastProps().angle).toBe(start);

  const slider = screen.getByRole('slider', { name: 'Model Angle' });
  fireEvent.change(slider, { target: { value: '90' } });
  expect(lastProps().angle).toBe(90);
  fireEvent.change(slider, { target: { value: '0' } });
  await user.click(screen.getByRole('button', { name: 'Rotate Left' }));
  expect(lastProps().angle).toBe(330);
  expect(slider).toHaveValue('330');

  await user.click(screen.getByRole('radio', { name: '1×' }));
  expect(lastProps().loadout.detail).toBe(1);
  await user.click(screen.getByRole('radio', { name: '2×' }));
  expect(lastProps().loadout.detail).toBe(2);

  const internals = screen.getByRole('button', { name: 'Internals' });
  expect(internals).toHaveAttribute('aria-pressed', 'false');
  expect(internals).toHaveTextContent('Off');
  await user.click(internals);
  expect(internals).toHaveAttribute('aria-pressed', 'true');
  expect(internals).toHaveTextContent('On');
  expect(lastProps().loadout.showInternals).toBe(true);

  const collapse = screen.getByRole('button', { name: 'Collapse Model' });
  await user.click(collapse);
  expect(screen.queryByTestId('edited-miniature')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Expand Model' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
});

it('follows a switch to another unit without saving', async () => {
  const atlas = makeStore('atlas', 'Atlas', 100);
  const locust = makeStore('locust', 'Locust', 20);
  locust.setState({ configuration: MechConfiguration.QUAD });
  const { rerender } = render(editor(atlas, 'overview'));
  await userEvent.click(screen.getByRole('button', { name: 'Show Model' }));
  await screen.findByTestId('edited-miniature');

  act(() => atlas.getState().setEquipmentRearMounted('laser-1', true));
  rerender(editor(locust, 'overview'));
  expect(lastProps()).toMatchObject({
    chassis: 'Locust',
    tonnage: 20,
    configuration: MechConfiguration.QUAD,
  });
  expect(laserMount()?.isRearMounted).toBe(false);
  expect(
    atlas.getState().equipment.find((e) => e.instanceId === 'laser-1'),
  ).toMatchObject({ isRearMounted: true });
});

it('credits the model it shows, in the panel, and nothing without one', async () => {
  const store = makeStore('cicada', 'Cicada', 40);
  render(editor(store, 'overview'));
  await userEvent.click(screen.getByRole('button', { name: 'Show Model' }));
  await screen.findByTestId('edited-miniature');
  const panel = screen.getByRole('region', { name: 'Live Model' });
  expect(within(panel).queryByRole('link')).not.toBeInTheDocument();

  const cicada = {
    title: 'Cicada 3M for Battletech',
    author: 'JediMaveriC',
    originalAuthor: 'olve3dtlac',
    listing: 'https://makerworld.com/en/models/2116719',
    license: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
    licenseCovers: 'changes' as const,
  };
  act(() => lastProps().onCredit(cicada));
  expect(panel).toHaveTextContent('Cicada 3M for Battletech');
  expect(panel).toHaveTextContent('after a design by olve3dtlac');
  expect(
    within(panel).getByRole('link', { name: 'JediMaveriC' }),
  ).toHaveAttribute('href', 'https://makerworld.com/en/models/2116719');
  expect(
    within(panel).getByRole('link', { name: /CC BY-NC-SA 4\.0/ }),
  ).toHaveTextContent('CC BY-NC-SA 4.0 for MekStation’s changes');

  // On a phone the credit below the controls is out of sight, so a disclosure
  // in the model header opens it over the editor, moving no control.
  const disclosure = within(panel).getByRole('button', {
    name: 'Model Credit',
  });
  const view = () => screen.queryByRole('region', { name: 'Model Credit' });
  expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  expect(view()).not.toBeInTheDocument();
  await userEvent.click(disclosure);
  expect(disclosure).toHaveAttribute('aria-expanded', 'true');
  const opened = view()!;
  expect(disclosure).toHaveAttribute('aria-controls', opened.id);
  expect(opened).toHaveTextContent('Cicada 3M for Battletech');
  expect(opened).toHaveTextContent('after a design by olve3dtlac');
  expect(
    within(opened).getByRole('link', { name: 'JediMaveriC' }),
  ).toBeInTheDocument();
  expect(
    within(opened).getByRole('link', { name: /CC BY-NC-SA 4\.0/ }),
  ).toHaveTextContent('for MekStation’s changes');
  // The keyboard goes from the button into the credit and back.
  expect(opened).toHaveFocus();
  await userEvent.tab();
  expect(
    within(opened).getByRole('link', { name: 'JediMaveriC' }),
  ).toHaveFocus();
  await userEvent.tab();
  expect(
    within(opened).getByRole('link', { name: /CC BY-NC-SA 4\.0/ }),
  ).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  expect(disclosure).toHaveFocus();
  expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  expect(view()).not.toBeInTheDocument();
  await userEvent.click(disclosure);
  await userEvent.click(disclosure);
  expect(view()).not.toBeInTheDocument();
  await userEvent.click(disclosure);

  // Another model's credit waits until it is asked for.
  act(() => lastProps().onCredit({ ...cicada, title: 'Another print' }));
  expect(view()).not.toBeInTheDocument();
  expect(disclosure).toHaveAttribute('aria-expanded', 'false');

  act(() => lastProps().onCredit(undefined));
  expect(within(panel).queryByRole('link')).not.toBeInTheDocument();
  expect(view()).not.toBeInTheDocument();
  expect(
    within(panel).queryByRole('button', { name: 'Model Credit' }),
  ).not.toBeInTheDocument();
});

/** @spec docs/miniature-weapon-mounts.md */
it('keeps the original across edits and drops it on a same-frame duplicate', async () => {
  const source = {
    source: 'canonical',
    id: 'archangel-c-ang-oa-dominus',
  } as const;
  const loaded = unitLoaderService.mapToUnitState(
    {
      id: source.id,
      chassis: 'Archangel',
      model: 'C-ANG-OA Dominus',
      tonnage: 100,
      techBase: TechBase.INNER_SPHERE,
    },
    true,
    source,
  );
  const store = createUnitStore({
    ...loaded,
    equipment: [laser()],
    librarySave: { id: 'saved-copy', version: 1, fingerprint: 'saved' },
  });
  const { rerender } = render(editor(store, 'overview'));
  const before = store.getState();
  await userEvent.click(screen.getByRole('button', { name: 'Show Model' }));
  await screen.findByTestId('edited-miniature');
  expect(store.getState()).toBe(before);
  expect(lastProps().sourceDefinition).toEqual(source);

  act(() => {
    store.getState().setModel('My refit');
    store.getState().setEquipmentRearMounted('laser-1', true);
  });
  expect(lastProps().sourceDefinition).toEqual(source);
  expect(lastProps().loadout.equipment).toBe(store.getState().equipment);
  expect(laserMount()?.isRearMounted).toBe(true);

  const copy = createUnitStore(buildDuplicateUnitState(store.getState()));
  expect(copy.getState().bvContext?.source.id).toBe(source.id);
  rerender(editor(copy, 'overview'));
  expect(lastProps().sourceDefinition).toBeUndefined();
  expect(lastProps().loadout.equipment).toBe(copy.getState().equipment);
});
