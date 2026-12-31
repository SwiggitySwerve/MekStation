import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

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

/** A finished battle watched as spectator. */
function watch(id: string): void {
  const base = createDemoSession();
  const session = {
    ...base,
    id,
    currentState: {
      ...base.currentState,
      status: GameStatus.Completed,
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
