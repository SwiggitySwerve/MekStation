import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import { keptSpeed, rememberSpeed } from '@/lib/sandbox/useSandboxResets';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameSide, GameStatus } from '@/types/gameplay';

import {
  createDemoSession,
  createInteractiveSessionStub,
} from '../../__tests__/addInteractiveCombatCoreUI.smoke.test-helpers';
import { SpectatorView } from '../../SpectatorView';

jest.mock('next/router', () => ({
  useRouter: () => ({
    pathname: '/gameplay/games/[id]',
    query: { spectator: '1' },
    push: jest.fn(),
  }),
}));

const before = useGameplayStore.getState();
afterEach(() => useGameplayStore.setState(before, true));

/** A battle watched as spectator, finished unless told otherwise. */
function watch(id: string, status = GameStatus.Completed): void {
  const base = createDemoSession();
  const session = {
    ...base,
    id,
    currentState: {
      ...base.currentState,
      status,
      result: { winner: GameSide.Player, reason: 'destruction' as const },
    },
  };
  useGameplayStore.setState({
    session,
    interactiveSession: createInteractiveSessionStub(session),
    spectatorMode: { enabled: true, playing: false, speed: 1 },
  });
  render(<SpectatorView unitWeapons={{}} />);
}

it('leads a watched sandbox battle back to the sandbox, with no replay', () => {
  watch('sandbox');
  expect(screen.getByRole('link', { name: 'Back to Sandbox' })).toHaveAttribute(
    'href',
    '/gameplay/sandbox',
  );
  expect(screen.queryByRole('link', { name: /replay/i })).toBeNull();
});

it('keeps Games and the replay for any other battle', () => {
  watch('other');
  expect(screen.getByRole('link', { name: 'Back to Games' })).toHaveAttribute(
    'href',
    '/gameplay/games',
  );
  expect(screen.getByRole('link', { name: /replay/i })).toBeInTheDocument();
});

it('watches a sandbox battle at the speed chosen before it started again', () => {
  rememberSpeed(4);
  watch('sandbox', GameStatus.Active);
  const speed = screen.getByRole('combobox', { name: 'Playback Speed' });
  expect(speed).toHaveValue('4');
  fireEvent.change(speed, { target: { value: '2' } });
  expect(keptSpeed()).toBe(2);
});

it('takes the speed of its own mode in any other battle', () => {
  rememberSpeed(4);
  watch('other', GameStatus.Active);
  const speed = screen.getByRole('combobox', { name: 'Playback Speed' });
  expect(speed).toHaveValue('1');
  fireEvent.change(speed, { target: { value: '2' } });
  expect(keptSpeed()).toBe(4);
});
