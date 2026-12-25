import { render, screen, cleanup } from '@testing-library/react';

import { axe } from '@/__tests__/helpers/axe';
import { GameSide, ReplaySource } from '@/types/gameplay';

import { ReplayRow } from '../ReplayLibraryList';

afterEach(cleanup);
it.each([null, 0, 1197])(
  'announces BV %s without accessibility violations',
  async (bvTotal) => {
    const entry = {
      id: 'bv-row',
      replaySource: ReplaySource.Encounter as const,
      path: 'encounter/bv-row.jsonl',
      createdAt: '2026-11-11',
      turns: 1,
      winner: GameSide.Player,
      bvTotal,
      encounterId: 'encounter',
      encounterName: 'Battle',
      templateType: null,
      playerForceSummary: 'Player',
      opponentSummary: 'Opponent',
    };
    const { container } = render(
      <ul>
        <ReplayRow
          entry={entry}
          onWatch={() => undefined}
          onDelete={() => undefined}
        />
      </ul>,
    );
    if (bvTotal === null) {
      expect(screen.queryByTestId('replay-bv-total')).not.toBeInTheDocument();
      expect(container).not.toHaveTextContent(/BV|not recorded/);
    } else {
      expect(screen.getByTestId('replay-bv-total')).toHaveTextContent(
        bvTotal.toLocaleString('en-US'),
      );
    }
    expect((await axe(container)).violations).toEqual([]);
  },
);
