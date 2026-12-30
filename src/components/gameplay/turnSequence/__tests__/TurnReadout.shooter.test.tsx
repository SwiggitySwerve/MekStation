import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { GamePhase, GameSide, GameStatus } from '@/types/gameplay';
import { createAttackResolvedEvent } from '@/utils/gameplay/gameEvents';

import { BattleViewer } from '../../battleSidesContext';
import {
  BattleSurface,
  type IBattleSurface,
} from '../../compactBattle/BattleSurface';
import { deriveLabelNames } from '../../tabletop/labelNames';
import { VolleyReview } from '../TurnReadout';

const state = {
  sequencedTurns: true as const,
  turn: 2,
  phase: GamePhase.PhysicalAttack,
  status: GameStatus.Completed,
  units: { a: { side: GameSide.Player }, b: { side: GameSide.Opponent } },
};
const names = { a: 'Warhammer WHM-6R', b: 'BattleMaster BLR-1G' };
const shot = createAttackResolvedEvent(
  'g',
  1,
  2,
  'a',
  'b',
  'ppc',
  7,
  4,
  true,
  'left_torso',
  10,
);
const labels = deriveLabelNames(
  ['0', 'a'].map((unitId) => ({
    unitId,
    name: names.a,
    designation: 'WHM-6R',
    side: GameSide.Player,
    playedBy: 'computer' as const,
  })),
);
const surface = {
  panel: 'log',
  mapLabels: labels,
  sideNames: { player: 'Alpha', opponent: 'Bravo' },
} as IBattleSurface;

it.each([GameStatus.Active, GameStatus.Completed])(
  'leads with the disclosed shooter, side and map number and keeps the firing line separate (%s)',
  (status) => {
    render(
      <BattleViewer.Provider value={GameSide.Opponent}>
        <BattleSurface.Provider
          value={{ ...surface, finished: status === GameStatus.Completed }}
        >
          <VolleyReview
            state={{ ...state, status }}
            events={[
              shot,
              createAttackResolvedEvent(
                'g',
                2,
                2,
                'b',
                'a',
                'ppc',
                4,
                7,
                false,
              ),
            ]}
            names={names}
            weaponNames={{ ppc: 'PPC' }}
          />
        </BattleSurface.Provider>
      </BattleViewer.Provider>,
    );
    const summary = screen.getByTestId('shot-summary');
    expect(
      within(summary).getByRole('img', { name: 'Alpha' }).firstChild,
    ).toHaveClass('bg-tactical-opposing', 'rotate-45');
    expect(summary).toHaveAccessibleName(/^Alpha Warhammer 2 1 of 2 10 damage/);
    expect(screen.getByTestId('shot-reading')).toHaveTextContent(
      /^PPC → BattleMaster LT 7 \/ 4\+$/,
    );
    expect(
      within(summary).getByText('Warhammer').nextElementSibling,
    ).toHaveTextContent(/^2$/);
    expect(summary).not.toHaveTextContent(/AI|WHM-6R/);
    fireEvent.click(summary);
    expect(screen.getByTestId('shot-description')).toHaveTextContent(names.a);
    fireEvent.click(screen.getByRole('button', { name: 'Next Shot' }));
    expect(
      within(summary).getByRole('img', { name: 'Bravo' }).firstChild,
    ).toHaveClass('bg-tactical-allied', 'rounded-full');
    expect(summary).toHaveAccessibleName(
      /^Bravo BattleMaster 2 of 2 Short by 3/,
    );
    expect(screen.getByTestId('shot-reading')).toHaveTextContent(
      /^PPC → Warhammer 2 4 \/ 7\+$/,
    );
  },
);

it.each(['redacted', 'hidden', 'unnamed', 'placeholder'] as const)(
  'does not use the map or side to identify a %s shooter',
  (reason) => {
    const lookup = jest.spyOn(labels, 'get');
    const readSide = jest.fn(() => state.units.a);
    const readName = jest.fn(() =>
      reason === 'unnamed'
        ? undefined
        : reason === 'placeholder'
          ? 'Unknown'
          : names.a,
    );
    const units = Object.defineProperty({}, 'a', { get: readSide });
    const roster = Object.defineProperty({ b: names.b }, 'a', {
      get: readName,
    });
    try {
      render(
        <BattleSurface.Provider value={surface}>
          <VolleyReview
            state={{ ...state, units }}
            events={[
              reason === 'redacted'
                ? { ...shot, payload: { targetId: 'b', hit: true, roll: 7 } }
                : shot,
            ]}
            names={roster}
            isHiddenFromViewer={(id) => reason === 'hidden' && id === 'a'}
            weaponNames={{ ppc: 'PPC' }}
          />
        </BattleSurface.Provider>,
      );
      const summary = screen.getByTestId('shot-summary');
      expect(summary).toHaveAccessibleName(/^Unknown 1 of 1/);
      fireEvent.click(summary);
      expect(screen.getByRole('region')).not.toHaveTextContent(
        /Warhammer|WHM-6R/,
      );
      expect(lookup).not.toHaveBeenCalledWith('a');
      expect(readSide).not.toHaveBeenCalled();
      if (reason === 'redacted' || reason === 'hidden')
        expect(readName).not.toHaveBeenCalled();
    } finally {
      lookup.mockRestore();
    }
  },
);
