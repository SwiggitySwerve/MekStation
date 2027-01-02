import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
  act,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { workshopEntries } from '@/pages-modules/gameplay/miniatureWorkshopCatalog';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

import { BattleMiniatures } from '../../battleMiniatures/BattleMiniatures';
import { loadBattleParts } from '../../battleMiniatures/loadBattleParts';
import { fittedBody } from '../../miniatureSwaps/fittedBody';
import { UnitPicker } from '../../UnitPicker';
import { AppearanceSelect } from '../AppearanceSelect';
import { armMountTrial, modelBody, stockModel } from '../catalog';
import { ModelThumbnail } from '../ModelThumbnail';
import { MountSwitch } from '../MountSwitch';
import {
  setMiniatureChoice,
  setMountSwitch,
  useEffectiveMiniatureChoices,
} from '../preferences';
/** Every body has connection points now. A new one starts without them, so one
 * is taken off the list here: its designs show no guns. */
jest.mock('../../miniatureSwaps/armedBodies.json', () =>
  jest
    .requireActual<string[]>('../../miniatureSwaps/armedBodies.json')
    .filter((body) => body !== 'uziel-original'),
);
const [bare] = workshopEntries().flatMap(({ id }) => {
  const model = stockModel(id);
  return model?.id.endsWith('-original') && model.unarmed && !fittedBody(id)
    ? [{ id, model: model.id }]
    : [];
});
/** The picker beside a picture of the model its choice puts in battle. */
const Picker = ({ designId }: { readonly designId: string }) => {
  const shown = useEffectiveMiniatureChoices().get(designId);
  const asset = stockModel(designId, shown);
  return (
    <>
      <AppearanceSelect designId={designId} />
      {asset && <ModelThumbnail asset={asset} className="size-12" />}
    </>
  );
};
const mockGetIndex = jest.fn();
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({ getIndex: mockGetIndex }),
}));
jest.mock('../../battleMiniatures/loadBattleParts', () => ({
  loadBattleParts: jest.fn(),
}));
const id = 'marauder-mad-3d';
const marauder = {
  id,
  chassis: 'Marauder',
  variant: 'MAD-3D',
  tonnage: 75,
  family: 'battlemechs',
  bv: 1122,
};
const unavailable = {
  id: 'unlisted-fixture-x1',
  chassis: 'Unlisted Fixture',
  variant: 'X1',
  tonnage: 30,
  family: 'battlemechs',
};
const pwwka = {
  id: 'pwwka-s-pw-1lam',
  chassis: 'Pwwka',
  variant: 'S-PW-1LAM',
  tonnage: 30,
  family: 'battlemechs',
};
const unit = {
  id: 'unit',
  side: GameSide.Player,
  unitRef: 'battlemechs:' + id,
  tonnage: 75,
};
const token = {
  unitId: 'unit',
  unitType: TokenUnitType.Mech as const,
  name: 'Marauder',
  side: GameSide.Player,
  position: { q: 0, r: 0 },
  facing: Facing.North,
  isSelected: false,
  isValidTarget: false,
  isDestroyed: false,
  designation: 'A',
};
it('keeps a trial local to one stock design, including when a saved choice is moved to a sibling', () => {
  const wasp = 'wasp-wsp-3s';
  const trial = 'trial-wasp-3s';
  const { rerender } = render(<Picker designId={wasp} />);
  const select = screen.getByRole('combobox', { name: 'Battle Miniature' });
  expect(select).toHaveValue('');
  expect(
    screen.getByRole('option', { name: /^Weapon Mount · .*ER medium lasers/i }),
  ).toHaveValue(trial);
  fireEvent.change(select, { target: { value: trial } });
  expect(select).toHaveValue(trial);
  expect(document.querySelector('img')?.src).toContain(
    '/miniature-mounts/trial-wasp-3s.webp',
  );
  act(() => setMiniatureChoice('wasp-wsp-1a', trial));
  rerender(<Picker designId="wasp-wsp-1a" />);
  expect(select).toHaveValue('');
  // The sibling may offer a mount of its own, never the 3S one.
  const values = () =>
    Array.from((select as HTMLSelectElement).options, (o) => o.value);
  expect(values()).not.toContain(trial);
  const own = armMountTrial('wasp-wsp-1a');
  expect(own?.id).not.toBe(trial);
  expect(
    screen
      .queryAllByRole('option', { name: /Weapon Mount/ })
      .map((o) => (o as HTMLOptionElement).value),
  ).toEqual(own ? [own.id] : []);
  rerender(<Picker designId={wasp} />);
  expect(select).toHaveValue(trial);
  fireEvent.change(select, { target: { value: '' } });
  expect(select).toHaveValue('');
});
beforeEach(() => {
  window.localStorage.clear();
  act(() => setMountSwitch(false));
  window.localStorage.clear();
  jest.mocked(loadBattleParts).mockReset().mockResolvedValue([]);
});
it('offers a model-only filter but always adds the exact game unit with no cosmetic state', async () => {
  mockGetIndex.mockResolvedValue([
    unavailable,
    pwwka,
    marauder,
    { ...marauder, id: 'malice-mal-xt', tonnage: 75 },
  ]);
  const add = jest.fn();
  render(
    <UnitPicker
      title="Star"
      side="opponent"
      selectedUnits={[]}
      onAdd={add}
      onRemove={jest.fn()}
      maxUnits={3}
    />,
  );
  await screen.findByRole('button', { name: 'Add Unlisted Fixture X1' });
  fireEvent.click(screen.getByRole('checkbox', { name: /3D Models Only/ }));
  expect(
    screen.queryByRole('button', { name: /Add Unlisted Fixture/ }),
  ).toBeNull();
  const lam = screen.getByRole('button', { name: 'Add Pwwka S-PW-1LAM' });
  expect(lam.querySelector('img')?.getAttribute('src')).toContain(
    '/miniatures/pwwka-original.webp',
  );
  const pick = screen.getByRole('button', { name: 'Add Marauder MAD-3D' });
  expect(pick.querySelector('img')?.getAttribute('src')).toContain(
    '/miniatures/marauder-original.webp',
  );
  // The row is a box in the picker's box already.
  expect(within(pick).getByText('3D').className).not.toMatch(/\bborder/);
  fireEvent.click(pick);
  expect(add).toHaveBeenCalledWith({
    unitId: id,
    tonnage: 75,
    designation: 'Marauder MAD-3D',
    bv: 1122,
    pilot: null,
  });
});
it('reaches every converted design beyond the first page and resets when filtering', async () => {
  const designs = workshopEntries().flatMap(
    (item) =>
      modelBody(item.id)?.variantIds.map((key, i) => ({
        id: key,
        name: item.chassis + ' ' + item.variants[i],
        variant: item.variants[i],
        chassis: item.chassis,
        tonnage: item.tonnage,
        family: 'battlemechs',
      })) ?? [],
  );
  mockGetIndex.mockResolvedValue(designs);
  render(
    <UnitPicker
      title="Star"
      side="opponent"
      selectedUnits={[]}
      onAdd={jest.fn()}
      onRemove={jest.fn()}
      maxUnits={3}
    />,
  );
  await screen.findByTestId('opponent-catalog-list');
  fireEvent.click(screen.getByRole('checkbox', { name: /3D Models Only/ }));
  const observed: string[] = [];
  for (;;) {
    const list = screen.getByTestId('opponent-catalog-list');
    observed.push(
      ...Array.from(list.querySelectorAll('button'), (el) =>
        el.getAttribute('data-testid')!.slice('opponent-catalog-'.length),
      ),
    );
    const next = screen.getByRole('button', { name: 'Next units for Star' });
    if (next.hasAttribute('disabled')) break;
    expect(observed.length).toBeLessThan(designs.length);
    fireEvent.click(next);
  }
  expect(observed).toEqual(designs.map((e) => e.id));
  fireEvent.change(screen.getByTestId('opponent-search-input'), {
    target: { value: 'AS7-D' },
  });
  expect(screen.getByTestId('opponent-catalog-atlas-as7-d')).toBeVisible();
});
it('applies a local appearance to an already visible unit and drops it on sight loss', async () => {
  const roster = {
    units: [unit],
    weapons: { unit: [{ id: 'ppc', name: 'PPC', location: 'LA' }] },
    fogOfWar: false,
    playerSide: GameSide.Player,
  };
  const ui = (visible: boolean) => (
    <BattleMiniatures roster={roster} tokens={visible ? [token] : []}>
      <AppearanceSelect designId={id} />
    </BattleMiniatures>
  );
  const { rerender } = render(ui(true));
  await waitFor(() => expect(loadBattleParts).toHaveBeenCalledTimes(1));
  const select = screen.getByRole('combobox', { name: 'Battle Miniature' });
  fireEvent.change(select, { target: { value: 'marauder-leaning' } });
  await waitFor(() => expect(loadBattleParts).toHaveBeenCalledTimes(2));
  expect(jest.mocked(loadBattleParts).mock.calls[1][0].appearance).toBe(
    'marauder-leaning',
  );
  expect(unit).not.toHaveProperty('appearance');
  expect(select).toHaveValue('marauder-leaning');
  expect(
    Array.from(select.querySelectorAll('option')).map((o) => o.value),
  ).not.toContain('fitted');
  rerender(ui(false));
  // Legacy/retired 'fitted' choice is ignored; switching back to Automatic works cleanly.
  await act(async () => setMiniatureChoice(id, 'fitted'));
  expect(select).toHaveValue('marauder-leaning');
  await act(async () => setMiniatureChoice(id, ''));
  expect(loadBattleParts).toHaveBeenCalledTimes(2);
  expect(select).toHaveValue('');
  rerender(ui(true));
  await waitFor(() => expect(loadBattleParts).toHaveBeenCalledTimes(3));
  expect(
    jest.mocked(loadBattleParts).mock.calls[2][0].appearance,
  ).toBeUndefined();
});
it.each([
  ['powerman-sc-xi-loadermech', 'powerman-standard', 'powerman-original'],
  ['uni-atae-70-cargomech', 'uni-atae-70-cargomech', 'uni-original'],
  ['uni-atae-70-artillerymech', 'uni-atae-70-artillerymech', 'uni-original'],
  ['uni-atae-70-militiamech', 'uni-atae-70-militiamech', 'uni-original'],
])(
  'keeps the saved print for %s and switches back to the new default',
  (designId, print, body) => {
    window.localStorage.setItem(
      'mekstation.miniatures.v1',
      JSON.stringify({ [designId]: print }),
    );
    render(<Picker designId={designId} />);
    const select = screen.getByRole('combobox', { name: 'Battle Miniature' });
    expect(select).toHaveValue(print);
    expect(document.querySelector('img')?.src).toContain(
      `/miniatures/${print}.webp`,
    );
    fireEvent.change(select, { target: { value: '' } });
    expect(select).toHaveValue('');
    expect(document.querySelector('img')?.src).toContain(
      `/miniatures/${body}.webp`,
    );
  },
);
// @spec docs/miniature-weapon-mounts.md
it('names each alternate armor layout and restores Automatic after a saved choice', () => {
  const design = 'preta-c-prt-od-luminos';
  const saved = 'preta-l3r3-original';
  window.localStorage.setItem(
    'mekstation.miniatures.v1',
    JSON.stringify({ [design]: saved }),
  );
  render(<Picker designId={design} />);
  const select = screen.getByRole('combobox', { name: 'Battle Miniature' });
  expect(select).toHaveValue(saved);
  expect(document.querySelector('img')?.src).toContain(
    '/miniatures/' + saved + '.webp',
  );
  expect(
    screen.getByRole('option', { name: 'No Guns Shown · MekStation' }),
  ).toHaveValue('preta-original');
  for (const [variant, model] of [
    ['C-PRT-OA Dominus', 'preta-l4r4-original'],
    ['C-PRT-OC Comminus', saved],
    ['C-PRT-OE Eminus', 'preta-l4r3-original'],
  ]) {
    expect(
      screen.getByRole('option', {
        name: new RegExp('^No Guns Shown · Preta ' + variant),
      }),
    ).toHaveValue(model);
  }
  fireEvent.change(select, { target: { value: '' } });
  expect(select).toHaveValue('');
  expect(document.querySelector('img')?.src).toContain(
    '/miniatures/preta-l4r4-original.webp',
  );
});

it('rejects a file outside the chosen body and follows storage updates between windows', () => {
  window.localStorage.setItem(
    'mekstation.miniatures.v1',
    JSON.stringify({ [id]: 'atlas-r3' }),
  );
  render(<AppearanceSelect designId={id} />);
  const select = screen.getByRole('combobox', { name: 'Battle Miniature' });
  expect(select).toHaveValue('');
  window.localStorage.setItem(
    'mekstation.miniatures.v1',
    JSON.stringify({ [id]: 'marauder-leaning' }),
  );
  act(() => {
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'mekstation.miniatures.v1' }),
    );
  });
  expect(select).toHaveValue('marauder-leaning');
  fireEvent.change(select, { target: { value: '' } });
  expect(select).toHaveValue('');
});

const mountKey = 'mekstation.miniatures.mounts.v1';
const mountSwitch = () =>
  screen.getByRole('switch', { name: 'Show Fitted Weapon Mounts' });
describe('the Show Fitted Weapon Mounts switch', () => {
  it('starts off, explains that a single-design choice still wins, toggles by pointer and keyboard and persists', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<MountSwitch />);
    expect(mountSwitch()).toHaveAttribute('aria-checked', 'false');
    expect(mountSwitch()).toHaveAccessibleDescription(
      /Automatic shows fitted weapons when available.*design takes priority\.$/,
    );
    expect(
      screen.getByText(/Automatic shows fitted weapons when available/),
    ).toHaveClass('text-sm');
    expect(mountSwitch().className).toMatch(/min-h-11/);
    expect(mountSwitch().className).toMatch(/focus-visible:ring-2/);
    await user.click(mountSwitch());
    expect(mountSwitch()).toHaveAttribute('aria-checked', 'true');
    expect(window.localStorage.getItem(mountKey)).toBe('on');
    unmount();
    render(<MountSwitch />);
    expect(mountSwitch()).toHaveAttribute('aria-checked', 'true');
    mountSwitch().focus();
    await user.keyboard(' ');
    expect(mountSwitch()).toHaveAttribute('aria-checked', 'false');
    await user.keyboard('{Enter}');
    expect(mountSwitch()).toHaveAttribute('aria-checked', 'true');
    expect(window.localStorage.getItem(mountKey)).toBe('on');
  });
  it('follows a change made in another tab', () => {
    render(<MountSwitch />);
    window.localStorage.setItem(mountKey, 'on');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: mountKey }));
    });
    expect(mountSwitch()).toHaveAttribute('aria-checked', 'true');
    window.localStorage.setItem(mountKey, 'off');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: mountKey }));
    });
    expect(mountSwitch()).toHaveAttribute('aria-checked', 'false');
  });
});
describe('the Automatic appearance with weapon mounts', () => {
  const wasp = 'wasp-wsp-3s';
  const mount = armMountTrial(wasp)!;
  const automatic = () => screen.getByRole('option', { name: /^Automatic/ });
  it('keeps the gallery wording while the switch is off and names the fitted weapons while it is on', () => {
    render(<Picker designId={wasp} />);
    expect(automatic().textContent).toBe('Automatic · Stock Weapons');
    expect(document.querySelector('img')?.src).toContain(
      '/miniatures/' + stockModel(wasp)!.id + '.webp',
    );
    act(() => setMountSwitch(true));
    expect(automatic().textContent).toBe(
      'Automatic · Fitted Weapons (' + mount.name + ')',
    );
    expect(
      screen.getByRole('combobox', { name: 'Battle Miniature' }),
    ).toHaveValue('');
    expect(document.querySelector('img')?.src).toContain(
      '/miniature-mounts/' + mount.id + '.webp',
    );
    expect(document.body.textContent).not.toMatch(/trial|pilot/i);
  });
  it('keeps the gallery wording for a design without a mount while the switch is on', () => {
    act(() => setMountSwitch(true));
    render(<AppearanceSelect designId={bare.id} />);
    expect(automatic().textContent).toBe('Automatic · No Guns Shown');
  });
  it('names the stock weapons on a body with connection points', () => {
    render(<AppearanceSelect designId={id} />);
    expect(automatic().textContent).toBe('Automatic · Stock Weapons');
    expect(
      screen.getByRole('option', { name: 'No Guns Shown · MekStation' }),
    ).toHaveValue('marauder-original');
  });
  // @spec docs/miniature-weapon-mounts.md
  it.each([
    'celerity-clr-03-o',
    'ostscout-iic-unknown',
    'ostscout-ott-7k',
    'strider-sr1-om',
    'pathfinder-pff-2t',
    'sokuryou-sku-181-surveymech',
    'sokuryou-sku-197-surveymech',
  ])(
    'shows no guns for %s without treating a designator as an empty combat roster',
    (designId) => {
      expect(modelBody(designId)?.emptyRosterIds ?? []).not.toContain(designId);
      render(<AppearanceSelect designId={designId} />);
      expect(automatic().textContent).toBe('Automatic · No Guns Shown');
    },
  );
  it.each(['celerity-clr-03-oa', 'pathfinder-pff-2'])(
    'keeps stock guns for an armed sibling %s',
    (designId) => {
      render(<AppearanceSelect designId={designId} />);
      expect(automatic().textContent).toBe('Automatic · Stock Weapons');
    },
  );
  it('distinguishes an empty weapon roster from an armed sibling on the same body', () => {
    const empty = 'revenant-ubm-2r7';
    const armed = 'revenant-ubm-2r';
    expect(fittedBody(empty)?.asset.id).toBe('revenant-small-original');
    expect(fittedBody(armed)?.asset.id).toBe('revenant-small-original');
    const { rerender } = render(<Picker designId={empty} />);
    expect(automatic().textContent).toBe('Automatic · No Guns Shown');
    const select = screen.getByRole('combobox', { name: 'Battle Miniature' });
    fireEvent.change(select, { target: { value: 'revenant-ubm-1a' } });
    expect(select).toHaveValue('revenant-ubm-1a');
    expect(select).toHaveAccessibleDescription(
      'Changing equipment won’t change the weapons on this miniature.',
    );
    expect(automatic().textContent).toBe('Automatic · No Guns Shown');
    rerender(<Picker designId={armed} />);
    expect(select).toHaveValue('');
    expect(automatic().textContent).toBe('Automatic · Stock Weapons');
  });
  it('lets an explicit choice of the original print win over the switch', () => {
    act(() => setMountSwitch(true));
    render(<Picker designId={wasp} />);
    const select = screen.getByRole('combobox', { name: 'Battle Miniature' });
    const base = mount.mountTrial!.baseId;
    fireEvent.change(select, { target: { value: base } });
    expect(select).toHaveValue(base);
    expect(
      JSON.parse(window.localStorage.getItem('mekstation.miniatures.v1')!),
    ).toEqual({ [wasp]: base });
    expect(document.querySelector('img')?.src).toContain(
      '/miniatures/' + base + '.webp',
    );
    expect(document.querySelector('img')?.src).not.toContain(mount.id);
  });
});

it('says only that the model shows no guns, and that the choice is for looks', () => {
  render(<AppearanceSelect designId={bare.id} />);
  expect(screen.getByRole('option', { name: /^Automatic/ })).toHaveTextContent(
    /^Automatic · No Guns Shown$/,
  );
  expect(
    screen.getByRole('option', { name: 'No Guns Shown · MekStation' }),
  ).toHaveValue(bare.model);
  expect(document.body.textContent).not.toMatch(/unarmed/i);
  expect(
    screen.getByRole('combobox', { name: 'Battle Miniature' }),
  ).toHaveAccessibleDescription('Appearance only. Equipment stays the same.');
});
it('names the original designer beside the adapter of a print in the picker', () => {
  render(<AppearanceSelect designId="cicada-cda-2a" />);
  expect(
    screen.getByRole('option', {
      name: /· adapted from JediMaveriC, after olve3dtlac$/,
    }),
  ).toBeInTheDocument();
});
it('says under the choice that a print with guns has fixed weapons', () => {
  render(<AppearanceSelect designId="atlas-as7-d" />);
  const select = screen.getByRole('combobox', { name: 'Battle Miniature' });
  fireEvent.change(select, { target: { value: 'atlas-r3' } });
  expect(select).toHaveAccessibleDescription(
    'Changing equipment won’t change the weapons on this miniature.',
  );
});
it('keeps the label and help at form size and names the unit to a screen reader', () => {
  render(<AppearanceSelect designId="atlas-as7-d" unit="Atlas AS7-D" />);
  const select = screen.getByRole('combobox', {
    name: 'Battle Miniature For Atlas AS7-D',
  });
  const label = screen.getByText('Battle Miniature');
  expect(label).toBeVisible();
  expect(label).toHaveClass('text-sm');
  expect(
    document.getElementById(select.getAttribute('aria-describedby')!),
  ).toHaveClass('text-sm');
  expect(screen.queryByText(/for Atlas/)).not.toBeInTheDocument();
});
