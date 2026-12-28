import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { GameSide } from '@/types/gameplay';

import { ForceGroup } from '../../TacticalTurnRail/TacticalTurnRail.forceGroup';
import { BattleSurface, type IBattleSurface } from '../BattleSurface';

it('folds finished units under their force and keeps the current unit in sight', () => {
  const units = ['active', 'completed', 'upcoming', 'destroyed'] as const;
  render(
    <BattleSurface.Provider value={{ panel: 'roster' } as IBattleSurface}>
      <ForceGroup
        label="Allied Force"
        id="allied"
        tone="allied"
        units={units.map((status) => ({
          id: status,
          name: status,
          side: GameSide.Player,
          status,
        }))}
        renderUnit={(unit) => <button>{unit.name}</button>}
      />
    </BattleSurface.Provider>,
  );
  expect(screen.getByRole('button', { name: 'active' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'upcoming' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'completed' })).toBeNull();
  const more = screen.getByRole('button', { name: /Allied.*4/ });
  fireEvent.click(more);
  expect(screen.getByRole('button', { name: 'completed' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'destroyed' })).toBeVisible();
  fireEvent.click(more);
  expect(screen.queryByRole('button', { name: 'destroyed' })).toBeNull();
});
