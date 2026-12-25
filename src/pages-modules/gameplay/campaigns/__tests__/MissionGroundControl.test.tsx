import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import type { IImportedBoard } from '@/types/encounter';

import { MissionGroundControl } from '../MissionGroundControl';
import { missionMap, type MissionGround } from '../missionLaunchPage.helpers';

const BOARD: IImportedBoard = {
  name: 'Lakes',
  radius: 5,
  width: 11,
  height: 11,
  hexesOutside: 0,
  hexes: [],
  leftOut: [],
  simplified: [],
};

function show(ground: MissionGround | null, playerUnits: number) {
  return render(
    <MissionGroundControl
      ground={ground}
      own="Clear"
      map={missionMap(undefined, ground, playerUnits)}
      playerUnits={playerUnits}
      disabled={false}
      onChange={jest.fn()}
    />,
  );
}

describe('MissionGroundControl', () => {
  it("draws the map of the battle: the mission's own size, or the board", () => {
    const own = show(null, 12);
    expect(screen.getByText(/^Radius 9 /)).toBeInTheDocument();
    own.unmount();
    show({ board: BOARD }, 12);
    expect(screen.getByText(/^Radius 5 /)).toBeInTheDocument();
  });

  it.each([
    [4, false],
    [5, true],
  ])('with %s units on a small board, warns: %s', (units, warns) => {
    show({ board: BOARD }, units);
    expect(screen.queryAllByText(/^This board is small for/)).toHaveLength(
      warns ? 1 : 0,
    );
  });
});
