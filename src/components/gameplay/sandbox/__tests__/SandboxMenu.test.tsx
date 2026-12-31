import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IGameSession } from '@/types/gameplay';

import { readSandboxSetup, saveSandboxSetup } from '@/lib/sandbox/sandboxSetup';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { TerrainPreset } from '@/types/encounter';

import type { IBattleFullscreen } from '../../compactBattle/useBattleFullscreen';

import { BattleMenu } from '../../compactBattle/BattleMenu';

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
const open = (id: string) =>
  useGameplayStore.setState({
    session: { id, currentState: {} } as IGameSession,
    loadSession,
  });
const menu = (shown = true) => (
  <BattleMenu fullscreen={fullscreen} onHelp={jest.fn()} open={shown} />
);
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name));
const NAMES = ['Change Setup', 'New Map', 'Reset Battle'];

beforeEach(() => {
  mockPush.mockReset().mockResolvedValue(true);
  loadSession.mockClear();
  store();
});
afterEach(() => {
  localStorage.clear();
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

it('offers no new map for open ground, which has one map', () => {
  store(TerrainPreset.Clear);
  open('sandbox');
  render(menu());
  expect(screen.queryByRole('button', { name: 'New Map' })).toBeNull();
  expect(button('Reset Battle')).toBeInTheDocument();
});

it.each([
  ['Change Setup', 'sandbox-change-setup-confirm'],
  ['Back to Sandbox', undefined],
])('asks before %s leaves for the setup', async (name, testId) => {
  open('sandbox');
  render(menu());
  press(name);
  expect(mockPush).not.toHaveBeenCalled();
  await act(async () => {
    if (testId) fireEvent.click(screen.getByTestId(testId));
    else press('Leave battle');
  });
  expect(mockPush).toHaveBeenCalledWith('/gameplay/sandbox');
});

it('says where leaving a sandbox battle goes', () => {
  open('sandbox');
  render(menu());
  press('Back to Sandbox');
  expect(screen.getByText('You will return to the sandbox.')).toBeVisible();
});

it('marks only Reset Battle as dangerous in the menu', () => {
  open('sandbox');
  render(menu());
  expect(button('Reset Battle')).toHaveAttribute('data-danger');
  expect(button('New Map')).not.toHaveAttribute('data-danger');
  expect(button('Change Setup')).not.toHaveAttribute('data-danger');
  press('New Map');
  expect(screen.getByTestId('sandbox-new-map-confirm')).toHaveAttribute(
    'data-danger-confirm',
  );
});
