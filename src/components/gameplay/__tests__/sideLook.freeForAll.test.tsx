/**
 * How a free-for-all reads on the battle screens: side names and colours,
 * the initiative line and one morale row per side. A battle of two keeps its
 * words and colours.
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import {
  GameEventType,
  GameSide,
  type IGameEvent,
  type IInitiativeRolledPayload,
} from '@/types/gameplay';

import { replayLog } from '../battleLog/replayLogRows';
import { formatEvent } from '../EventLogDisplay.formatters';
import { MoraleIndicator } from '../MoraleIndicator';
import { sideName } from '../sideLook';
import { railForces } from '../TacticalTurnRail/TacticalTurnRail.forces';
import { tokenSideBodyColor } from '../UnitToken/tokenVisuals';

const TWO = [GameSide.Player, GameSide.Opponent];
const THREE = [...TWO, GameSide.Third];

function event(
  sequence: number,
  type: GameEventType,
  payload: object,
): IGameEvent {
  return { id: `e${sequence}`, sequence, turn: 1, type, payload } as IGameEvent;
}

const ROLLED = event(1, GameEventType.InitiativeRolled, {
  winner: GameSide.Opponent,
  playerRoll: 6,
  opponentRoll: 9,
  movesFirst: GameSide.Third,
  sideRolls: [
    { side: GameSide.Player, rolls: [6], modifier: 0 },
    { side: GameSide.Opponent, rolls: [8], modifier: 1 },
    { side: GameSide.Third, rolls: [4], modifier: 0 },
  ],
});
const ORDERED = event(2, GameEventType.InitiativeOrderSet, {
  winner: GameSide.Opponent,
  firstMover: GameSide.Third,
  secondMover: GameSide.Player,
  order: [GameSide.Third, GameSide.Player, GameSide.Opponent],
});

describe('free-for-all side looks', () => {
  it('names every side by seat only once there are more than two', () => {
    expect(TWO.map((side) => sideName(side, TWO))).toEqual([
      'Player',
      'Opponent',
    ]);
    expect(THREE.map((side) => sideName(side, THREE))).toEqual([
      'Alpha',
      'Bravo',
      'Charlie',
    ]);
  });

  it('paints a third side in its own colour', () => {
    const colors = THREE.map((side) => tokenSideBodyColor(side, false));
    expect(colors[2]).toBe('#a855f7');
    expect(new Set(colors).size).toBe(3);
  });

  it('reads the initiative totals in acting order in the battle log', () => {
    const [turn] = replayLog([ROLLED, ORDERED]);
    expect(turn.rows[0]).toMatchObject({
      text: 'Initiative · Charlie 4 · Alpha 6 · Bravo 9',
      result: 'Charlie first',
    });
    expect(
      formatEvent(ROLLED, {}, {}, { order: [GameSide.Third, ...TWO] }).text,
    ).toBe('Initiative · Charlie 4 · Alpha 6 · Bravo 9. Bravo wins.');
  });

  it('reads the bare roll of a side that hides its modifier', () => {
    const { sideRolls } = ROLLED.payload as IInitiativeRolledPayload;
    const hidden = event(1, GameEventType.InitiativeRolled, {
      ...ROLLED.payload,
      sideRolls: sideRolls!.map(({ side, rolls }) => ({ side, rolls })),
    });
    expect(replayLog([hidden, ORDERED])[0]!.rows[0]!.text).toBe(
      'Initiative · Charlie 4 · Alpha 6 · Bravo 8',
    );
  });

  it('shows one morale row per side, steady where none is recorded', () => {
    const forces = railForces(THREE, GameSide.Opponent, true);
    render(
      <MoraleIndicator
        battleMorale={{
          [GameSide.Player]: 'SHAKEN',
          [GameSide.Opponent]: 'STEADY',
        }}
        sideOrder={forces.map((force) => force.side)}
        sideLabels={Object.fromEntries(
          forces.map((force) => [force.side, force.name]),
        )}
      />,
    );
    expect(
      screen.getAllByTestId(/^morale-row-/).map((row) => row.textContent),
    ).toEqual(['BravoSteady', 'AlphaShaken', 'CharlieSteady']);
  });
});
