import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { useNativeDialogStub } from '@/components/multiplayer/__tests__/nativeDialog.test-support';
import { workshopEntries } from '@/pages-modules/gameplay/miniatureWorkshopCatalog';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';

import type { IMiniatureLoadout, IMiniatureMount } from '../loadout/types';

import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../../tabletop/mechKitParts';
import { workshopItems } from '../catalog';
import { ModelComparison } from '../ModelComparison';

const MOCK_ARTIST_PARTS: readonly IMechPart[] = [
  {
    id: 'artist-hull',
    assetId: 'marauder-mad-3r',
    material: MechPartMaterial.Armor,
    group: MechPartGroup.Upper,
    center: [0, 0, 20],
    size: [14, 14, 40],
    bevel: 1,
  },
];

jest.mock('../../miniatureAssets/useSelectedModel', () => ({
  useSelectedModel: (asset?: { readonly id: string }) => ({
    parts: asset ? MOCK_ARTIST_PARTS : undefined,
    failed: false,
    retry: () => undefined,
  }),
}));

jest.mock('../../tabletop/miniatureRendering/miniatureImage', () => ({
  ...jest.requireActual('../../tabletop/miniatureRendering/miniatureImage'),
  useMiniatureCanvas: () => true,
}));

jest.mock('../Sculpt', () => ({
  Sculpt: (props: {
    current?: boolean;
    mapScale?: number;
    loadout?: IMiniatureLoadout;
  }) => (
    <svg
      data-sculpt={props.current ? 'current' : 'candidate'}
      data-map={props.mapScale ? 'map' : 'stage'}
      data-loadout={props.loadout ? JSON.stringify(props.loadout) : ''}
    />
  ),
}));

const [marauder] = workshopItems(
  workshopEntries().filter(
    (entry) => entry.chassis === 'Marauder' && entry.tonnage === 75,
  ),
);

const mounts: Record<string, readonly IMiniatureMount[]> = {
  'marauder-mad-3r': [
    {
      instanceId: 'mount:Left Arm:ppc:0',
      equipmentId: 'ppc',
      name: 'PPC',
      location: MechLocation.LEFT_ARM,
    },
    {
      instanceId: 'mount:Right Torso:ac-5:0',
      equipmentId: 'ac-5',
      name: 'AC/5',
      location: MechLocation.RIGHT_TORSO,
      isRearMounted: true,
    },
    {
      instanceId: 'mount:Center Torso:ecm:0',
      equipmentId: 'guardian-ecm',
      name: 'Guardian ECM Suite',
      location: MechLocation.CENTER_TORSO,
      category: EquipmentCategory.ELECTRONICS,
    },
  ],
  'marauder-mad-3d': [
    {
      instanceId: 'mount:Right Torso:large-laser:0',
      equipmentId: 'large-laser',
      name: 'Large Laser',
      location: MechLocation.RIGHT_TORSO,
    },
  ],
};

const loadouts = (map = 'stage') =>
  [
    ...document.querySelectorAll(
      `svg[data-sculpt="candidate"][data-map="${map}"]`,
    ),
  ].map((svg) => {
    const raw = svg.getAttribute('data-loadout');
    return raw ? (JSON.parse(raw) as IMiniatureLoadout) : undefined;
  });
const ids = (loadout?: IMiniatureLoadout) =>
  loadout?.equipment.map((mount) => mount.instanceId);

function setup(load = jest.fn(async (id: string) => mounts[id] ?? [])) {
  const onVariant = jest.fn();
  const view = render(
    <ModelComparison
      item={marauder}
      variantId="marauder-mad-3r"
      onVariant={onVariant}
      loadStock={load}
    />,
  );
  return { load, onVariant, ...view };
}

describe('workshop stock controls', () => {
  useNativeDialogStub();
  // One fixed model for every design. Automatic draws each design's weapons,
  // which weaponShapes.test.tsx covers.
  beforeEach(() =>
    localStorage.setItem(
      'mekstation.miniatures.v1',
      JSON.stringify(
        Object.fromEntries(
          marauder.variantIds!.map((id) => [id, 'marauder-original']),
        ),
      ),
    ),
  );
  afterEach(() => localStorage.clear());

  it('labels a stock design with no designation by chassis and keeps its id', async () => {
    const [arcas] = workshopItems(
      workshopEntries().filter((entry) => entry.id === 'arcas-2'),
    );
    const onVariant = jest.fn();
    render(
      <ModelComparison
        item={arcas}
        onVariant={onVariant}
        loadStock={async () => []}
      />,
    );
    await act(async () => undefined);
    const select = screen.getByRole('combobox', { name: 'Stock variant' });
    expect(select).toBeEnabled();
    expect(within(select).getByRole('option', { name: 'Arcas 2' })).toHaveValue(
      'arcas-2',
    );
    const base = within(select).getByRole('option', { name: 'Arcas' });
    expect(base).toHaveValue('arcas-unknown');
    expect(screen.getByRole('heading', { name: 'Arcas 2' })).toBeVisible();
    fireEvent.change(select, { target: { value: 'arcas-unknown' } });
    expect(onVariant).toHaveBeenCalledWith('arcas-unknown');
    expect(screen.getByRole('heading', { name: 'Arcas' })).toBeVisible();
    expect(
      await screen.findByText(`${arcas.tonnage} t · ${arcas.configuration}`),
    ).toBeInTheDocument();
  });

  // @spec src/components/gameplay/miniatureWorkshop/RULES.md
  it('keeps Paint with the stock selector and its arrows, apart from comparisons', async () => {
    setup();
    await screen.findByText(/3 items/);
    const controls = within(
      screen.getByRole('group', { name: 'Stock design controls' }),
    );
    expect(
      controls.getByRole('combobox', { name: 'Stock variant' }),
    ).toBeVisible();
    expect(controls.getByRole('button', { name: 'Next Design' })).toBeVisible();
    expect(controls.getByRole('link', { name: 'Paint' })).toHaveAttribute(
      'href',
      '#' + screen.getByRole('group', { name: 'Appearance' }).id,
    );
    expect(
      controls.queryByRole('button', { name: 'Compare Current Map' }),
    ).toBeNull();
  });

  it('steps through the same stock ids in both directions and wraps at the ends', async () => {
    const onVariant = jest.fn();
    render(
      <ModelComparison
        item={marauder}
        onVariant={onVariant}
        loadStock={async (id) => mounts[id] ?? []}
      />,
    );
    await act(async () => undefined);
    const select = screen.getByRole('combobox', { name: 'Stock variant' });
    const options = within(select).getAllByRole(
      'option',
    ) as HTMLOptionElement[];
    const first = options[0].value;
    const last = options[options.length - 1].value;
    await act(async () =>
      fireEvent.change(select, { target: { value: first } }),
    );
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Previous Design' })),
    );
    expect(onVariant).toHaveBeenLastCalledWith(last);
    expect(select).toHaveValue(last);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Next Design' })),
    );
    expect(onVariant).toHaveBeenLastCalledWith(first);
    expect(select).toHaveValue(first);
  });

  it('lists every stock design of the body by exact id', async () => {
    setup();
    await screen.findByText(/3 items/);
    const select = screen.getByRole('combobox', { name: 'Stock variant' });
    const options = within(select).getAllByRole(
      'option',
    ) as HTMLOptionElement[];
    expect(
      select.compareDocumentPosition(
        screen.getByRole('combobox', { name: 'Battle Miniature' }),
      ),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(options.map((o) => o.value).sort()).toEqual(
      [...marauder.variantIds!].sort(),
    );
    expect(select).toHaveValue('marauder-mad-3r');
    const chosen = within(select).getByRole('option', { selected: true });
    expect(chosen).toHaveTextContent(/^MAD-3R$/);
    expect(chosen).toHaveAccessibleName('Marauder MAD-3R');
    expect(
      screen.getByRole('heading', { level: 2 }).parentElement,
    ).toHaveTextContent('MAD-3R');
  });

  it('distinguishes preview rotation and groups appearance choices apart from stock gear', async () => {
    setup();
    await screen.findByText(/3 items/);
    expect(
      screen.getByRole('slider', { name: 'Rotate Models' }),
    ).not.toHaveClass('accent-tactical-primary');
    const appearance = screen.getByRole('group', { name: 'Appearance' });
    expect(
      within(appearance).getByRole('combobox', { name: 'Battle Miniature' }),
    ).toBeVisible();
    expect(
      within(appearance).getByRole('combobox', { name: 'Force Paint' }),
    ).toBeVisible();
    expect(
      within(appearance).queryByRole('combobox', { name: 'Stock variant' }),
    ).toBeNull();
  });

  it('gives the workshop and map-size samples the same loadout, at 4× by default', async () => {
    const { load } = setup();
    await act(async () => undefined);
    expect(load).toHaveBeenCalledWith('marauder-mad-3r');
    const [workshop] = loadouts();
    expect(ids(workshop)).toEqual(
      mounts['marauder-mad-3r'].map((m) => m.instanceId),
    );
    expect(workshop?.detail).toBe(4);
    fireEvent.click(
      screen.getByRole('button', { name: 'Compare Current Map' }),
    );
    expect(
      document.querySelector('svg[data-sculpt="current"]'),
    ).toHaveAttribute('data-loadout', '');
    fireEvent.click(screen.getByText('View'));
    fireEvent.click(screen.getByRole('button', { name: 'Silhouette' }));
    const samples = loadouts('map');
    expect(samples).toHaveLength(2);
    samples.forEach((sample) => expect(sample).toEqual(loadouts()[0]));
    // Artist models do not expose procedural voxel-detail radios.
    expect(screen.queryByRole('radio', { name: '2× voxel detail' })).toBeNull();
  });

  it('names each item with its location and highlights the chosen one', async () => {
    setup();
    await act(async () => undefined);
    fireEvent.click(screen.getByText(/3 items · 1 internal/));
    const list = screen.getByRole('list', { name: 'Stock equipment' });
    expect(
      within(list).getByRole('button', { name: /AC\/5.*Right Torso · Rear/ }),
    ).toBeVisible();
    const ppc = within(list).getByRole('button', { name: /PPC.*Left Arm/ });
    fireEvent.click(ppc);
    expect(ppc).toHaveAttribute('aria-pressed', 'true');
    expect(loadouts()[0]?.selectedInstanceId).toBe('mount:Left Arm:ppc:0');
    expect(loadouts()[0]?.showInternals).toBe(false);
    fireEvent.click(ppc);
    expect(loadouts()[0]?.selectedInstanceId).toBeUndefined();
  });

  it('counts identical internals together only at the same location and keeps the current item', async () => {
    const ecm = mounts['marauder-mad-3r'][2];
    const items = [
      ecm,
      { ...ecm, instanceId: 'second' },
      { ...ecm, instanceId: 'third', location: MechLocation.LEFT_TORSO },
    ];
    setup(
      jest.fn(
        async (id: string): Promise<readonly IMiniatureMount[]> =>
          id === 'marauder-mad-3r' ? items : [],
      ),
    );
    await act(async () => undefined);
    fireEvent.click(screen.getByText(/3 items/));
    fireEvent.click(
      screen.getAllByRole('button', {
        name: /Guardian ECM Suite.*Internal/,
      })[1],
    );
    const list = screen.getByRole('list', { name: 'Internal equipment' });
    expect(screen.getByText('Internal equipment · 3')).toBeVisible();
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      '2 × Guardian ECM Suite · Center Torso',
      'Guardian ECM Suite · Left Torso',
    ]);
    expect(rows[0]).toHaveAttribute('aria-current', 'true');
    expect(rows[1]).not.toHaveAttribute('aria-current');
  });

  it('opens the internals to show an internal item that is chosen', async () => {
    setup();
    await act(async () => undefined);
    fireEvent.click(screen.getByText(/3 items/));
    const internals = screen.getByRole('button', { name: 'Internals' });
    expect(internals).toHaveAttribute('aria-pressed', 'false');
    expect(internals).toHaveTextContent('Off');
    fireEvent.click(
      screen.getByRole('button', { name: /Guardian ECM Suite.*Internal/ }),
    );
    expect(internals).toHaveAttribute('aria-pressed', 'true');
    expect(internals).toHaveTextContent('On');
    expect(loadouts()[0]).toMatchObject({
      showInternals: true,
      selectedInstanceId: 'mount:Center Torso:ecm:0',
    });
    const inside = screen.getByRole('list', { name: 'Internal equipment' });
    expect(inside).toHaveTextContent('Guardian ECM Suite · Center Torso');
    expect(inside).not.toHaveTextContent('PPC');
    expect(within(inside).getByRole('listitem')).toHaveAttribute(
      'aria-current',
      'true',
    );
    fireEvent.click(internals);
    expect(
      screen.queryByRole('list', { name: 'Internal equipment' }),
    ).toBeNull();
    expect(screen.getByRole('list', { name: 'Stock equipment' })).toBeVisible();
  });

  it('reports a design choice and never shows the previous parts while the next loads', async () => {
    const pending = new Map<
      string,
      (value: readonly IMiniatureMount[]) => void
    >();
    const load = jest.fn(
      (id: string) =>
        new Promise<readonly IMiniatureMount[]>((resolve) =>
          pending.set(id, resolve),
        ),
    );
    const { onVariant, rerender } = setup(load);
    await act(async () =>
      pending.get('marauder-mad-3r')!(mounts['marauder-mad-3r']),
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Stock variant' }), {
      target: { value: 'marauder-mad-3d' },
    });
    expect(onVariant).toHaveBeenCalledWith('marauder-mad-3d');
    rerender(
      <ModelComparison
        item={marauder}
        variantId="marauder-mad-3d"
        onVariant={onVariant}
        loadStock={load}
      />,
    );
    expect(ids(loadouts()[0])).toEqual([]);
    expect(screen.getByText(/Loading stock equipment/)).toHaveAttribute(
      'role',
      'status',
    );
    await act(async () =>
      pending.get('marauder-mad-3d')!(mounts['marauder-mad-3d']),
    );
    expect(ids(loadouts()[0])).toEqual(['mount:Right Torso:large-laser:0']);
  });

  it('keeps a failed design bare and retries it', async () => {
    const load = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(async (id: string) => mounts[id]);
    setup(load);
    await act(async () => undefined);
    expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded');
    expect(screen.getByRole('alert')).toHaveClass('border-warning');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Stock weapons cannot be verified.',
    );
    expect(ids(loadouts()[0])).toEqual([]);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Retry' })),
    );
    expect(load).toHaveBeenCalledTimes(2);
    expect(ids(loadouts()[0])).toHaveLength(3);
  });

  // @spec src/components/gameplay/miniatureWorkshop/RULES.md
  it('keeps stock verification and retry inside the enlarged model', async () => {
    const load = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('still offline'))
      .mockImplementation(async (id: string) => mounts[id]);
    setup(load);
    await screen.findByRole('alert');
    const opener = screen.getByRole('button', { name: 'Enlarge Model' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog');
    const modal = within(dialog);
    for (const attempt of [2, 3]) {
      expect(modal.getByRole('alert')).toHaveTextContent(
        'Stock weapons cannot be verified.',
      );
      expect(loadouts().map(ids)).toEqual([[], []]);
      const retry = modal.getByRole('button', { name: 'Retry' });
      retry.focus();
      await act(async () => fireEvent.click(retry));
      expect(load).toHaveBeenCalledTimes(attempt);
      expect(load).toHaveBeenLastCalledWith('marauder-mad-3r');
      expect(screen.getByRole('dialog')).toBe(dialog);
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    const expected = mounts['marauder-mad-3r'].map((mount) => mount.instanceId);
    expect(loadouts().map(ids)).toEqual([expected, expected]);
    fireEvent.click(modal.getByRole('button', { name: 'Close dialog' }));
    expect(opener).toHaveFocus();
  });

  it('labels the model as an interpretation of the stock record', async () => {
    setup();
    await act(async () => undefined);
    expect(
      screen.getByRole('region', { name: 'Model Comparison' }),
    ).toHaveTextContent(
      /Equipment stays the same.*interpretation.*Not official art/,
    );
  });

  it('offers the battle miniature right below the rotation', async () => {
    setup();
    await act(async () => undefined);
    const choice = screen.getByRole('combobox', { name: 'Battle Miniature' });
    expect(
      screen
        .getByRole('slider', { name: 'Rotate Models' })
        .compareDocumentPosition(choice),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.click(screen.getByText('View'));
    expect(
      choice.compareDocumentPosition(
        screen.getByRole('combobox', { name: 'Pose' }),
      ),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});
