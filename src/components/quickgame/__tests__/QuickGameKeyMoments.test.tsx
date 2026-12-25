import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import '@testing-library/jest-dom';
import type { IKeyMoment } from '@/types/simulation-viewer/IKeyMoment';

import { GamePhase } from '@/types/gameplay';

import { KeyMomentsCard } from '../QuickGameKeyMoments';

function makeMoment(
  overrides: Pick<IKeyMoment, 'id' | 'tier' | 'turn' | 'description'>,
): IKeyMoment {
  return {
    type: 'first-blood',
    phase: GamePhase.WeaponAttack,
    relatedUnitIds: [],
    timestamp: 0,
    ...overrides,
  };
}

describe('KeyMomentsCard tier labels', () => {
  it('keeps lower tiers behind the expansion and labels them once shown', async () => {
    const user = userEvent.setup();
    render(
      <KeyMomentsCard
        keyMoments={[
          makeMoment({
            id: 'km-tier-1',
            tier: 1,
            turn: 9,
            description: 'First blood',
          }),
          makeMoment({
            id: 'km-tier-3',
            tier: 3,
            turn: 4,
            description: 'Minor hit',
          }),
        ]}
      />,
    );

    expect(screen.getByTitle('Tier 1')).toHaveTextContent('Tier 1');
    expect(screen.queryByTitle('Tier 3')).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Show 1 more moments' }),
    );

    expect(screen.getByTitle('Tier 3')).toHaveTextContent('Tier 3');
    expect(screen.getByTitle('Minor hit')).toHaveTextContent('Turn 4');
  });
});

describe('KeyMomentsCard moment rows', () => {
  const units = new Map([
    ['a', { name: 'Destroyed Heat Jenner', side: 'Player' as const }],
    ['b', { name: 'Locust', side: 'Opponent' as const }],
  ]);

  it.each([
    [
      'focus-fire',
      '3 units focus fire on Locust',
      ['b'],
      { attackerCount: 3 },
      ['focus-fire'],
      '3 → Locust',
    ],
    [
      'overkill',
      'Overkill on Locust: 20 damage to left_arm (3x excess)',
      ['a', 'b'],
      { damage: 20, location: 'left_arm', excessMultiplier: 3 },
      ['overkill'],
      'Destroyed Heat Jenner → Locust · Left Arm 20 (3×)',
    ],
    [
      'heat-crisis',
      'Heat shutdown: Destroyed Heat Jenner shut down (30 heat)',
      ['a'],
      { heat: 30 },
      ['power', 'flame'],
      'Destroyed Heat Jenner · 30 heat',
    ],
    [
      'wipe',
      'Opponent team eliminated',
      ['b'],
      {},
      ['defeat'],
      'Opponent wiped out',
    ],
  ] as const)(
    'shows a %s as icons with the names and numbers',
    (type, description, ids, metadata, icons, shown) => {
      render(
        <KeyMomentsCard
          units={units}
          keyMoments={[
            {
              id: 'km',
              type,
              tier: 1,
              turn: 2,
              phase: GamePhase.WeaponAttack,
              description,
              relatedUnitIds: [...ids],
              metadata,
              timestamp: 0,
            },
          ]}
        />,
      );

      const row = screen.getByTitle(description);
      expect(screen.getByText(description)).toHaveClass('sr-only');
      for (const icon of icons) {
        expect(
          row.querySelector(`[data-icon-name="${icon}"]`),
        ).toBeInTheDocument();
      }
      for (const piece of shown.split(' '))
        expect(row).toHaveTextContent(piece);
    },
  );
});
