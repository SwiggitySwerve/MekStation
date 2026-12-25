/**
 * Which hexes the replay map redraws for one step. A hex is redrawn when the
 * map hands its memoized `HexCell` a new prop, so the count here is the count
 * of cells with new props.
 */
import { act, render } from '@testing-library/react';

import type { IGameEvent, IGameUnit } from '@/types/gameplay';

import {
  useHexMapStateFromEvents,
  useSharedReplayPlayer,
} from '@/hooks/replay';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';

import { ReplayVisualization } from '../GameReplayPage.visualization';

const mockDrawn: string[] = [];

jest.mock('@/components/gameplay/HexMapDisplay/HexCell', () => {
  const React = jest.requireActual('react');
  const actual = jest.requireActual(
    '@/components/gameplay/HexMapDisplay/HexCell',
  );
  return {
    ...actual,
    HexCell: React.memo(function CountedHexCell(props: {
      hex: { q: number; r: number };
    }) {
      mockDrawn.push(`${props.hex.q},${props.hex.r}`);
      return React.createElement(actual.HexCell, props);
    }),
  };
});

const unit = (id: string, side: GameSide): IGameUnit => ({
  id,
  name: id,
  side,
  unitRef: 'atlas-as7-d',
  pilotRef: 'pilot',
  gunnery: 4,
  piloting: 5,
});

const PAYLOADS: readonly (readonly [GameEventType, object])[] = [
  [
    GameEventType.GameCreated,
    {
      config: {
        mapRadius: 5,
        turnLimit: 0,
        victoryConditions: ['destruction'],
        optionalRules: [],
      },
      units: [
        unit('player-1', GameSide.Player),
        unit('opponent-1', GameSide.Opponent),
      ],
      hexTerrain: [
        {
          coordinate: { q: 1, r: 1 },
          elevation: 0,
          features: [{ type: 'light_woods', level: 1 }],
        },
      ],
    },
  ],
  [GameEventType.HeatGenerated, { unitId: 'player-1', newTotal: 4 }],
  [
    GameEventType.MovementDeclared,
    {
      unitId: 'player-1',
      from: { q: -2, r: 5 },
      to: { q: -2, r: 4 },
      facing: 0,
      movementType: 'walk',
      mpUsed: 1,
      heatGenerated: 1,
    },
  ],
  [GameEventType.PilotHit, { unitId: 'opponent-1', totalWounds: 1 }],
  [GameEventType.TerrainChanged, { hex: { q: 1, r: 1 }, terrain: 'rough' }],
  [GameEventType.HeatDissipated, { unitId: 'player-1', newTotal: 0 }],
];
const events = PAYLOADS.map(([type, payload], sequence) => ({
  id: `event-${sequence}`,
  gameId: 'game',
  sequence,
  timestamp: '2026-12-24T00:00:00.000Z',
  turn: 1,
  phase: GamePhase.Movement,
  type,
  payload,
})) as unknown as readonly IGameEvent[];

let replay: ReturnType<typeof useSharedReplayPlayer>;

function Replay(): React.ReactElement {
  replay = useSharedReplayPlayer({ gameId: 'game', events });
  const hexMapState = useHexMapStateFromEvents(events, replay.currentSequence);
  return (
    <ReplayVisualization
      replay={replay}
      hexMapState={hexMapState}
      events={events}
    />
  );
}

/** The hexes a step redraws, and the terrain then shown on the changed hex. */
function step(move: () => void, container: HTMLElement) {
  mockDrawn.length = 0;
  act(move);
  return {
    drawn: new Set(mockDrawn).size,
    terrain: container
      .querySelector('[data-testid="hex-1-1"] [data-terrain]')
      ?.getAttribute('data-terrain'),
  };
}

it('redraws the hexes of a replay only when a step changes the terrain', () => {
  const { container } = render(<Replay />);
  const woods = { drawn: 0, terrain: 'light_woods' };
  const forward = () => replay.stepForward();
  const back = () => replay.stepBackward();

  expect(step(forward, container)).toEqual(woods);
  expect(step(back, container)).toEqual(woods);
  expect(step(() => replay.jumpToIndex(3), container)).toMatchObject({
    terrain: 'light_woods',
  });

  const changed = step(forward, container);
  expect(changed.terrain).toBe('rough');
  expect(changed.drawn).toBeGreaterThan(0);
  expect(step(forward, container)).toEqual({ drawn: 0, terrain: 'rough' });
  expect(step(() => replay.seek(0.6), container).terrain).toBe('light_woods');
});
