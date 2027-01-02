/**
 * The Workshop, the customizer and the picker with an unarmed body which has
 * connection points. Real manifests, synthetic surfaces, no model files.
 * @spec docs/miniature-weapon-mounts.md
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import { useNativeDialogStub } from '@/components/multiplayer/__tests__/nativeDialog.test-support';
import { workshopEntries } from '@/pages-modules/gameplay/miniatureWorkshopCatalog';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { logger } from '@/utils/logger';

import type { IMiniatureMount } from '../loadout/types';

import { partsFromSurfaces } from '../../miniatureAssets/decode';
import {
  loadAssetSurfaces,
  loadModel,
  loadWeapon,
} from '../../miniatureAssets/load';
import {
  resetWeaponShapes,
  setMiniatureChoice,
} from '../../miniatureAssets/preferences';
import {
  bodySurfaces,
  fitted,
  gun,
  MAD_3R,
  otherPpc,
  shapeIds,
  weaponSurfaces,
} from '../../miniatureSwaps/__tests__/weaponFiles.test-support';
import { workshopItems } from '../catalog';
import { EditedMiniature } from '../EditedMiniature';
import { ModelComparison } from '../ModelComparison';
import { WeaponShapes } from '../WeaponShapes';

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: jest.fn(),
}));
jest.mock('../../miniatureAssets/load', () => ({
  ...jest.requireActual('../../miniatureAssets/load'),
  loadAssetSurfaces: jest.fn(),
  loadModel: jest.fn(),
  loadWeapon: jest.fn(),
}));
jest.mock('../../tabletop/miniatureRendering/miniatureImage', () =>
  jest.requireActual('./miniatureImageMock.test-support').miniatureImageMock(),
);

const design = 'marauder-mad-3r';
const key = 'mekstation.miniatures.weapons.v1';
const item = workshopItems(workshopEntries()).find((i) =>
  i.variantIds?.includes(design),
)!;
const GUNS = [
  gun('PPC', 'ppc', MechLocation.LEFT_ARM),
  gun('PPC', 'ppc', MechLocation.RIGHT_ARM),
  // No location was disclosed, so no point can carry this weapon.
  { instanceId: 'unplaced', equipmentId: 'long-tom', name: 'Long Tom' },
];
const compare = (guns: readonly IMiniatureMount[] = GUNS) =>
  render(
    <ModelComparison
      item={item}
      variantId={design}
      loadStock={async () => guns}
    />,
  );
const picker = (name: string) =>
  screen.findByRole('combobox', { name }) as Promise<HTMLSelectElement>;
const loadedShapes = () =>
  jest.mocked(loadWeapon).mock.calls.map(([shape]) => shape.id);

let warn: jest.SpyInstance;
beforeEach(() => {
  localStorage.clear();
  jest.clearAllMocks();
  warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  jest.mocked(loadAssetSurfaces).mockResolvedValue(bodySurfaces());
  jest
    .mocked(loadModel)
    .mockImplementation(async (asset) =>
      partsFromSurfaces(asset.id, bodySurfaces()),
    );
  jest
    .mocked(loadWeapon)
    .mockImplementation(async ({ id }) => weaponSurfaces(id));
});
afterEach(() => {
  act(() => {
    setMiniatureChoice(design, '');
    resetWeaponShapes(design);
  });
  warn.mockRestore();
});

it('lists the weapons it draws and says which it does not', async () => {
  compare();
  const section = await screen.findByRole('group', { name: 'Weapon Shapes' });
  expect(
    within(section)
      .getAllByRole('combobox')
      .map((s) => (s as HTMLSelectElement).labels![0].textContent),
  ).toEqual(['PPC · Left Arm', 'PPC · Right Arm']);
  await within(section).findByText('1 weapon missing from preview');
  expect(section).toHaveTextContent('Long Tom · Unassigned');
  const [first] = (await picker('PPC · Left Arm')).options;
  expect(first.selected).toBe(true);
  expect(first.textContent).toMatch(/^[A-Z]/);
  expect(screen.getByRole('option', { name: /^Automatic/ })).toHaveTextContent(
    'Automatic · Stock Weapons',
  );
  expect(
    screen.queryByRole('button', { name: 'Reset Weapon Shapes' }),
  ).toBeNull();
});

it('draws a chosen shape, keeps it on this device and takes it back', async () => {
  const { unmount } = compare();
  let select = await picker('PPC · Right Arm');
  const { seatId, shapeId: other } = otherPpc();
  await act(async () => fireEvent.change(select, { target: { value: other } }));
  expect(loadedShapes()).toContain(other);
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual({
    [design]: { [seatId]: other },
  });
  unmount();
  compare();
  select = await picker('PPC · Right Arm');
  expect(select).toHaveValue(other);
  // The default stays first, whatever is chosen.
  expect(select.options[0].value).toBe((await picker('PPC · Left Arm')).value);
  await act(async () =>
    fireEvent.click(
      screen.getByRole('button', { name: 'Reset Weapon Shapes' }),
    ),
  );
  expect(select.selectedIndex).toBe(0);
  expect(localStorage.getItem(key)).toBe('{}');
  expect(screen.getByRole('heading', { name: 'Weapon Shapes' })).toHaveFocus();
  // Choosing the default by hand stores nothing either.
  await act(async () => fireEvent.change(select, { target: { value: other } }));
  await act(async () =>
    fireEvent.change(select, { target: { value: select.options[0].value } }),
  );
  expect(localStorage.getItem(key)).toBe('{}');
});

it('tells two equal weapons in one place apart', () => {
  const [weapon] = fitted(MAD_3R);
  const second = { ...weapon, seat: { ...weapon.seat, id: 'second' } };
  const fit = { weapons: [weapon, second], leftOff: [] };
  render(<WeaponShapes designId={design} fit={fit} />);
  for (const name of ['PPC 1 · Left Arm', 'PPC 2 · Left Arm'])
    expect(screen.getByRole('combobox', { name })).toBeInTheDocument();
  expect(screen.queryByText(/Not Shown/)).toBeNull();
});

it('explains a fixed weapon shape without changing its name or position', () => {
  const [weapon] = fitted(MAD_3R);
  const fit = {
    weapons: [{ ...weapon, options: [weapon.shape] }],
    leftOff: [],
  };
  render(<WeaponShapes designId={design} fit={fit} />);
  const field = screen.getByRole('combobox', { name: 'PPC · Left Arm' });
  expect(field).toBeDisabled();
  expect(field).toHaveClass('disabled:bg-none');
  expect(field).toHaveDisplayValue(/ · Fixed$/);
  expect(field).toHaveAccessibleDescription(
    'Only one shape fits each fixed mount.',
  );
});

it('summarizes the visible weapons and distinguishes rear mounts', () => {
  const [weapon] = fitted(MAD_3R);
  const rear = {
    ...weapon,
    mount: { ...weapon.mount, isRearMounted: true },
    seat: { ...weapon.seat, id: 'rear' },
  };
  render(
    <WeaponShapes
      designId={design}
      fit={{ weapons: [weapon, rear], leftOff: [] }}
    />,
  );
  expect(screen.getByText('2 weapons · 1 rear (Left Arm)')).toBeVisible();
});

it('puts rear weapons by the design selector and preserves the fit and seat choices', async () => {
  const [left, right] = fitted(MAD_3R).filter(
    ({ mount }) => mount.name === 'PPC',
  );
  const rear = {
    ...right,
    mount: { ...right.mount, isRearMounted: true },
    seat: { ...right.seat, id: 'rear' },
  };
  const weapons = Object.freeze([left, rear, right]);
  render(<WeaponShapes designId={design} fit={{ weapons, leftOff: [] }} />);
  const fields = screen.getAllByRole('combobox');
  expect(fields[0]).toHaveAccessibleName('PPC · Right Arm · Rear');
  expect(fields[1]).toHaveAccessibleName('PPC · Left Arm');
  expect(fields[2]).toHaveAccessibleName('PPC · Right Arm');
  const { shapeId } = otherPpc();
  await act(async () =>
    fireEvent.change(fields[0], { target: { value: shapeId } }),
  );
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual({
    [design]: { rear: shapeId },
  });
});

it('never shows the weapons of the last design while the next one loads', async () => {
  const stock = jest.fn(async (id: string) =>
    id === design ? GUNS : new Promise<never>(() => {}),
  );
  const view = (variantId: string) => (
    <ModelComparison item={item} variantId={variantId} loadStock={stock} />
  );
  const { container, rerender } = render(view(design));
  await picker('PPC · Left Arm');
  const model = () => container.querySelector('[data-miniature-asset]');
  await waitFor(() => expect(model()).toBeTruthy());
  rerender(view('marauder-mad-3d'));
  await act(async () => {});
  expect(stock).toHaveBeenCalledWith('marauder-mad-3d');
  expect(model()).toBeNull();
  expect(screen.queryByText('No 3D Model')).toBeNull();
  expect(screen.getAllByText('Loading 3D model…')).toHaveLength(1);
  expect(screen.queryByRole('radiogroup', { name: 'Voxel detail' })).toBeNull();
  expect(screen.queryByRole('group', { name: 'Weapon Shapes' })).toBeNull();
});

it('offers no shapes when no weapon is fitted', async () => {
  compare([]);
  await waitFor(() => expect(loadAssetSurfaces).toHaveBeenCalled());
  await act(async () => {});
  expect(screen.queryByRole('group', { name: 'Weapon Shapes' })).toBeNull();
});

it('keeps shape choices usable without announcing omissions for a pending assembly', async () => {
  jest.mocked(loadWeapon).mockImplementation(() => new Promise(() => {}));
  compare();
  await waitFor(() => expect(loadWeapon).toHaveBeenCalled());
  expect(await picker('PPC · Left Arm')).toBeEnabled();
  expect(screen.queryByText(/missing from preview/)).toBeNull();
});

it('names every omission even when the body could not show a single weapon', () => {
  const rear = { ...GUNS[0], isRearMounted: true };
  const { rerender } = render(
    <WeaponShapes
      designId={design}
      fit={{ weapons: [], leftOff: [rear, GUNS[1]] }}
    />,
  );
  expect(screen.queryByRole('group', { name: 'Weapon Shapes' })).toBeNull();
  const warning = screen.getByText('2 weapons missing from preview');
  expect(warning).toBeVisible();
  fireEvent.click(warning);
  const list = screen.getByRole('list', {
    name: 'Weapons missing from preview',
  });
  expect(
    within(list)
      .getAllByRole('listitem')
      .map((row) => row.textContent),
  ).toEqual(['PPC · Left Arm · Rear', 'PPC · Right Arm']);
  rerender(
    <WeaponShapes designId={design} fit={{ weapons: [], leftOff: [] }} />,
  );
  expect(screen.queryByText(/missing from preview/)).toBeNull();
});

it('marks the selected fitted weapon only on the Workshop model', async () => {
  const { container } = compare();
  await picker('PPC · Left Arm');
  const marker = () => container.querySelector('[data-highlighted="true"]');
  await waitFor(() =>
    expect(container.querySelector('svg image')).toBeTruthy(),
  );
  expect(marker()).toBeNull();
  fireEvent.click(screen.getByText(/3 items/));
  fireEvent.click(screen.getByRole('button', { name: /PPC.*Right Arm/ }));
  expect(marker()).toHaveAttribute('data-instance-id', GUNS[1].instanceId);
  expect(marker()).toHaveTextContent('PPC · Right Arm');
  fireEvent.click(screen.getByRole('button', { name: 'Compare Current Map' }));
  await waitFor(() =>
    expect(
      container.querySelector('[data-sculpt="current"] image'),
    ).toBeTruthy(),
  );
  expect(container.querySelectorAll('[data-highlighted="true"]')).toHaveLength(
    1,
  );
  expect(marker()?.closest('svg')).toHaveAttribute('data-sculpt', 'candidate');
  fireEvent.click(screen.getByRole('button', { name: /Long Tom.*Unassigned/ }));
  expect(marker()).toBeNull();
});

it('clears the editor inspection when unmounted and separates unavailable files from omissions', async () => {
  jest.mocked(getCanonicalUnitService).mockReturnValue({
    getIndex: async () => workshopEntries(),
  } as unknown as ReturnType<typeof getCanonicalUnitService>);
  const target = document.createElement('div');
  document.body.appendChild(target);
  const here = within(target);
  const unassigned = {
    instanceId: 'ecm',
    name: 'Guardian ECM Suite',
    equipmentId: 'guardian-ecm',
  };
  const missing = gun('Extra PPC', 'ppc', MechLocation.LEFT_LEG);
  const view = (equipment: readonly IMiniatureMount[]) => (
    <EditedMiniature
      chassis="Marauder"
      tonnage={75}
      configuration={MechConfiguration.BIPED}
      angle={30}
      inspectionTarget={target}
      loadout={{
        equipment,
        detail: 4,
        showInternals: true,
        selectedInstanceId: GUNS[0].instanceId,
      }}
    />
  );
  const { container, rerender, unmount } = render(
    view([GUNS[0], missing, GUNS[2], unassigned]),
  );
  try {
    await here.findByText('1 weapon missing from preview');
    expect(target).toHaveTextContent('Extra PPC · Left Leg');
    expect(target).not.toHaveTextContent('Long Tom');
    expect(
      here.getByRole('list', { name: 'Internal equipment' }),
    ).toHaveTextContent('Guardian ECM Suite · Unassigned');
    expect(container.querySelector('[data-highlighted]')).toHaveAttribute(
      'data-instance-id',
      GUNS[0].instanceId,
    );
    rerender(view([GUNS[0]]));
    expect(here.queryByText(/missing from preview/)).toBeNull();
    expect(
      here.getByText('No internal equipment in this loadout.'),
    ).toBeVisible();
    jest.mocked(loadWeapon).mockRejectedValue(Error('offline'));
    rerender(view([GUNS[1], missing]));
    expect(container.querySelector('[data-highlighted]')).toBeNull();
    expect(here.queryByText(/missing from preview/)).toBeNull();
    await here.findByText(/Weapon models unavailable/);
    expect(here.queryByText(/missing from preview/)).toBeNull();
    expect(container.querySelector('[data-highlighted]')).toBeNull();
    unmount();
    expect(target).toBeEmptyDOMElement();
  } finally {
    target.remove();
  }
});

it('shows a chosen body without guns, and no shapes for it', async () => {
  act(() => setMiniatureChoice(design, 'marauder-original'));
  const { container } = compare();
  await waitFor(() =>
    expect(
      container.querySelector('[data-miniature-asset="marauder-original"]'),
    ).toBeTruthy(),
  );
  expect(loadWeapon).not.toHaveBeenCalled();
  expect(screen.queryByRole('group', { name: 'Weapon Shapes' })).toBeNull();
});

it('says so when the weapon models are missing, and tries again when asked', async () => {
  jest.mocked(loadWeapon).mockRejectedValue(Error('gone'));
  const { container } = compare();
  await waitFor(() =>
    expect(
      container.querySelector('[data-miniature-asset="marauder-original"]'),
    ).toBeTruthy(),
  );
  expect(warn).toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Weapon models unavailable. The body is shown without them.',
  );
  expect(screen.queryByRole('group', { name: 'Weapon Shapes' })).toBeNull();
  jest
    .mocked(loadWeapon)
    .mockImplementation(async ({ id }) => weaponSurfaces(id));
  fireEvent.click(screen.getByRole('button', { name: 'Retry Weapons' }));
  await screen.findByRole('group', { name: 'Weapon Shapes' });
  expect(screen.queryByRole('alert')).toBeNull();
});

describe('enlarged Workshop model', () => {
  useNativeDialogStub();

  // @spec src/components/gameplay/miniatureWorkshop/RULES.md
  it('keeps the dialog while Automatic waits for a retried stock record', async () => {
    let resolveStock!: (guns: readonly IMiniatureMount[]) => void;
    const loadStock = jest
      .fn()
      .mockRejectedValueOnce(Error('missing stock'))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveStock = resolve;
          }),
      );
    render(
      <ModelComparison item={item} variantId={design} loadStock={loadStock} />,
    );
    const opener = await screen.findByRole('button', { name: 'Enlarge Model' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog');
    const modal = within(dialog);
    expect(modal.getByRole('alert')).toHaveTextContent(
      'Stock weapons cannot be verified.',
    );
    const retry = modal.getByRole('button', { name: 'Retry' });
    retry.focus();
    fireEvent.click(retry);
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(modal.getByText('Loading stock equipment…')).toBeVisible();
    expect(modal.getByRole('group', { name: 'Model controls' })).toHaveFocus();
    expect(loadWeapon).not.toHaveBeenCalled();
    await act(async () => resolveStock(GUNS));
    await screen.findByRole('group', { name: 'Weapon Shapes' });
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(modal.queryByRole('alert')).toBeNull();
    expect(modal.getByRole('group', { name: 'Model controls' })).toHaveFocus();
    fireEvent.click(modal.getByRole('button', { name: 'Close dialog' }));
    expect(opener).toHaveFocus();
  });

  it('carries the missing weapons warning and retry into the dialog', async () => {
    jest.mocked(loadWeapon).mockRejectedValue(Error('gone'));
    compare();
    await screen.findByText(/Weapon models unavailable/);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Enlarge Model' }),
    );
    const dialog = screen.getByRole('dialog');
    const modal = within(dialog);
    expect(modal.getByRole('alert')).toHaveTextContent(
      'Weapon models unavailable. The body is shown without them.',
    );
    jest
      .mocked(loadWeapon)
      .mockImplementation(async ({ id }) => weaponSurfaces(id));
    const retry = modal.getByRole('button', { name: 'Retry Weapons' });
    retry.focus();
    fireEvent.click(retry);
    await screen.findByRole('group', { name: 'Weapon Shapes' });
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});

it('follows the unsaved loadout in the customizer', async () => {
  jest.mocked(getCanonicalUnitService).mockReturnValue({
    getIndex: async () => workshopEntries(),
  } as unknown as ReturnType<typeof getCanonicalUnitService>);
  const edited = (equipment: readonly IMiniatureMount[]) => (
    <EditedMiniature
      chassis="Marauder"
      tonnage={75}
      configuration={MechConfiguration.BIPED}
      angle={30}
      loadout={{ equipment, detail: 4 }}
    />
  );
  const { container, rerender } = render(edited(MAD_3R.slice(0, 1)));
  await waitFor(() =>
    expect(
      container.querySelector('[data-miniature-asset="marauder-original"]'),
    ).toBeTruthy(),
  );
  expect(loadedShapes()).toEqual(shapeIds(fitted(MAD_3R.slice(0, 1))));
  rerender(edited([gun('Large Laser', 'large-laser', MechLocation.LEFT_ARM)]));
  await waitFor(() => expect(loadedShapes()).toHaveLength(2));
  expect(jest.mocked(loadWeapon).mock.calls[1][0].style).toBe('laser.s3');
  await act(async () => {});
  expect(loadModel).not.toHaveBeenCalled();
});
