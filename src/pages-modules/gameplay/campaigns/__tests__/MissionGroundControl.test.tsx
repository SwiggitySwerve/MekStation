import { fireEvent, render, screen } from '@testing-library/react';

import type { EncounterMission } from '@/types/scenario/BattleMission';

import { TerrainPreset } from '@/types/encounter';

import { MissionGroundControl } from '../MissionGroundControl';
import { missionMap, type MissionGround } from '../missionLaunchPage.helpers';
import { BOARD } from './lakesBoard.test-support';

function show(
  ground: MissionGround | null,
  playerUnits: number,
  mission?: EncounterMission,
  hidden?: string,
  atSite?: boolean,
) {
  return render(
    <MissionGroundControl
      ground={ground}
      own="Clear"
      map={missionMap(undefined, ground, playerUnits)}
      mission={mission}
      hidden={hidden}
      atSite={atSite}
      units={playerUnits}
      disabled={false}
      onChange={onChange}
    />,
  );
}

const onChange = jest.fn();

/** The mission's own map for two units. */
const MAP_RADIUS = missionMap(undefined, null, 2).radius;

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

  it('draws no other map for a site, whose map is made at launch', () => {
    const line = 'The map of this site is made when the mission launches.';
    const own = show(null, 2, undefined, undefined, true);
    expect(screen.getByText(line)).toBeInTheDocument();
    expect(screen.queryByText(/^Radius /)).toBeNull();
    own.unmount();
    show({ terrain: TerrainPreset.Rough }, 2, undefined, undefined, true);
    expect(screen.queryByText(line)).toBeNull();
    expect(screen.getByText(/^Radius /)).toBeInTheDocument();
  });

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
    [undefined, '5'],
    ['exact', '7'],
  ])('marks the start rows, hidden information %s', (hidden, row) => {
    show({ terrain: TerrainPreset.Rough }, 2, undefined, hidden);
    const marks = screen.getAllByTestId('start-mark-player');
    expect(new Set(marks.map((mark) => mark.dataset.row)).size).toBe(1);
    expect(marks[0]!.dataset.row).toBe(
      row === '7' ? String(MAP_RADIUS - 1) : row,
    );
    expect(screen.getByText('Player Start Row')).toBeInTheDocument();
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
