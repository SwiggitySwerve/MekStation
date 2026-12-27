import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { EncounterWatchReplayButton } from '../EncounterDetailPage.actions';

// =============================================================================
// Mocks
// =============================================================================

const mockRouterPush = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    query: {},
    pathname: '/gameplay/encounters/[id]',
  }),
}));

// =============================================================================
// Tests
// =============================================================================

describe('EncounterWatchReplayButton', () => {
  beforeEach(() => {
    mockRouterPush.mockReset();
  });

  describe('spec scenario: Launched encounter with gameSessionId shows the link', () => {
    it('renders a Watch Replay button labelled "Watch Replay" with the right testid', () => {
      render(<EncounterWatchReplayButton gameSessionId="session-abc-123" />);

      const button = screen.getByTestId('encounter-watch-replay-link');
      expect(button).toBeInTheDocument();
      expect(button).toHaveTextContent('Watch Replay');
    });
  });

  describe('spec scenario: Draft encounter without gameSessionId hides the link', () => {
    it('renders nothing when gameSessionId is undefined', () => {
      const { container } = render(
        <EncounterWatchReplayButton gameSessionId={undefined} />,
      );

      // Component returns null — the host's container should be empty.
      expect(container).toBeEmptyDOMElement();
      expect(
        screen.queryByTestId('encounter-watch-replay-link'),
      ).not.toBeInTheDocument();
    });
  });

  describe('spec scenario: Click navigates to the replay route', () => {
    it('calls router.push with the literal "/gameplay/games/<id>/replay" string', async () => {
      const user = userEvent.setup();
      render(<EncounterWatchReplayButton gameSessionId="session-abc-123" />);

      const button = screen.getByTestId('encounter-watch-replay-link');
      await user.click(button);

      expect(mockRouterPush).toHaveBeenCalledTimes(1);
      expect(mockRouterPush).toHaveBeenCalledWith(
        '/gameplay/games/session-abc-123/replay',
      );
    });
  });

  describe('spec scenario: Button hides immediately when encounter is unlaunched', () => {
    it('disappears from the DOM when re-rendered with gameSessionId=undefined', () => {
      const { rerender } = render(
        <EncounterWatchReplayButton gameSessionId="session-abc-123" />,
      );
      expect(
        screen.getByTestId('encounter-watch-replay-link'),
      ).toBeInTheDocument();

      rerender(<EncounterWatchReplayButton gameSessionId={undefined} />);

      expect(
        screen.queryByTestId('encounter-watch-replay-link'),
      ).not.toBeInTheDocument();
    });
  });
});
