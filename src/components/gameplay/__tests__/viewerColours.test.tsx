import { render } from '@testing-library/react';
import React from 'react';

import { SideMark } from '@/components/multiplayer/SideMark';
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import { BattleLogWords } from '../battleLog/BattleLogWords';
import { BattleSidesProvider } from '../battleSidesContext';
import { MinimapDots } from '../minimap/MinimapDots';
import { sideLook } from '../sideLook';

const units = [GameSide.Player, GameSide.Player, GameSide.Opponent].map(
  (side, index) => ({
    side,
    unitId: String(index),
    name: String(index),
    cx: index,
    cy: 0,
    r: 2,
    isSelected: false,
    fogStatus: 'visible' as const,
  }),
);

function battle(viewer: GameSide | null) {
  return (
    <BattleSidesProvider units={units} viewer={viewer}>
      <div data-testid="marks">
        {units.map(({ unitId, side }) => (
          <SideMark key={unitId} side={side} />
        ))}
      </div>
      <svg>
        <MinimapDots dots={units} />
      </svg>
      <div data-testid="log">
        <BattleLogWords text="Alpha first · Bravo wins" />
      </div>
    </BattleSidesProvider>
  );
}

it('shows the same units to host, guest and spectator without changing their sides', () => {
  const { rerender, getByTestId } = render(battle(GameSide.Player));
  for (const viewer of [GameSide.Player, GameSide.Opponent, null]) {
    rerender(battle(viewer));
    const marks = getByTestId('marks').children;
    for (const [index, unit] of units.entries()) {
      const allied = viewer === GameSide.Opponent ? index === 2 : index !== 2;
      const tone = allied ? 'allied' : 'opposing';
      expect(marks[index]).toHaveClass(
        'bg-tactical-' + tone,
        allied ? 'rounded-full' : 'rotate-45',
      );
      const dot = getByTestId('minimap-dot-' + index);
      expect(dot.tagName).toBe(allied ? 'circle' : 'polygon');
      expect(dot).toHaveAttribute('data-side', unit.side);
      expect(dot).toHaveAttribute('fill', 'var(--tactical-' + tone + ')');
      expect(
        getByTestId('log').querySelectorAll('[title]')[index === 2 ? 1 : 0],
      ).toHaveClass('text-tactical-' + tone);
    }
  }
});

it('keeps the named spectator colours and gives a third seat the same blue as any ally', () => {
  expect(sideLook(GameSide.Third, null)).toMatchObject({
    ink: '#a855f7',
    tone: 'side',
  });
  expect(sideLook(GameSide.Third, GameSide.Third)).toEqual(
    sideLook(GameSide.Player, null),
  );
  for (const enemy of [GameSide.Player, GameSide.Opponent, GameSide.Fourth]) {
    expect(sideLook(enemy, GameSide.Third)).toEqual(
      sideLook(GameSide.Opponent, null),
    );
  }
});
