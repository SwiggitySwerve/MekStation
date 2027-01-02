/** Battle missions: what they record, who holds a point, what decides them. */
import type {
  IBattleMissionSetting,
  BattleMissionKind,
} from '@/types/scenario/BattleMission';

import { pilot } from '@/engine/__tests__/catalogBattle';
import {
  GamePhase,
  GameSide,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';
import { applyEvent } from '@/utils/gameplay/gameState';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { hexDistance, keyToCoord } from '@/utils/gameplay/hexMath';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import { CONVOY_TRUCK } from '../../convoy/convoy';
import { battleMissionOpening, missionExitHexes } from '../battleMission';
import { missionStanding } from '../battleMissionStanding';
import { battleGoal } from '../crippleVictory';
import { missionResult } from '../missionResult';
import { evaluateObjectiveOutcome } from '../objectiveEngine';
import { runObjectiveControlPass } from '../objectiveEvents';

const { Player, Opponent } = GameSide;
const FORCE = [Player, Player, Player, Opponent, Opponent, Opponent].map(
  (side, index) => pilot(`${side}-${index}`, side),
);

function opened(
  kind: BattleMissionKind,
  setting: Partial<IBattleMissionSetting> = {},
) {
  return createGameSession(
    {
      mapRadius: 8,
      turnLimit: 6,
      victoryConditions: ['destroy_all'],
      optionalRules: [],
    },
    FORCE,
    battleMissionOpening(
      { kind, attacker: 'player', ...setting },
      createHexGrid({ radius: 8 }),
      FORCE,
    ),
  );
}
type Session = Pick<ReturnType<typeof opened>, 'currentState'>;

/** One End Phase, folded from the events it records. */
function endPhase({ currentState }: Session): Session {
  const { events } = runObjectiveControlPass(
    'g',
    currentState,
    1,
    currentState.turn,
  );
  return { currentState: events.reduce(applyEvent, currentState) };
}

const withUnits = (
  session: Session,
  patches: Readonly<Record<string, Partial<IUnitGameState>>>,
  state: Partial<IGameState> = {},
): Session => ({
  currentState: {
    ...session.currentState,
    ...state,
    units: Object.fromEntries(
      Object.entries(session.currentState.units).map(([id, unit]) => [
        id,
        { ...unit, ...patches[id] },
      ]),
    ),
  },
});
const point = (session: Session, id: string) =>
  Object.values(session.currentState.objectives ?? {}).find(
    (marker) => marker.id === id,
  )!;
const at = (session: Session, id: string) => ({
  position: keyToCoord(point(session, id).hexKey),
});
const outcome = ({ currentState }: Session) =>
  evaluateObjectiveOutcome(currentState, 6);
const LAST = { turn: 7, phase: GamePhase.End } as const;

it.each([
  ['north', -19],
  ['south', 19],
] as const)('a way out %s is the end row of a long board', (edge, row) => {
  const exit = missionExitHexes(edge, RECTANGLE_SIZES.long);
  expect(exit).toHaveLength(22);
  expect(exit.every(({ r }) => r === row)).toBe(true);
});

describe('a base', () => {
  it('stands on the defending side and starts in its hands', () => {
    const base = point(opened('base'), 'base');
    expect(base).toMatchObject({
      owningSide: 'opponent',
      controlSide: 'opponent',
    });
    expect(keyToCoord(base.hexKey).r).toBeLessThan(0);
    const own = point(opened('base', { attacker: 'opponent' }), 'base');
    expect(keyToCoord(own.hexKey).r).toBeGreaterThan(0);
  });

  it('falls after two End Phases in the attacker’s hands', () => {
    let session: Session = opened('base');
    session = withUnits(session, { 'player-0': at(session, 'base') });
    session = endPhase(session);
    expect(outcome(session)).toBeNull();
    expect(missionStanding(session.currentState)).toBe('You Hold It 1/2');
    session = endPhase(session);
    expect(outcome(session)?.winningSide).toBe(Player);
  });

  it('belongs to nobody at equal numbers, which breaks the count', () => {
    let session: Session = opened('base');
    const here = at(session, 'base');
    session = endPhase(withUnits(session, { 'player-0': here }));
    session = endPhase(withUnits(session, { 'opponent-3': here }));
    expect(point(session, 'base')).toMatchObject({
      controlSide: 'neutral',
      holdProgress: 0,
    });
  });

  it.each<[string, Partial<IUnitGameState>]>([
    ['lies prone', { prone: true }],
    ['is shut down', { shutdown: true }],
    ['is crippled', { pilotWounds: 4 }],
    ['has left the map', { hasRetreated: true }],
  ])('is not held by a unit that %s', (_, patch) => {
    let session: Session = opened('base');
    session = endPhase(
      withUnits(session, { 'player-0': { ...at(session, 'base'), ...patch } }),
    );
    expect(point(session, 'base').controlSide).toBe('opponent');
  });

  it('goes to whoever holds it after the last turn', () => {
    expect(outcome(withUnits(opened('base'), {}, LAST))?.winningSide).toBe(
      Opponent,
    );
  });
});

describe('a breakthrough', () => {
  const through = { hasRetreated: true, retreatTargetEdge: 'north' as const };

  it('is won by two of three units over the far edge', () => {
    let session = withUnits(opened('breakthrough'), { 'player-0': through });
    expect(outcome(session)).toBeNull();
    expect(missionStanding(session.currentState)).toBe('1/2 Through');
    session = withUnits(session, { 'player-1': through });
    expect(outcome(session)?.winningSide).toBe(Player);
  });

  it('does not count another edge or a crippled unit', () => {
    const session = withUnits(opened('breakthrough'), {
      'player-0': { ...through, retreatTargetEdge: 'south' },
      'player-1': { ...through, pilotWounds: 4 },
    });
    // Only one unit is left, and it takes two.
    expect(outcome(session)?.winningSide).toBe(Opponent);
  });

  it('is won when nobody is left to stop it, and lost at the turn limit', () => {
    const open = opened('breakthrough');
    const dead = { destroyed: true };
    expect(
      outcome(
        withUnits(open, {
          'opponent-3': dead,
          'opponent-4': dead,
          'opponent-5': dead,
        }),
      )?.winningSide,
    ).toBe(Player);
    expect(outcome(withUnits(open, {}, LAST))?.winningSide).toBe(Opponent);
  });
});

it('a convoy counts its trucks alone', () => {
  let session: Session = opened('convoy', { convoy: ['player-0'] });
  expect(session.currentState.mission?.exit?.unitIds).toEqual(['player-0']);
  session = withUnits(session, { 'player-0': { destroyed: true } });
  expect(outcome(session)?.winningSide).toBe(Opponent);
  expect(
    missionResult(session.currentState.mission!, 'opponent').sentence,
  ).toBe('Defeat. Your convoy did not get through.');
});

describe('a convoy to interdict', () => {
  const TRUCKS = [0, 1, 2, 3].map((n) => `truck-${n}`);
  const units = [
    ...FORCE,
    ...TRUCKS.map((id) => ({ ...pilot(id, Opponent), unitRef: CONVOY_TRUCK })),
  ];
  const opened = () =>
    createGameSession(
      {
        mapRadius: 12,
        turnLimit: 0,
        victoryConditions: ['destroy_all'],
        optionalRules: [],
      },
      units,
      battleMissionOpening(
        { kind: 'convoy', attacker: 'opponent' },
        createHexGrid({ radius: 12 }),
        units,
      ),
    );
  const dead = { destroyed: true };
  const away = { hasRetreated: true, retreatTargetEdge: 'south' as const };

  it('asks the player for three of the four trucks, by their design', () => {
    const { currentState } = opened();
    expect(currentState.mission?.exit?.unitIds).toEqual(TRUCKS);
    expect(battleGoal(currentState, 0, 'player').detail).toBe(
      'Destroy 3 of 4 trucks before they escape over the south edge.',
    );
  });

  it('is won by the third truck destroyed', () => {
    let session = withUnits(opened(), { 'truck-0': dead, 'truck-1': dead });
    expect(outcome(session)).toBeNull();
    expect(missionStanding(session.currentState, 'player')).toBe(
      '2/3 Destroyed',
    );
    session = withUnits(session, { 'truck-2': dead });
    expect(outcome(session)?.winningSide).toBe(Player);
  });

  it('is lost with the second truck over the far edge, and only that edge', () => {
    const one = withUnits(opened(), { 'truck-0': away });
    expect(outcome(one)).toBeNull();
    expect(outcome(withUnits(one, { 'truck-1': away }))?.winningSide).toBe(
      Opponent,
    );
    // Trucks that flee another way have not brought anything through.
    const back = { ...away, retreatTargetEdge: 'north' as const };
    expect(
      outcome(
        withUnits(opened(), {
          'truck-0': back,
          'truck-1': back,
          'truck-2': back,
        }),
      )?.winningSide,
    ).toBe(Player);
  });
});

describe('control points', () => {
  it('pay 1 for an own and an enemy point and 2 for all four', () => {
    let session: Session = opened('control_points');
    session = withUnits(session, {
      'player-0': at(session, 'player-point-1'),
      'player-1': at(session, 'opponent-point-1'),
    });
    session = endPhase(session);
    expect(session.currentState.victoryPoints).toEqual({
      player: 1,
      opponent: 0,
    });
    session = withUnits(session, {
      'player-0': at(session, 'player-point-2'),
      'player-1': at(session, 'opponent-point-2'),
    });
    // The first two stay in hand with nobody at them.
    session = endPhase(session);
    expect(session.currentState.victoryPoints?.player).toBe(3);
    expect(missionStanding(session.currentState)).toBe('You 3 · Enemy 0');
    expect(outcome(session)).toBeNull();
    expect(outcome(withUnits(session, {}, LAST))?.winningSide).toBe(Player);
  });

  it('are a draw at a level tally, unless one side is all that is left', () => {
    const session = opened('control_points');
    expect(outcome(withUnits(session, {}, LAST))?.winningSide).toBe('draw');
    const gone = { destroyed: true };
    const last = withUnits(session, {
      'player-0': gone,
      'player-1': gone,
      'player-2': gone,
    });
    // Undecided here: elimination names the side still standing.
    expect(outcome(last)).toBeNull();
  });

  it.each([
    ['Long', RECTANGLE_SIZES.long, 10, 6],
    ['Wide', RECTANGLE_SIZES.wide, 5, 10],
  ])('are spread over the whole of %s', (_, size, row, across) => {
    const { objectives = {} } = battleMissionOpening(
      { kind: 'control_points', attacker: 'player' },
      createHexGrid(size),
      FORCE,
    );
    const points = Object.keys(objectives).map(keyToCoord);
    expect(points.map(({ r }) => r)).toEqual([row, row, -row, -row]);
    // Half of the way from the middle to the sides, to the nearest hex.
    points.forEach(({ q, r }, index) => {
      const east = (q + r / 2) * (index % 2 === 0 ? -1 : 1);
      expect(Math.abs(east - across)).toBeLessThanOrEqual(0.5);
    });
  });

  it('stand apart, two on each side', () => {
    const markers = Object.values(
      opened('control_points').currentState.objectives ?? {},
    );
    expect(markers).toHaveLength(4);
    for (const a of markers)
      for (const b of markers)
        if (a !== b)
          expect(
            hexDistance(keyToCoord(a.hexKey), keyToCoord(b.hexKey)),
          ).toBeGreaterThan(2);
  });
});

it('names the goal from the side that reads it', () => {
  const { currentState } = opened('base');
  expect(battleGoal(currentState, 6, 'player')).toMatchObject({
    label: 'Take the Base · 6\u00a0Turns',
    detail: expect.stringContaining('After turn 6 whoever holds the base wins'),
  });
  expect(battleGoal(currentState, 6, 'opponent').label).toContain(
    'Hold the Base',
  );
});
