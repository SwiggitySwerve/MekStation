import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IGameSession } from '@/types/gameplay';

import { buttonClasses } from '@/components/ui';
import { saveSandboxSetup } from '@/lib/sandbox/sandboxSetup';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { TerrainPreset } from '@/types/encounter';

import { SandboxFinishedActions } from '../SandboxFinishedActions';

const mockPush = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

const exit = jest.fn(async () => {});
const loadSession = jest.fn(async () => {});
const open = (id: string) =>
  useGameplayStore.setState({
    session: { id, currentState: {} } as IGameSession,
    loadSession,
  });
const show = () => render(<SandboxFinishedActions fullscreenExit={exit} />);
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  mockPush.mockReset().mockResolvedValue(true);
  loadSession.mockClear();
  saveSandboxSetup({
    version: 1,
    player: [
      { unitId: 'a', designation: 'A', tonnage: 50, bv: 1, pilot: null },
    ],
    opponent: [
      { unitId: 'b', designation: 'B', tonnage: 50, bv: 1, pilot: null },
    ],
    map: {
      kind: 'preset',
      terrain: TerrainPreset.LightWoods,
      radius: 8,
      mapNumber: 7,
    },
    seed: 5,
  });
});
afterEach(() => {
  localStorage.clear();
  useGameplayStore.getState().reset();
});

it('shows nothing in another battle', () => {
  open('other');
  const view = show();
  expect(view.container).toBeEmptyDOMElement();
});

it('offers Reset Battle in yellow, the other two plain, all with words', () => {
  open('sandbox');
  show();
  const buttons = screen.getAllByRole('button');
  expect(buttons.map((each) => each.textContent)).toEqual([
    'Reset Battle',
    'New Map',
    'Change Setup',
  ]);
  const [reset, again, setup] = buttons;
  expect(reset.className).toContain(buttonClasses('primary'));
  expect(again.className).toContain(buttonClasses('secondary'));
  expect(setup.className).toContain(buttonClasses('secondary'));
});

it('acts at the first press', async () => {
  open('sandbox');
  show();
  press('Reset Battle');
  press('New Map');
  expect(loadSession).toHaveBeenCalledTimes(2);
  await act(async () => press('Change Setup'));
  expect(mockPush).toHaveBeenCalledWith('/gameplay/sandbox');
});
