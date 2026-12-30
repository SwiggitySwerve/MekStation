import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import type { TacticalLifecycleState } from '@/lib/multiplayer/tacticalLifecycleState';

import { axe, toHaveNoViolations } from '@/__tests__/helpers/axe';
import { GamePhase } from '@/types/gameplay';

import { TacticalLifecycleStateBanner } from '../TacticalLifecycleStateBanner';

const STATES: readonly TacticalLifecycleState[] = [
  'pending',
  'sealed',
  'finalized',
  'syncing',
  'reconnecting',
  'behind',
  'blocked',
  'rewound',
  'rebuilding',
  'live',
];

expect.extend(toHaveNoViolations);

describe('tactical lifecycle banner', () => {
  it.each([
    [GamePhase.Movement, 'Movement orders locked'],
    [GamePhase.WeaponAttack, 'Shooting orders locked'],
    [GamePhase.PhysicalAttack, 'Melee orders locked'],
  ] as const)('names the phase whose orders locked (%s)', (phase, label) => {
    render(
      <TacticalLifecycleStateBanner
        finalizedPhase={phase}
        posture={{
          state: 'finalized',
          commandsEnabled: true,
          message: 'The latest tactical declarations have been finalized.',
        }}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(label);
  });

  it('keeps a connection failure ahead of a previous phase lock', () => {
    render(
      <TacticalLifecycleStateBanner
        failure="Connection lost"
        finalizedPhase={GamePhase.PhysicalAttack}
        posture={{
          state: 'finalized',
          commandsEnabled: true,
          message: 'Melee declarations have been finalized.',
        }}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(/^Connection lost$/);
  });

  it.each(STATES)(
    'renders %s accessibly with a stable locator',
    async (state) => {
      const { container } = render(
        <TacticalLifecycleStateBanner
          posture={{
            commandsEnabled: state === 'live',
            message: `Tactical lifecycle posture: ${state}.`,
            state,
          }}
        />,
      );

      const banner = screen.getByTestId('tactical-lifecycle-state');
      expect(banner).toHaveAttribute('data-state', state);
      expect(banner).toHaveTextContent(`Tactical lifecycle posture: ${state}.`);
      expect(banner).toHaveAttribute(
        'data-commands-enabled',
        String(state === 'live'),
      );
      const status = screen.getByRole('status');
      expect(status).toHaveTextContent(`Tactical lifecycle posture: ${state}.`);
      expect(status).toHaveAttribute('aria-live', 'polite');
      expect(status).toHaveAttribute('aria-atomic', 'true');
      expect(await axe(container)).toHaveNoViolations();
    },
  );

  it('explains why orders are unavailable while commands are disabled', () => {
    render(
      <TacticalLifecycleStateBanner
        posture={{
          commandsEnabled: false,
          message:
            'Tactical updates stopped because the match stream conflicted.',
          state: 'blocked',
        }}
      />,
    );
    expect(
      screen.getByTestId('tactical-lifecycle-commands-paused'),
    ).toHaveTextContent('Orders are paused until this clears.');
  });

  it('stays compact with no paused hint while commands are enabled', () => {
    render(
      <TacticalLifecycleStateBanner
        connected
        posture={{
          commandsEnabled: true,
          message: 'Tactical match is up to date.',
          state: 'live',
        }}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(/^Connected$/);
    expect(
      screen.queryByTestId('tactical-lifecycle-commands-paused'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId('tactical-lifecycle-state').className,
    ).not.toMatch(/\bmb-3\b/);
  });
});
