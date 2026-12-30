import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { TextDecoder } from 'node:util';
import React from 'react';

import { workshopEntries } from '@/pages-modules/gameplay/miniatureWorkshopCatalog';
import MiniatureWorkshopPage from '@/pages-modules/gameplay/MiniatureWorkshopPage';

import { workshopItems } from '../../miniatureWorkshop/catalog';
import { ModelComparison } from '../../miniatureWorkshop/ModelComparison';
import {
  armMountTrial,
  readMountManifest,
  stockModel,
  modelBody,
  weaponMounts,
} from '../catalog';
import { decodeMiniature } from '../decode';
import { loadModel } from '../load';
import {
  assetIdentity,
  assetPath,
  assetUrl,
  type IMiniatureAsset,
} from '../pack';
import { setMountSwitch } from '../preferences';
import { itWithModels } from './modelFiles.test-support';

/** A synthetic catalog replaces the installed mounts for the scale test
 * only; every other test reads the real catalog unchanged. */
const mockMounts: {
  synthetic?: ReadonlyMap<string, IMiniatureAsset>;
  lookups: number;
} = { lookups: 0 };
jest.mock('../catalog', () => {
  const actual = jest.requireActual<typeof import('../catalog')>('../catalog');
  const all = () => mockMounts.synthetic ?? actual.weaponMounts();
  return {
    ...actual,
    weaponMounts: all,
    armMountTrial: (id: string) => {
      mockMounts.lookups += 1;
      return all().get(id);
    },
    availableModels: (id: string, tonnage?: number, reference?: string) => {
      if (!mockMounts.synthetic)
        return actual.availableModels(id, tonnage, reference);
      const body = actual.modelBody(id, tonnage, reference);
      const mount = mockMounts.synthetic.get(id);
      return !body ? [] : mount ? [mount, ...body.models] : body.models;
    },
    stockModel: (
      id: string,
      choice?: string,
      tonnage?: number,
      reference?: string,
    ) => {
      const mount = mockMounts.synthetic?.get(id);
      return mount &&
        choice === mount.id &&
        actual.modelBody(id, tonnage, reference)
        ? mount
        : actual.stockModel(id, choice, tonnage, reference);
    },
  };
});
jest.mock('../load', () => ({
  forgetMissingWeapons: jest.fn(),
  loadModel: jest.fn(),
}));
jest.mock('../../miniatureWorkshop/stockLoadout', () => ({
  ...jest.requireActual('../../miniatureWorkshop/stockLoadout'),
  loadStockMounts: async () => [],
}));
jest.mock('../../tabletop/miniatureRendering/miniatureImage', () =>
  jest
    .requireActual(
      '../../miniatureWorkshop/__tests__/miniatureImageMock.test-support',
    )
    .miniatureImageMock(),
);
const load = jest.mocked(loadModel);
const entries = workshopEntries();
const atlas = stockModel('atlas-as7-d')!;
const original = Object.getOwnPropertyDescriptor(window, 'TextDecoder');
beforeAll(() =>
  Object.defineProperty(window, 'TextDecoder', {
    configurable: true,
    value: TextDecoder,
  }),
);
afterAll(() => {
  if (original) Object.defineProperty(window, 'TextDecoder', original);
  else Reflect.deleteProperty(window, 'TextDecoder');
});
beforeEach(() => {
  localStorage.clear();
  act(() => setMountSwitch(false));
  localStorage.clear();
  mockMounts.synthetic = undefined;
  load.mockReset().mockImplementation(async (asset, level) => {
    const data = readFileSync('public' + assetPath(asset, level));
    return decodeMiniature(
      new Uint8Array(data).buffer,
      assetIdentity(asset, level),
    );
  });
});
const appearance = () =>
  screen.getByRole('combobox', { name: 'Battle Miniature' });
const choicesKey = 'mekstation.miniatures.v1';
const storedChoices = () =>
  JSON.parse(localStorage.getItem(choicesKey) ?? '{}') as Record<
    string,
    string
  >;
const displayedIn = (container: HTMLElement) =>
  Array.from(
    container.querySelectorAll('figure svg[data-miniature-asset]'),
    (el) => el.getAttribute('data-miniature-asset'),
  );
const butterbee = 'catapult-cplt-c1-jenny-butterbee';
/** Opens the Weapon Mounts filter and finds one card as a player would,
 * by typing its designation, so the test holds wherever it is paged. */
async function findMountCard(designation: string, card: RegExp) {
  const catalog = within(
    screen.getByRole('region', { name: 'Miniature Catalog' }),
  );
  await act(async () =>
    fireEvent.click(catalog.getByRole('button', { name: 'Weapon Mounts' })),
  );
  await act(async () =>
    fireEvent.change(
      catalog.getByRole('searchbox', { name: 'Find A Miniature' }),
      { target: { value: designation } },
    ),
  );
  return catalog.getByRole('button', { name: card });
}
itWithModels(
  'previews every installed weapon mount, page by page, without writing a preference, then applies one design and returns it to Automatic',
  async () => {
    const { container } = render(<MiniatureWorkshopPage entries={entries} />);
    const catalog = within(
      screen.getByRole('region', { name: 'Miniature Catalog' }),
    );
    const installed = [...weaponMounts().values()].map((mount) => mount.id);
    const butterbeeCard = () =>
      catalog.queryByRole('button', {
        name: /Preview Catapult CPLT-C1 .*Butterbee.*SRM 6/,
      });
    const writes = jest.spyOn(Storage.prototype, 'setItem');
    try {
      await act(async () =>
        fireEvent.click(catalog.getByRole('button', { name: 'Weapon Mounts' })),
      );
      expect(
        catalog.getByText(new RegExp(' of ' + installed.length + '$')),
      ).toBeVisible();
      expect(appearance()).toHaveValue('');
      expect(load.mock.calls.some(([a]) => a.mountTrial)).toBe(false);
      const next = catalog.getByRole('button', { name: 'Next Page' });
      const previewed = new Set<string>();
      for (;;) {
        const cards = catalog.getAllByRole('button', { name: /^Preview / });
        expect(
          container.querySelectorAll('img[src^="/miniature-mounts/"]'),
        ).toHaveLength(cards.length);
        for (const card of cards) {
          await act(async () => fireEvent.click(card));
          for (const id of displayedIn(container)) if (id) previewed.add(id);
        }
        if ((next as HTMLButtonElement).disabled) break;
        await act(async () => fireEvent.click(next));
      }
      // The walk reached every installed mount and showed nothing else.
      expect([...previewed].sort()).toEqual([...installed].sort());
      expect(installed).toEqual(
        expect.arrayContaining(['trial-c1-butterbee', 'trial-wasp-3s']),
      );
      const previous = catalog.getByRole('button', { name: 'Previous Page' });
      while (!butterbeeCard() && !(previous as HTMLButtonElement).disabled)
        await act(async () => fireEvent.click(previous));
      await act(async () => fireEvent.click(butterbeeCard()!));
      expect(writes).not.toHaveBeenCalled();
    } finally {
      writes.mockRestore();
    }
    expect(localStorage.getItem(choicesKey)).toBeNull();
    expect(appearance()).toHaveValue('');
    expect(screen.getByRole('combobox', { name: 'Stock variant' })).toHaveValue(
      butterbee,
    );
    expect(
      container.querySelector(
        'svg[data-miniature-asset="trial-c1-butterbee"] image',
      ),
    ).toBeTruthy();
    const use = catalog.getByRole('group', {
      name: "Battle Appearance For Catapult CPLT-C1 (Jenny) 'Butterbee'",
    });
    expect(use).toHaveTextContent(
      'In battle: Automatic, which shows ' + stockModel(butterbee)!.name + '.',
    );
    await act(async () =>
      fireEvent.click(
        within(use).getByRole('button', { name: 'Use In Battle' }),
      ),
    );
    expect(storedChoices()).toEqual({ [butterbee]: 'trial-c1-butterbee' });
    expect(appearance()).toHaveValue('trial-c1-butterbee');
    expect(use).toHaveTextContent(
      'In battle: this weapon mount, chosen for this design.',
    );
    expect(
      catalog.getByRole('button', {
        name: /Preview Catapult CPLT-C1 .*Butterbee/,
      }),
    ).toHaveTextContent('In Battle');
    expect(screen.getByRole('link', { name: 'UnrestedGuy' })).toBeVisible();
    expect(screen.queryByText(/Model Code Match/)).toBeNull();
    expect(
      screen.getByText(/^Weapon Mount ·/, { selector: 'span' }),
    ).toBeVisible();
    expect(screen.getByText(/File identity across sites/)).toBeInTheDocument();
    const compare = screen.getByRole('button', { name: 'Compare Original' });
    await act(async () => fireEvent.click(compare));
    expect(compare).toHaveAttribute('aria-pressed', 'true');
    expect(displayedIn(container)).toEqual([
      'catapult-cplt-c1',
      'trial-c1-butterbee',
    ]);
    expect(load.mock.calls.at(-1)?.[1]).toBe('studio');
    expect(appearance()).toHaveValue('trial-c1-butterbee');
    await act(async () =>
      fireEvent.click(
        screen.getByRole('button', { name: 'Compare Current Map' }),
      ),
    );
    expect(compare).toHaveAttribute('aria-pressed', 'false');
    expect(displayedIn(container)).toEqual([
      'trial-c1-butterbee',
      'trial-c1-butterbee',
    ]);
    expect(load.mock.calls.at(-1)?.[1]).toBe('board');
    await act(async () =>
      fireEvent.click(
        within(use).getByRole('button', { name: 'Use Automatic' }),
      ),
    );
    expect(storedChoices()).toEqual({});
    expect(appearance()).toHaveValue('');
    expect(use).toHaveTextContent('In battle: Automatic');
    await act(async () => fireEvent.click(compare));
    await act(async () =>
      fireEvent.change(appearance(), { target: { value: '' } }),
    );
    expect(
      screen.queryByRole('button', { name: 'Compare Original' }),
    ).toBeNull();
    expect(displayedIn(container)).toEqual(['catapult-original']);
    expect(
      container.querySelector(
        'svg[data-miniature-asset="catapult-original"] image',
      ),
    ).toBeTruthy();
    await act(async () =>
      fireEvent.change(screen.getByRole('searchbox'), {
        target: { value: 'WSP-3S' },
      }),
    );
    expect(catalog.getAllByRole('button', { name: /^Preview / })).toHaveLength(
      1,
    );
    expect(appearance()).toHaveValue('');
    expect(document.body.textContent).not.toMatch(/\btrial\b|\bpilot\b/i);
  },
);
it('applies and clears a mount from the keyboard and shows a switch-on design following the switch', async () => {
  const user = userEvent.setup();
  render(<MiniatureWorkshopPage entries={entries} />);
  const catalog = within(
    screen.getByRole('region', { name: 'Miniature Catalog' }),
  );
  const summary = catalog.getByText('More Filters').closest('summary')!;
  const mountSwitch = catalog.getByRole('switch', {
    name: 'Show Fitted Weapon Mounts',
  });
  expect(mountSwitch).not.toBeVisible();
  await user.click(summary);
  expect(mountSwitch).toBeVisible();
  expect(mountSwitch).toHaveAccessibleDescription(/design.*takes priority/i);
  expect(mountSwitch).toHaveAttribute('aria-checked', 'false');
  const card = await findMountCard('WSP-3S', /^Preview Wasp WSP-3S /);
  await act(async () => fireEvent.click(card));
  const use = catalog.getByRole('group', { name: /^Battle Appearance For / });
  expect(use).toHaveTextContent(/In battle: Automatic, which shows /);
  mountSwitch.focus();
  await act(async () => user.keyboard(' '));
  expect(mountSwitch).toHaveAttribute('aria-checked', 'true');
  expect(localStorage.getItem(choicesKey)).toBeNull();
  expect(use).toHaveTextContent(
    'In battle: Automatic, which shows this weapon mount while Show Fitted Weapon Mounts is on.',
  );
  expect(screen.getByRole('option', { name: /^Automatic/ }).textContent).toBe(
    'Automatic · Fitted Weapons (' + armMountTrial('wasp-wsp-3s')!.name + ')',
  );
  within(use).getByRole('button', { name: 'Use In Battle' }).focus();
  await act(async () => user.keyboard('{Enter}'));
  expect(storedChoices()).toEqual({ 'wasp-wsp-3s': 'trial-wasp-3s' });
  within(use).getByRole('button', { name: 'Use Automatic' }).focus();
  await act(async () => user.keyboard(' '));
  expect(storedChoices()).toEqual({});
  const base = armMountTrial('wasp-wsp-3s')!.mountTrial!.baseId;
  await act(async () =>
    fireEvent.change(appearance(), { target: { value: base } }),
  );
  expect(use).toHaveTextContent(
    'In battle: the original print (' +
      stockModel('wasp-wsp-3s', base)!.name +
      '), chosen for this design.',
  );
});
itWithModels(
  'keeps the artist mount while inspecting internals and exits inspection on reselect',
  async () => {
    const { container } = render(<MiniatureWorkshopPage entries={entries} />);
    const card = await findMountCard('PNT-9R', /^Preview Panther PNT-9R /);
    const model = () =>
      container.querySelector(
        'svg[data-miniature-asset="trial-panther-new-kit"] image',
      );
    await act(async () => fireEvent.click(card));
    expect(model()).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Internals' }));
    expect(screen.getByRole('button', { name: 'Internals' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(model()).toBeTruthy();
    await act(async () => fireEvent.click(card));
    expect(model()).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Internals' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  },
);
itWithModels(
  'keeps the mount visible when the comparison fails, retries just the original, and cancels a pending comparison',
  async () => {
    const { container } = render(<MiniatureWorkshopPage entries={entries} />);
    const card = await findMountCard('WSP-3S', /^Preview Wasp WSP-3S /);
    await act(async () => fireEvent.click(card));
    const compare = screen.getByRole('button', { name: 'Compare Original' });
    load.mockClear().mockRejectedValueOnce(Error('missing original'));
    await act(async () => fireEvent.click(compare));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Original model unavailable',
    );
    expect(displayedIn(container)).toEqual(['trial-wasp-3s']);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Retry Model' })),
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(displayedIn(container)).toEqual(['wasp-wsp-1l', 'trial-wasp-3s']);
    expect(load.mock.calls.map(([asset]) => asset.id)).toEqual([
      'wasp-wsp-1l',
      'wasp-wsp-1l',
    ]);
    fireEvent.click(compare);
    let finish: (value: undefined) => void = () => {};
    load.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    fireEvent.click(compare);
    const pending = load.mock.calls.at(-1)!;
    fireEvent.click(compare);
    expect(pending[2]?.aborted).toBe(true);
    await act(async () => finish(undefined));
    expect(displayedIn(container)).toEqual(['trial-wasp-3s']);
    expect(screen.queryByRole('alert')).toBeNull();
  },
);
itWithModels(
  'browses the converted bodies with cheap thumbnails, loads only the selected design, and credits both files',
  async () => {
    const { container } = render(<MiniatureWorkshopPage entries={entries} />);
    const catalog = within(
      screen.getByRole('region', { name: 'Miniature Catalog' }),
    );
    await act(async () =>
      fireEvent.click(catalog.getByRole('button', { name: '3D Only' })),
    );
    const count = entries.filter((e) => modelBody(e.id, e.tonnage)).length;
    expect(catalog.getByText('1–12 of ' + count)).toBeVisible();
    expect(
      catalog
        .getAllByRole('button', { name: /^Inspect / })
        .every((b) => b.querySelector('img[src^="/miniatures/"]')),
    ).toBe(true);
    expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0].slice(0, 2)).toEqual([atlas, 'studio']);
    fireEvent.click(screen.getByText('Source Details'));
    expect(screen.getByRole('link', { name: 'Studio GLB' })).toHaveAttribute(
      'href',
      assetUrl(atlas, 'studio'),
    );
    expect(screen.getByRole('link', { name: 'Board GLB' })).toHaveAttribute(
      'href',
      assetUrl(atlas, 'board'),
    );
    expect(screen.getByRole('link', { name: 'MekStation' })).toHaveAttribute(
      'href',
      expect.stringContaining('SwiggitySwerve/MekStation-miniatures'),
    );
    expect(screen.getByRole('link', { name: 'CC BY-NC-SA 4.0' })).toBeVisible();
    expect(
      container.querySelector(
        'svg[data-miniature-asset="atlas-original"] image',
      ),
    ).toBeTruthy();
    expect(
      screen.queryByRole('radiogroup', { name: 'Voxel detail' }),
    ).toBeNull();
    await act(async () =>
      fireEvent.click(
        screen.getByRole('button', { name: 'Compare Current Map' }),
      ),
    );
    expect(load.mock.calls[1].slice(0, 2)).toEqual([atlas, 'board']);
    expect(
      container.querySelectorAll('svg[data-miniature-asset="atlas-original"]'),
    ).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Internals' }));
    expect(
      container.querySelector(
        '[data-sculpt="candidate"][data-miniature-asset="atlas-original"] image',
      ),
    ).toBeTruthy();
    expect(
      screen.queryByRole('radiogroup', { name: 'Voxel detail' }),
    ).toBeNull();
    expect(load).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByText('View'));
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Reset View' })),
    );
    expect(
      container.querySelector(
        '[data-sculpt="candidate"][data-miniature-asset="atlas-original"]',
      ),
    ).toBeTruthy();
    await act(async () =>
      fireEvent.click(catalog.getByRole('button', { name: 'Voxel Studies' })),
    );
    expect(catalog.getByRole('button', { name: '3D Only' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(catalog.getByText(/1–12 of 18$/)).toBeVisible();
  },
);
itWithModels(
  'never repaints an old selection after replacement, permits retry, and does not offer the retired fitted option',
  async () => {
    const [item] = workshopItems(
      entries.filter((e) => e.chassis === 'Marauder' && e.tonnage === 75),
    );
    // A fixed model: Automatic would load the body and its weapons apart.
    localStorage.setItem(
      choicesKey,
      JSON.stringify({ [item.id]: 'marauder-original' }),
    );
    let finish: (v: Awaited<ReturnType<typeof loadModel>>) => void = () => {};
    load
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      )
      .mockRejectedValueOnce(Error('missing'));
    const { container } = render(<ModelComparison item={item} />);
    const pending = load.mock.calls[0];
    await act(async () =>
      fireEvent.change(appearance(), { target: { value: 'marauder-leaning' } }),
    );
    expect(pending[2]?.aborted).toBe(true);
    expect(container.querySelector('svg[data-miniature-asset]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry Model' }));
    const current = () =>
      container
        .querySelector('[data-sculpt="candidate"]')
        ?.getAttribute('data-miniature-asset');
    await waitFor(() => expect(current()).toBe('marauder-leaning'));
    await act(async () => finish(await loadModel(pending[0], 'studio')));
    expect(current()).toBe('marauder-leaning');
    expect(
      Array.from(appearance().querySelectorAll('option')).map((o) => o.value),
    ).not.toContain('fitted');
  },
);

it('keeps about 600 mounts on about 100 bodies searchable and paged, building the list in linear time', async () => {
  const items = workshopItems(entries);
  const designs = items.flatMap((item) =>
    (item.variantIds ?? []).flatMap((id, i) => {
      const body = modelBody(id, item.tonnage, item.model.referenceId);
      return body
        ? [{ id, chassis: item.chassis, variant: item.variants[i], body }]
        : [];
    }),
  );
  // Take one design of every body, then a second, until there are 600. A body
  // with many variants can then never crowd the others out of the sample.
  const turns = new Map<string, number>();
  const chosen = designs
    .map((design) => {
      const turn = turns.get(design.body.referenceId) ?? 0;
      turns.set(design.body.referenceId, turn + 1);
      return { design, turn };
    })
    .sort((a, b) => a.turn - b.turn)
    .slice(0, 600)
    .map(({ design }) => design);
  expect(chosen).toHaveLength(600);
  const bodies = new Set(chosen.map((d) => d.body.referenceId)).size;
  expect(bodies).toBeGreaterThanOrEqual(80);
  const manifest = {
    version: 1,
    models: chosen.map((design, n) => {
      const base = stockModel(design.id)!;
      return {
        ...base,
        id: 'mount-' + design.id,
        name: 'Rack ' + n,
        designId: undefined,
        mountTrial: {
          stockId: design.id,
          baseId: base.id,
          rosterHash: 'synthetic',
          surfaceHashes: { board: 'board', studio: 'studio' },
        },
      };
    }),
  };
  const read = readMountManifest(manifest);
  expect(read.rejected).toEqual([]);
  expect(read.byDesign.size).toBe(600);
  mockMounts.synthetic = read.byDesign;
  load.mockReset().mockResolvedValue(undefined);
  render(<MiniatureWorkshopPage entries={entries} />);
  const catalog = within(
    screen.getByRole('region', { name: 'Miniature Catalog' }),
  );
  const variants = items.reduce(
    (sum, item) => sum + (item.variantIds?.length ?? 0),
    0,
  );
  mockMounts.lookups = 0;
  const started = performance.now();
  await act(async () =>
    fireEvent.click(catalog.getByRole('button', { name: 'Weapon Mounts' })),
  );
  const elapsed = performance.now() - started;
  // Linear: one lookup per stock design, plus one per visible card and the
  // selected preview. Items x variants would be orders of magnitude more.
  expect(mockMounts.lookups).toBeLessThan(variants + 100);
  expect(catalog.getByText('1–12 of 600')).toBeVisible();
  expect(catalog.getAllByRole('button', { name: /^Preview / })).toHaveLength(
    12,
  );
  const next = catalog.getByRole('button', { name: 'Next Page' });
  for (let page = 1; page < 50; page++)
    await act(async () => fireEvent.click(next));
  expect(catalog.getByText('589–600 of 600')).toBeVisible();
  expect(next).toBeDisabled();
  const search = async (value: string) => {
    await act(async () =>
      fireEvent.change(catalog.getByRole('searchbox'), { target: { value } }),
    );
    return catalog.queryAllByRole('button', { name: /^Preview / }).length;
  };
  const named = (query: string) =>
    chosen.filter(
      (d) =>
        d.id.includes(query.toLowerCase()) ||
        (d.chassis + ' ' + d.variant)
          .toLowerCase()
          .includes(query.toLowerCase()),
    ).length;
  const [first] = chosen;
  const byChassis = named(first.chassis);
  expect(await search(first.chassis)).toBe(Math.min(12, byChassis));
  if (byChassis <= 12)
    expect(
      catalog.getByText('1–' + byChassis + ' of ' + byChassis),
    ).toBeVisible();
  // Any variant code from the middle on that is rare enough for one page.
  const rare = chosen.findIndex((d, n) => n >= 321 && named(d.variant) <= 12);
  expect(rare).toBeGreaterThanOrEqual(321);
  const code = chosen[rare];
  const sameCode = named(code.variant);
  expect(await search(code.variant)).toBe(Math.min(12, sameCode));
  expect(
    catalog.getByRole('button', {
      name: 'Preview ' + code.chassis + ' ' + code.variant + ' · Rack ' + rare,
    }),
  ).toBeVisible();
  expect(await search('Rack 517')).toBe(1);
  expect(
    catalog.getByRole('button', { name: / · Rack 517$/ }),
  ).toHaveAccessibleName(
    'Preview ' +
      chosen[517].chassis +
      ' ' +
      chosen[517].variant +
      ' · Rack 517',
  );
  expect(localStorage.getItem(choicesKey)).toBeNull();
  // Advisory only (invariant 6): recorded for the evidence log, never a gate.
  process.stdout.write(
    '600-mount filter open: ' + elapsed.toFixed(0) + ' ms\n',
  );
});
