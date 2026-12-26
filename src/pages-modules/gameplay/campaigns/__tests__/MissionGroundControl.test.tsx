import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import type { EncounterMission } from '@/types/scenario/BattleMission';

import { TerrainPreset, type IImportedBoard } from '@/types/encounter';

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

function show(
  ground: MissionGround | null,
  playerUnits: number,
  mission?: EncounterMission,
) {
  return render(
    <MissionGroundControl
      ground={ground}
      own="Clear"
      map={missionMap(undefined, ground, playerUnits)}
      mission={mission}
      playerUnits={playerUnits}
      disabled={false}
      onChange={onChange}
    />,
  );
}

const onChange = jest.fn();

describe('MissionGroundControl', () => {
  it("draws the map of the battle: the mission's own size, or the board", () => {
    const own = show(null, 12);
    expect(screen.getByText(/^Radius 10 /)).toBeInTheDocument();
    own.unmount();
    show({ board: BOARD }, 12);
    expect(screen.getByText(/^Radius 5 /)).toBeInTheDocument();
  });

  it.each([null, { terrain: TerrainPreset.HeavyWoods }, { board: BOARD }])(
    'draws the road of a convoy on any ground',
    (ground) => {
      const own = show(ground, 2);
      expect(screen.queryByText('Road')).toBeNull();
      own.unmount();
      show(ground, 2, { kind: 'convoy', attacker: 'player' });
      expect(screen.getByText('Road')).toBeInTheDocument();
    },
  );

  it("keeps the terrain, the mission's own too, when it draws another map", () => {
    show({ terrain: TerrainPreset.Rough }, 2);
    fireEvent.click(screen.getByText('New Map'));
    const [ground] = onChange.mock.lastCall;
    expect(ground).toEqual({
      terrain: TerrainPreset.Rough,
      mapNumber: expect.any(Number),
    });
    expect(missionMap(undefined, ground)).toMatchObject(ground);
  });

  it.each([
    [3, false],
    [4, true],
  ])('with %s units on a small board, warns: %s', (units, warns) => {
    show({ board: BOARD }, units);
    expect(screen.queryAllByText(/^This board is small for/)).toHaveLength(
      warns ? 1 : 0,
    );
  });
});
