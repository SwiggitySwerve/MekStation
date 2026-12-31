import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IGameSession } from '@/types/gameplay';

import { forgetHeldSandboxSetup } from '@/lib/sandbox/sandboxSetup';
import { readSandboxSetup, saveSandboxSetup } from '@/lib/sandbox/sandboxSetup';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { TerrainPreset } from '@/types/encounter';
import { GameStatus } from '@/types/gameplay';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';
import { trialSite } from '@/utils/gameplay/battlefield/trialSites';

import type { IBattleFullscreen } from '../../compactBattle/useBattleFullscreen';

import { BattleMenu } from '../../compactBattle/BattleMenu';
import { SandboxMenu } from '../SandboxMenu';

const mockPush = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({ push: mockPush, pathname: '', query: {} }),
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
// As the battle's menu panel puts them: the sandbox's row comes last.
const menu = (shown = true) => (
  <>
    <BattleMenu fullscreen={fullscreen} onHelp={jest.fn()} open={shown} />
    <SandboxMenu fullscreen={fullscreen} open={shown} />
  </>
);
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name));
const NAMES = ['Reset Battle', 'New Map', 'Change Setup'];

beforeEach(() => {
  mockPush.mockReset().mockResolvedValue(true);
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
  ).toHaveTextContent('Everything since the start is lost.');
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
    view.rerender(menu(false));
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

it('keeps the three in their own row, in order, with one plain look', () => {
  open('sandbox');
  render(menu());
  const shown = screen
    .getAllByRole('button')
    .map((each) => each.getAttribute('aria-label'));
  expect(shown.filter((name) => NAMES.includes(name!))).toEqual(NAMES);
  for (const name of NAMES) {
    expect(button(name)).not.toHaveAttribute('data-danger');
    expect(button(name).className).toBe(button('Help').className);
  }
  expect(button('New Map').querySelector('[data-icon-name]')).toHaveAttribute(
    'data-icon-name',
    'map-renew',
  );
  const rows = screen.getByTestId('sandbox-row');
  expect(rows.nextElementSibling).toBe(button('Reset Battle'));
  expect(button('Change Setup').nextElementSibling).toBe(
    button('Automatic Resets'),
  );
  expect(button('Automatic Resets').nextElementSibling).toBeNull();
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
  it('keeps none of the three in the menu, nor their line', () => {
    ended();
    for (const name of NAMES)
      expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByTestId('sandbox-row')).toBeNull();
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

describe('Automatic Resets', () => {
  const form = () => screen.queryByRole('group', { name: 'Automatic Resets' });
  const box = (name: string) => screen.getByRole('checkbox', { name });
  const lost = () =>
    screen.getByRole('combobox', { name: 'When a Unit Is Lost' });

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
    const trigger = button('Automatic Resets');
    expect(trigger).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(trigger);
    expect(form()).toHaveAttribute('data-takes-over');
    expect(screen.getByText('Each Turn, Put Back')).toBeVisible();
    for (const name of ['Damage', 'Heat', 'Ammo'])
      expect(box(name)).not.toBeChecked();
    expect(lost()).toHaveValue('nothing');
    expect(
      screen.getByText(
        'Some damage stays: a lost torso, and hits that made the unit fall.',
      ),
    ).toBeVisible();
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
    ['Heat', { damage: false, heat: true, ammo: false }, 'nothing'],
    [undefined, { damage: false, heat: false, ammo: false }, 'restart'],
  ] as const)(
    'shows on its button that a reset is on (%s)',
    (name, _, lose) => {
      open('sandbox');
      render(menu());
      press('Automatic Resets');
      if (name) fireEvent.click(box(name));
      else fireEvent.change(lost(), { target: { value: lose } });
      press('Close Automatic Resets');
      expect(form()).toBeNull();
      expect(button('Automatic Resets, On')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(button('Automatic Resets, On')).toHaveFocus();
    },
  );

  it.each(['Escape', 'closing the menu'])('closes on %s', (how) => {
    open('sandbox');
    const view = render(menu());
    press('Automatic Resets');
    if (how === 'Escape') {
      fireEvent.keyDown(box('Damage'), { key: 'Escape' });
    } else {
      view.rerender(menu(false));
      view.rerender(menu());
    }
    expect(form()).toBeNull();
  });
});
