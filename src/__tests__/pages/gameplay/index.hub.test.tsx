/** @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md */
import { render, screen } from '@testing-library/react';
import React from 'react';

import GameplayHubPage from '@/pages/gameplay/index';

describe('GameplayHubPage', () => {
  it('renders a live gameplay hub with every gameplay surface linked', () => {
    render(<GameplayHubPage />);

    expect(
      screen.getByRole('heading', { name: /^gameplay$/i }),
    ).toBeInTheDocument();

    const expectedLinks = [
      ['Quick Game', '/gameplay/quick'],
      ['Guided Battle', '/gameplay/demo'],
      ['Miniature workshop', '/gameplay/miniatures'],
      ['Pilots', '/gameplay/pilots'],
      ['Forces', '/gameplay/forces'],
      ['Campaigns', '/gameplay/campaigns'],
      ['Encounters', '/gameplay/encounters'],
      ['Games', '/gameplay/games'],
      ['Multiplayer', '/multiplayer'],
    ] as const;

    for (const [label, href] of expectedLinks) {
      const matchingLinks = screen.getAllByRole('link', {
        name: new RegExp(label, 'i'),
      });
      expect(
        matchingLinks.some((link) => link.getAttribute('href') === href),
      ).toBe(true);
    }
  });

  it('hides the internal flow shell outside development and QC contexts', () => {
    render(<GameplayHubPage />);

    expect(screen.queryByTestId('gameplay-flow-shell')).toBeNull();
  });
});
