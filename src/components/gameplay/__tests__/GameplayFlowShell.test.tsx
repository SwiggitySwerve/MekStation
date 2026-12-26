import { render, screen } from '@testing-library/react';

import { GAMEPLAY_UI_FLOW_SHELL } from '@/components/gameplay/gameplayUiFlowShell';
import GameplayHubPage from '@/pages/gameplay';

import { GameplayFlowShell } from '../GameplayFlowShell';

describe('GameplayFlowShell', () => {
  it('renders every required journey-backed flow', () => {
    render(<GameplayFlowShell />);

    for (const journeyId of GAMEPLAY_UI_FLOW_SHELL.requiredJourneyIds) {
      expect(
        screen.getByTestId(`gameplay-flow-row-${journeyId}`),
      ).toBeInTheDocument();
    }
  });
});

describe('GameplayHubPage flow shell integration', () => {
  const originalE2EMode = process.env.NEXT_PUBLIC_E2E_MODE;

  afterEach(() => {
    process.env.NEXT_PUBLIC_E2E_MODE = originalE2EMode;
  });

  it('keeps navigation cards before the QC-only flow shell', () => {
    process.env.NEXT_PUBLIC_E2E_MODE = 'true';
    render(<GameplayHubPage />);

    const quickGameLink = screen.getByRole('link', { name: /quick game/i });
    const flowShell = screen.getByTestId('gameplay-flow-shell');

    expect(quickGameLink.compareDocumentPosition(flowShell)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(screen.getByText('Pilots')).toBeInTheDocument();
    expect(screen.getByText('Forces')).toBeInTheDocument();
    expect(screen.getByText('Campaigns')).toBeInTheDocument();
    expect(screen.getByText('Encounters')).toBeInTheDocument();
    expect(screen.getByText('Games')).toBeInTheDocument();
    expect(screen.getByText('Multiplayer')).toBeInTheDocument();
  });
});
