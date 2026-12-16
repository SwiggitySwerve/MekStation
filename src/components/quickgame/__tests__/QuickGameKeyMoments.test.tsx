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
  it('spells out the moment tier next to its turn', () => {
    render(
      <KeyMomentsCard
        keyMoments={[
          makeMoment({
            id: 'km-tier-2',
            tier: 2,
            turn: 7,
            description: 'Heavy damage dealt',
          }),
        ]}
      />,
    );

    expect(screen.getByText('Tier 2')).toBeInTheDocument();
    expect(screen.getByText('Turn 7')).toBeInTheDocument();
    expect(screen.queryByText('T2')).not.toBeInTheDocument();
    expect(screen.queryByText('Tier 1')).not.toBeInTheDocument();
  });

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

    expect(screen.getByText('Tier 1')).toBeInTheDocument();
    expect(screen.queryByText('Tier 3')).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Show 1 more moments' }),
    );

    expect(screen.getByText('Tier 3')).toBeInTheDocument();
    expect(screen.getByText('Turn 4')).toBeInTheDocument();
  });
});
