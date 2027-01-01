import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import React from 'react';

import type { IGameSession } from '@/types/gameplay';

import { forgetHeldSandboxSetup } from '@/lib/sandbox/sandboxSetup';
import { readSandboxSetup, saveSandboxSetup } from '@/lib/sandbox/sandboxSetup';
import { climateFactsOf } from '@/lib/starmap/climateFacts';
import { loadStarMap } from '@/lib/starmap/starMap';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { TerrainPreset } from '@/types/encounter';
import { GameStatus } from '@/types/gameplay';
import { trialSite } from '@/utils/gameplay/battlefield/__tests__/trialSites';
import { siteProfile } from '@/utils/gameplay/battlefield/climate';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';
import {
  changeSite,
  firstRecipe,
  numberedMap,
} from '@/utils/gameplay/battlefield/siteChoice';

import type { IBattleFullscreen } from '../../compactBattle/useBattleFullscreen';

import { BattleMenu } from '../../compactBattle/BattleMenu';
import {
  BattleSurface,
  type BattlePanel,
  type IBattleSurface,
} from '../../compactBattle/BattleSurface';
import { SandboxMenu } from '../SandboxMenu';
import { SandboxPanel } from '../SandboxPanel';
import { SandboxResetsSign } from '../SandboxResetsSign';

const mockPush = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({ push: mockPush, pathname: '', query: {} }),
}));

// The unit lists have their own tests, on a real battle.
jest.mock('@/lib/sandbox/useSandboxUnits', () => ({
  useSandboxUnits: () => ({ places: [] }),
}));

const fullscreen: IBattleFullscreen = {
  active: false,
  supported: false,
  toggle: async () => {},
  exit: async () => {},
};
const loadSession = jest.fn(async () => {});
const pick = {
  unitId: 'atlas-as7-d',
  designation: 'Atlas AS7-D',
  tonnage: 100,
  bv: 1897,
  pilot: null,
};
const store = (terrain = TerrainPreset.LightWoods) =>
  saveSandboxSetup({
    version: 1,
    player: [pick],
    opponent: [pick],
    map: { kind: 'preset', terrain, radius: 8, mapNumber: 7 },
    seed: 5,
  });
const open = (id: string, status = GameStatus.Active) =>
  useGameplayStore.setState({
    session: { id, currentState: { status } } as IGameSession,
    loadSession,
  });
const show = jest.fn();
// The battle menu with the sandbox's button, and the panel that button opens.
const menu = (panel: BattlePanel | null = 'sandbox') => (
  <>
    <BattleMenu
      fullscreen={fullscreen}
      onHelp={jest.fn()}
      open={panel !== null}
    />
    <SandboxMenu panel={panel} show={show} />
    {panel === 'sandbox' && (
      <SandboxPanel fullscreen={fullscreen} dismiss={jest.fn()} />
    )}
  </>
);
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name));
const NAMES = ['Reset Battle', 'New Map', 'Change Setup'];

beforeEach(() => {
  mockPush.mockReset().mockResolvedValue(true);
  show.mockClear();
  loadSession.mockClear();
  store();
});
afterEach(() => {
  localStorage.clear();
  forgetHeldSandboxSetup();
  useGameplayStore.getState().reset();
});

it('offers none of the three in an ordinary battle', () => {
  open('some-ordinary-battle');
  render(menu());
  for (const name of NAMES)
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  expect(button('Back to Games')).toBeInTheDocument();
});

it('opens the sandbox panel from one button in the menu', () => {
  open('sandbox');
  render(menu('menu'));
  press('Sandbox');
  expect(show).toHaveBeenCalledWith('sandbox', button('Sandbox'));
  expect(screen.queryByRole('button', { name: 'New Map' })).toBeNull();
});

it('offers the three in the sandbox, each with a tooltip', () => {
  open('sandbox');
  render(menu());
  for (const name of NAMES) expect(button(name)).toHaveAttribute('title', name);
});

it('resets only at the second press, and Cancel changes nothing', () => {
  open('sandbox');
  render(menu());
  const before = readSandboxSetup();
  press('Reset Battle');
  expect(
    screen.getByRole('group', { name: 'Reset this battle?' }),
  ).toHaveTextContent('Everything since the start is lost. Same map and dice.');
  expect(button('Cancel')).toHaveFocus();
  expect(loadSession).not.toHaveBeenCalled();
  press('Cancel');
  expect(
    screen.queryByRole('group', { name: 'Reset this battle?' }),
  ).toBeNull();
  expect(button('Reset Battle')).toHaveFocus();
  expect(loadSession).not.toHaveBeenCalled();

  press('Reset Battle');
  const confirm = screen.getByTestId('sandbox-reset-confirm');
  expect(confirm).toHaveAttribute('data-danger-confirm');
  fireEvent.click(confirm);
  expect(loadSession.mock.calls).toEqual([['sandbox']]);
  expect(readSandboxSetup()).toEqual(before);
});

it.each(['Escape', 'closing the menu'])('takes %s as Cancel', (how) => {
  open('sandbox');
  const view = render(menu());
  press('Reset Battle');
  if (how === 'Escape') {
    fireEvent.keyDown(button('Cancel'), { key: 'Escape' });
  } else {
    view.rerender(menu(null));
    view.rerender(menu());
  }
  expect(
    screen.queryByRole('group', { name: 'Reset this battle?' }),
  ).toBeNull();
  expect(loadSession).not.toHaveBeenCalled();
});

it('fights on a new map with new dice, after asking', () => {
  jest.spyOn(Math, 'random').mockReturnValue(0.5);
  open('sandbox');
  render(menu());
  press('New Map');
  expect(
    screen.getByRole('group', { name: 'Fight on a new map?' }),
  ).toHaveTextContent('New map and dice.');
  expect(loadSession).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('sandbox-new-map-confirm'));
  const next = readSandboxSetup();
  expect(next?.map).toMatchObject({ mapNumber: 500000 });
  expect(next?.seed).not.toBe(5);
  expect(next?.player).toEqual([pick]);
  expect(loadSession.mock.calls).toEqual([['sandbox']]);
  jest.restoreAllMocks();
});

it('gives a generated map a new seed', () => {
  const recipe = {
    site: trialSite('valley', 'river', { woods: 'more', hills: 'usual' }),
    seed: 7,
    radius: 12 as const,
    generatorVersion: GENERATOR_VERSION,
  };
  saveSandboxSetup({
    version: 1,
    player: [pick],
    opponent: [pick],
    map: { kind: 'generated', recipe },
    seed: 5,
  });
  jest.spyOn(Math, 'random').mockReturnValue(0.5);
  open('sandbox');
  render(menu());
  press('New Map');
  fireEvent.click(screen.getByTestId('sandbox-new-map-confirm'));

  expect(readSandboxSetup()?.map).toEqual({
    kind: 'generated',
    recipe: { ...recipe, seed: 500000 },
  });
  jest.restoreAllMocks();
});

it('goes to another place of the planet with a new map', async () => {
  await loadStarMap();
  const date = '3025-01-01';
  const facts = climateFactsOf('tharkad', new Date(date));
  const recipe = {
    site: siteProfile(facts, 7, {}, 12),
    seed: 7,
    radius: 12 as const,
    generatorVersion: GENERATOR_VERSION,
  };
  const place = { system: 'tharkad', date };
  saveSandboxSetup({
    version: 1,
    player: [pick],
    opponent: [pick],
    map: { kind: 'generated', recipe, place },
    seed: 5,
  });
  jest.spyOn(Math, 'random').mockReturnValue(0.5);
  open('sandbox');
  render(menu());
  press('New Map');
  fireEvent.click(screen.getByTestId('sandbox-new-map-confirm'));
  await waitFor(() => expect(loadSession).toHaveBeenCalledWith('sandbox'));
  expect(readSandboxSetup()?.map).toEqual({
    kind: 'generated',
    place,
    recipe: {
      ...recipe,
      seed: 500000,
      site: siteProfile(facts, 500000, {}, 12),
    },
  });
  jest.restoreAllMocks();
});

it('keeps the woods chosen with a new map, also from a bare place', () => {
  const chosen = changeSite({ recipe: firstRecipe({}) }, undefined, {
    levels: { woods: 'more' },
  });
  const bare = Array.from({ length: 200 }, (_, at) =>
    numberedMap(chosen, at + 1),
  ).find(({ recipe }) => recipe.site.vegetation === 0)!;
  saveSandboxSetup({
    version: 1,
    player: [pick],
    opponent: [pick],
    map: { kind: 'generated', ...bare },
    seed: 5,
  });
  jest.spyOn(Math, 'random').mockReturnValue(0.5);
  open('sandbox');
  render(menu());
  press('New Map');
  fireEvent.click(screen.getByTestId('sandbox-new-map-confirm'));
  expect(readSandboxSetup()?.map).toEqual({
    kind: 'generated',
    ...numberedMap(chosen, 500000),
  });
  jest.restoreAllMocks();
});

it('offers no new map for open ground, which has one map', () => {
  store(TerrainPreset.Clear);
  open('sandbox');
  render(menu());
  expect(screen.queryByRole('button', { name: 'New Map' })).toBeNull();
  expect(button('Reset Battle')).toBeInTheDocument();
});

it.each([
  ['Change Setup', 'sandbox-change-setup-confirm'],
  ['Back to Gameplay', undefined],
])('asks before %s leaves the battle', async (name, testId) => {
  open('sandbox');
  render(menu());
  press(name);
  expect(mockPush).not.toHaveBeenCalled();
  await act(async () => {
    if (testId) fireEvent.click(screen.getByTestId(testId));
    else press('Leave Battle');
  });
  expect(mockPush).toHaveBeenCalledWith(
    testId ? '/gameplay/sandbox' : '/gameplay',
  );
});

it('says where leaving a sandbox battle goes', () => {
  open('sandbox');
  render(menu());
  press('Back to Gameplay');
  expect(
    screen.getByText(
      'Everything since the start is lost. You will return to Gameplay.',
    ),
  ).toBeVisible();
});

it('offers no new map for a loaded board, which is one map', () => {
  saveSandboxSetup({
    version: 1,
    player: [pick],
    opponent: [pick],
    map: {
      kind: 'board',
      board: {
        name: 'Hill',
        radius: 5,
        width: 11,
        height: 11,
        hexesOutside: 0,
        hexes: [{ coordinate: { q: 0, r: 0 }, elevation: 3, features: [] }],
        leftOut: [],
        simplified: [],
      },
    },
    seed: 5,
  });
  expect(readSandboxSetup()?.map.kind).toBe('board');
  open('sandbox');
  render(menu());
  expect(screen.queryByRole('button', { name: 'New Map' })).toBeNull();
  expect(button('Reset Battle')).toBeInTheDocument();
});

it('leaves full screen before Change Setup goes to the setup', async () => {
  const order: string[] = [];
  const exit = jest.spyOn(fullscreen, 'exit').mockImplementation(async () => {
    order.push('exit');
  });
  mockPush.mockImplementation(async () => order.push('push') > 0);
  open('sandbox');
  render(menu());
  press('Change Setup');
  await act(async () =>
    fireEvent.click(screen.getByTestId('sandbox-change-setup-confirm')),
  );
  expect(order).toEqual(['exit', 'push']);
  exit.mockRestore();
});

it('keeps Reset Battle in the one row, without a red frame', () => {
  open('sandbox');
  render(menu());
  expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Restore Everyone Now' }),
  ).toBeNull();
  expect(button('Reset Battle').className).not.toContain('border-red');
  expect(button('New Map').querySelector('[data-icon-name]')).toHaveAttribute(
    'data-icon-name',
    'map-renew',
  );
  expect(
    button('Change Setup').querySelector('[data-icon-name]'),
  ).toHaveAttribute('data-icon-name', 'sliders');
});

it.each([
  ['Reset Battle', 'Reset this battle?'],
  ['New Map', 'Fight on a new map?'],
  ['Change Setup', 'Change the setup?'],
  ['Back to Gameplay', 'Leave this battle?'],
])('asks %s with the one layout that takes the menu over', (name, title) => {
  open('sandbox');
  render(menu());
  press(name);
  const question = screen.getByRole('group', { name: title });
  expect(question).toHaveAttribute('data-takes-over');
  const [cancel, confirm] = [...question.querySelectorAll('button')];
  expect(cancel).toHaveAccessibleName('Cancel');
  expect(cancel).toHaveFocus();
  expect(confirm).toHaveAttribute('data-danger-confirm');
});

describe('after the end', () => {
  const ended = () => {
    open('sandbox', GameStatus.Completed);
    render(menu());
  };

  // The three stand on the screen then.
  it('keeps no Sandbox button and no panel', () => {
    ended();
    for (const name of [...NAMES, 'Sandbox'])
      expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('leaves at once by Back to Gameplay', async () => {
    ended();
    await act(async () => press('Back to Gameplay'));
    expect(mockPush).toHaveBeenCalledWith('/gameplay');
  });
});

it('still asks before leaving a running ordinary battle', () => {
  open('some-ordinary-battle');
  render(menu());
  press('Back to Games');
  expect(
    screen.getByRole('group', { name: 'Leave this battle?' }),
  ).toBeInTheDocument();
  expect(button('Leave Battle')).toBeInTheDocument();
  expect(mockPush).not.toHaveBeenCalled();
});

// As before the sandbox: only a finished sandbox battle leaves without asking.
it('still asks before leaving a finished ordinary battle', () => {
  open('some-ordinary-battle', GameStatus.Completed);
  render(menu());
  press('Back to Games');
  expect(
    screen.getByRole('group', { name: 'Leave this battle?' }),
  ).toBeInTheDocument();
  expect(mockPush).not.toHaveBeenCalled();
});

const STAYS = 'Lost torsos and some critical hits stay.';
const NEW_DICE =
  'Starts again when any unit is lost. Same map and units, new dice.';

describe('Automatic Resets', () => {
  const form = () => screen.queryByRole('group', { name: 'Automatic Resets' });
  const box = (name: string) => screen.getByRole('checkbox', { name });
  const lost = () =>
    screen.getByRole('combobox', {
      name: 'When Any Unit Is Destroyed or Ejects',
    });

  it('is not offered in an ordinary battle', () => {
    open('some-ordinary-battle');
    render(menu());
    expect(
      screen.queryByRole('button', { name: /Automatic Resets/ }),
    ).toBeNull();
  });

  it('opens a form that takes the menu over, with everything off', () => {
    open('sandbox');
    render(menu());
    press('Automatic Resets');
    expect(form()).toHaveAttribute('data-takes-over');
    expect(
      screen.getByText('Restore Both Sides at the Start of Each Round'),
    ).toBeVisible();
    for (const name of ['Damage', 'Heat', 'Ammo'])
      expect(box(name)).not.toBeChecked();
    expect(lost()).toHaveValue('nothing');
    expect(screen.queryByText(STAYS)).toBeNull();
    expect(screen.queryByText(NEW_DICE)).toBeNull();
    expect(form()).not.toHaveTextContent(/turn/i);
  });

  it('says what stays only with Damage on', () => {
    open('sandbox');
    render(menu());
    press('Automatic Resets');
    fireEvent.click(box('Heat'));
    expect(screen.queryByText(STAYS)).toBeNull();
    fireEvent.click(box('Damage'));
    expect(screen.getByText(STAYS)).toBeVisible();
  });

  it('says what Start Again keeps only while it is chosen', () => {
    open('sandbox');
    render(menu());
    press('Automatic Resets');
    fireEvent.change(lost(), { target: { value: 'restart' } });
    expect(screen.getByText(NEW_DICE)).toBeVisible();
    fireEvent.change(lost(), { target: { value: 'nothing' } });
    expect(screen.queryByText(NEW_DICE)).toBeNull();
  });

  it('shows the repeat loop, yellow while a reset is on', () => {
    open('sandbox');
    render(menu());
    const tool = () =>
      screen.getByRole('button', { name: /^Automatic Resets/ });
    expect(tool().querySelector('svg')).toHaveAttribute(
      'data-icon-name',
      'loop',
    );
    expect(tool()).not.toHaveClass('text-accent');
    press('Automatic Resets');
    fireEvent.click(box('Heat'));
    press('Close Automatic Resets');
    // Closing the form closed the panel's content; it opens without the form.
    expect(tool()).toHaveClass('text-accent');
    expect(button('Automatic Resets: On')).not.toHaveAttribute('aria-pressed');
  });

  it('writes each change to the setup at once, without a new battle', () => {
    open('sandbox');
    render(menu());
    const before = readSandboxSetup();
    press('Automatic Resets');
    fireEvent.click(box('Damage'));
    fireEvent.click(box('Ammo'));
    expect(readSandboxSetup()?.resets).toEqual({
      unitLost: 'nothing',
      eachTurn: { damage: true, heat: false, ammo: true },
    });
    fireEvent.change(lost(), { target: { value: 'restart' } });
    expect(readSandboxSetup()).toEqual({
      ...before,
      resets: {
        unitLost: 'restart',
        eachTurn: { damage: true, heat: false, ammo: true },
      },
    });
    expect(loadSession).not.toHaveBeenCalled();
  });

  it.each([
    ['Heat', 'nothing'],
    [undefined, 'restart'],
  ])('names a reset as on (%s)', (name, choice) => {
    open('sandbox');
    render(menu());
    press('Automatic Resets');
    if (name) fireEvent.click(box(name));
    else fireEvent.change(lost(), { target: { value: choice } });
    press('Close Automatic Resets');
    expect(button('Automatic Resets: On')).toBeInTheDocument();
  });

  it.each(['the X', 'Escape'])('returns to the battle on %s', (how) => {
    open('sandbox');
    const dismissPanel = jest.fn();
    render(
      <BattleSurface.Provider
        value={{ dismissPanel } as unknown as IBattleSurface}
      >
        {menu()}
      </BattleSurface.Provider>,
    );
    press('Automatic Resets');
    if (how === 'the X') press('Close Automatic Resets');
    else fireEvent.keyDown(box('Damage'), { key: 'Escape' });
    expect(dismissPanel).toHaveBeenCalledTimes(1);
    expect(form()).toBeNull();
  });

  it('offers Respawn, and says when the unit comes back', () => {
    open('sandbox');
    render(menu());
    press('Automatic Resets');
    fireEvent.change(lost(), { target: { value: 'respawn' } });
    expect(
      screen.getByText('It comes back where it started, next round.'),
    ).toBeVisible();
    expect(readSandboxSetup()?.resets?.unitLost).toBe('respawn');
  });

  it('closes with the panel', () => {
    open('sandbox');
    const view = render(menu());
    press('Automatic Resets');
    view.rerender(menu(null));
    view.rerender(menu());
    expect(form()).toBeNull();
  });

  describe('the sign beside the menu button', () => {
    const bar = (panel: BattlePanel | null = null) => (
      <>
        <SandboxResetsSign panel={panel} show={show} />
        {menu(panel)}
      </>
    );
    const sign = () => screen.queryByTestId('sandbox-resets-sign');
    const heatOn = () =>
      saveSandboxSetup({
        ...readSandboxSetup()!,
        resets: {
          unitLost: 'nothing',
          eachTurn: { damage: false, heat: true, ammo: false },
        },
      });
    it('stands only in the sandbox, and only while a reset is on', () => {
      open('sandbox');
      const view = render(bar());
      expect(sign()).toBeNull();
      view.unmount();
      heatOn();
      const on = render(bar());
      expect(sign()).toHaveAccessibleName('Automatic Resets: On');
      expect(sign()!.querySelector('svg')).toHaveClass('text-accent');
      on.unmount();
      open('some-ordinary-battle');
      render(bar());
      expect(sign()).toBeNull();
    });

    it('goes when the battle is over, as the form does', () => {
      open('sandbox', GameStatus.Completed);
      heatOn();
      render(bar());
      expect(sign()).toBeNull();
    });

    it('comes and goes as the form is changed', () => {
      open('sandbox');
      render(bar('sandbox'));
      press('Automatic Resets');
      fireEvent.click(box('Ammo'));
      expect(sign()).toBeInTheDocument();
      fireEvent.click(box('Ammo'));
      expect(sign()).toBeNull();
    });

    it('opens the sandbox panel with the form in it', () => {
      open('sandbox');
      heatOn();
      const view = render(bar());
      fireEvent.click(sign()!);
      expect(show).toHaveBeenCalledWith('sandbox', sign());
      view.rerender(bar('sandbox'));
      expect(form()).toBeInTheDocument();
    });

    it('keeps an open panel open', () => {
      open('sandbox');
      heatOn();
      render(bar('sandbox'));
      fireEvent.click(sign()!);
      expect(show).not.toHaveBeenCalled();
      expect(form()).toBeInTheDocument();
    });
  });
});
