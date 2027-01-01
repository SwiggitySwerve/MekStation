import { render, screen } from '@testing-library/react';

import {
  modeAvailability,
  type MultiplayerMode,
} from '@/lib/multiplayer/modeAvailability';
import { ModeSelection } from '@/pages-modules/gameplay/encounters/ModeSelection';
import MultiplayerHubPage from '@/pages/multiplayer/index';

import { ModeAvailabilityNotice } from '../ModeAvailabilityNotice';

describe('multiplayer availability notices', () => {
  it.each<MultiplayerMode>(['hosted', 'coop', 'p2p'])(
    'shows %s as text with its exact limitation',
    async (mode) => {
      render(<ModeAvailabilityNotice mode={mode} />);
      expect(screen.getByText('Preview')).toBeInTheDocument();
      expect(
        screen.getByText(modeAvailability[mode].sentence),
      ).toBeInTheDocument();
    },
  );

  it.each<MultiplayerMode>(['hosted', 'coop', 'p2p'])(
    'removes all %s warning text when available',
    (mode) => {
      const status = modeAvailability[mode].status;
      try {
        jest.replaceProperty(modeAvailability[mode], 'status', 'available');
        const { container } = render(<ModeAvailabilityNotice mode={mode} />);
        expect(container).toBeEmptyDOMElement();
      } finally {
        jest.replaceProperty(modeAvailability[mode], 'status', status);
      }
    },
  );

  it('allows compact text without repeating the sentence', () => {
    render(<ModeAvailabilityNotice mode="hosted" compact />);
    expect(screen.getByText('Preview')).toBeInTheDocument();
    expect(
      screen.queryByText(modeAvailability.hosted.sentence),
    ).not.toBeInTheDocument();
  });
});

describe('availability on selection surfaces', () => {
  afterEach(() => jest.restoreAllMocks());
  it.each(['preview', 'available'] as const)(
    'discloses the %s Multiplayer page once, not in each of its parts',
    (status) => {
      jest.replaceProperty(modeAvailability.hosted, 'status', status);
      render(<MultiplayerHubPage />);
      expect(screen.getByRole('button', { name: 'Join Match' })).toBeVisible();
      expect(
        screen.getByRole('button', { name: 'Choose Units' }),
      ).toBeEnabled();
      expect(screen.getByTestId('match-browser')).toBeVisible();
      expect(
        screen.queryAllByText(modeAvailability.hosted.sentence),
      ).toHaveLength(status === 'available' ? 0 : 1);
    },
  );
  it.each(['disabled', 'available'] as const)(
    'discloses the %s pre-battle option',
    (status) => {
      jest.replaceProperty(modeAvailability.p2p, 'status', status);
      render(
        <ModeSelection
          onAutoResolve={jest.fn()}
          onInteractive={jest.fn()}
          onSpectate={jest.fn()}
          onNetworked1v1={jest.fn()}
          isResolving={false}
        />,
      );
      expect(screen.queryByText(modeAvailability.p2p.sentence) !== null).toBe(
        status !== 'available',
      );
      if (status === 'available')
        expect(screen.getByTestId('networked-1v1-btn')).toBeEnabled();
      else
        expect(
          screen.queryByTestId('networked-1v1-btn'),
        ).not.toBeInTheDocument();
    },
  );
});
