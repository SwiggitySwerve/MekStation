import { render, screen } from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom';
import type { ReplayHexMapState } from '@/hooks/replay';
import type { IGameEvent, IUnitToken } from '@/types/gameplay';

import { BattleViewer } from '@/components/gameplay/battleSidesContext';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  TokenUnitType,
} from '@/types/gameplay';

import type { ReplayProjection } from '../GameReplayPage.types';

import { ReplayVisualization } from '../GameReplayPage.visualization';

// Keep the real AttackEffectsLayer so leaked future attack events actually mount
// effect DOM nodes before the replay cursor reaches them.
jest.mock('@/components/gameplay/HexMapDisplay/HexMapDisplay', () => {
  const { AttackEffectsLayer } = jest.requireActual<
    typeof import('@/components/gameplay/effects/AttackEffectsLayer')
  >('@/components/gameplay/effects/AttackEffectsLayer');
  const { DamagePlayheadContext } = jest.requireActual<
    typeof import('@/components/gameplay/DamageFloater')
  >('@/components/gameplay/DamageFloater');
  return {
    HexMapDisplay: (
      props: React.ComponentProps<
        typeof import('@/components/gameplay/HexMapDisplay/HexMapDisplay').HexMapDisplay
      >,
    ) => (
      <svg
        data-testid="hex-map-display-mock"
        data-friendly={props.friendlySide}
        data-size={JSON.stringify(props.size)}
      >
        <DamagePlayheadContext.Consumer>
          {(playhead) => <desc>{playhead}</desc>}
        </DamagePlayheadContext.Consumer>
        <AttackEffectsLayer
          events={props.events ?? []}
          tokens={props.tokens}
          mapId={props.mapId ?? 'replay'}
        />
      </svg>
    ),
  };
});

const TOKENS: readonly IUnitToken[] = [
  {
    unitId: 'player-1',
    name: 'Atlas AS7-D',
    unitType: TokenUnitType.Mech,
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isProne: false,
    isDestroyed: false,
    designation: 'AS7-D',
    isSelected: false,
    isValidTarget: false,
  },
  {
    unitId: 'opponent-1',
    name: 'Stalker STK-3F',
    unitType: TokenUnitType.Mech,
    side: GameSide.Opponent,
    position: { q: 2, r: 0 },
    facing: Facing.South,
    isProne: false,
    isDestroyed: false,
    designation: 'STK-3F',
    isSelected: false,
    isValidTarget: false,
  },
];

const HEX_MAP_STATE: ReplayHexMapState = {
  tokens: TOKENS,
  hexTerrain: [],
  mapRadius: 9,
};

function makeReplayProjection(
  currentSequence: number,
  currentIndex: number,
  totalEvents: number,
): ReplayProjection {
  return {
    playbackState: 'stopped',
    speed: 1,
    currentSequence,
    currentIndex,
    totalEvents,
    progress: totalEvents > 1 ? currentIndex / (totalEvents - 1) : 0,
    markers: [],
    play: jest.fn(),
    pause: jest.fn(),
    stop: jest.fn(),
    stepForward: jest.fn(),
    stepBackward: jest.fn(),
    jumpToIndex: jest.fn(),
    setSpeed: jest.fn(),
    seek: jest.fn(),
  };
}

function makeAttackEvent(id: string, sequence: number): IGameEvent {
  return {
    id,
    gameId: 'replay-viz-cursor',
    sequence,
    timestamp: '2026-12-13T00:00:00.000Z',
    type: GameEventType.AttackResolved,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    side: GameSide.Player,
    payload: {
      attackerId: 'player-1',
      targetId: 'opponent-1',
      weaponId: 'medium-laser',
      roll: 8,
      toHitNumber: 7,
      hit: true,
    },
  };
}

const GAPPED_EVENTS: readonly IGameEvent[] = [
  {
    id: 'created-0',
    gameId: 'replay-viz-cursor',
    sequence: 0,
    timestamp: '2026-12-13T00:00:00.000Z',
    type: GameEventType.GameCreated,
    turn: 0,
    phase: GamePhase.Initiative,
    payload: {
      config: {
        mapRadius: 9,
        turnLimit: 10,
        victoryConditions: ['destruction'],
        optionalRules: [],
      },
      units: [],
    },
  },
  makeAttackEvent('attack-1', 1),
  makeAttackEvent('attack-25', 25),
];

it.each([
  ['a long map', { mapHalfWidth: 11 }, { radius: 19, halfWidth: 11 }],
  ['a hexagon', {}, { radius: 19 }],
])('draws the whole of %s', (_name, more, size) => {
  render(
    <ReplayVisualization
      hexMapState={{ ...HEX_MAP_STATE, mapRadius: 19, ...more }}
      replay={makeReplayProjection(0, 0, GAPPED_EVENTS.length)}
      events={GAPPED_EVENTS}
    />,
  );
  expect(
    JSON.parse(screen.getByTestId('hex-map-display-mock').dataset.size!),
  ).toEqual(size);
});

describe('ReplayVisualization — cursor-scoped attack effects', () => {
  it('does not leak future attack effects at sequence 0, reveals them at cursor across gaps, and clears them on rewind', () => {
    const { rerender } = render(
      <ReplayVisualization
        hexMapState={HEX_MAP_STATE}
        replay={makeReplayProjection(0, 0, GAPPED_EVENTS.length)}
        events={GAPPED_EVENTS}
      />,
    );

    // At sequence 0 (stopped before combat), neither future attack may render.
    expect(screen.queryByTestId('attack-effect-event-attack-1')).toBeNull();
    expect(screen.queryByTestId('attack-effect-event-attack-25')).toBeNull();

    // Advance to sequence 1: first attack renders, later gapped attack stays hidden.
    rerender(
      <ReplayVisualization
        hexMapState={HEX_MAP_STATE}
        replay={makeReplayProjection(1, 1, GAPPED_EVENTS.length)}
        events={GAPPED_EVENTS}
      />,
    );
    expect(
      screen.getByTestId('attack-effect-event-attack-1'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('attack-effect-event-attack-25')).toBeNull();

    // Cursor inside a sequence gap (10 between 1 and 25): still only attack-1.
    rerender(
      <ReplayVisualization
        hexMapState={HEX_MAP_STATE}
        replay={makeReplayProjection(10, 1, GAPPED_EVENTS.length)}
        events={GAPPED_EVENTS}
      />,
    );
    expect(
      screen.getByTestId('attack-effect-event-attack-1'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('attack-effect-event-attack-25')).toBeNull();

    // Advance to sequence 25: both attacks visible.
    rerender(
      <ReplayVisualization
        hexMapState={HEX_MAP_STATE}
        replay={makeReplayProjection(25, 2, GAPPED_EVENTS.length)}
        events={GAPPED_EVENTS}
      />,
    );
    expect(
      screen.getByTestId('attack-effect-event-attack-1'),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('attack-effect-event-attack-25'),
    ).toBeInTheDocument();

    // Rewind to sequence 1: attack-25 clears, attack-1 remains.
    rerender(
      <ReplayVisualization
        hexMapState={HEX_MAP_STATE}
        replay={makeReplayProjection(1, 1, GAPPED_EVENTS.length)}
        events={GAPPED_EVENTS}
      />,
    );
    expect(
      screen.getByTestId('attack-effect-event-attack-1'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('attack-effect-event-attack-25')).toBeNull();

    // Rewind back to real sequence 0: both effects clear.
    rerender(
      <ReplayVisualization
        hexMapState={HEX_MAP_STATE}
        replay={makeReplayProjection(0, 0, GAPPED_EVENTS.length)}
        events={GAPPED_EVENTS}
      />,
    );
    expect(screen.queryByTestId('attack-effect-event-attack-1')).toBeNull();
    expect(screen.queryByTestId('attack-effect-event-attack-25')).toBeNull();
  });

  it('includes a real sequence-0 attack event when cursor is at sequence 0', () => {
    const seqZeroEvents: readonly IGameEvent[] = [
      makeAttackEvent('attack-0', 0),
      makeAttackEvent('attack-5', 5),
    ];

    render(
      <ReplayVisualization
        hexMapState={HEX_MAP_STATE}
        replay={makeReplayProjection(0, 0, seqZeroEvents.length)}
        events={seqZeroEvents}
      />,
    );

    expect(
      screen.getByTestId('attack-effect-event-attack-0'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('attack-effect-event-attack-5')).toBeNull();
  });
});

it('tells the map which event is at the playhead, so only its damage floats', () => {
  const at = (sequence: number, index: number) => (
    <ReplayVisualization
      hexMapState={HEX_MAP_STATE}
      replay={makeReplayProjection(sequence, index, GAPPED_EVENTS.length)}
      events={GAPPED_EVENTS}
    />
  );
  const { container, rerender } = render(at(25, 2));
  const playhead = () => container.querySelector('desc')?.textContent;
  expect(playhead()).toBe('attack-25');
  rerender(at(1, 1));
  expect(playhead()).toBe('attack-1');
});

it('uses the known seat for objective colours on the replay map only when present', () => {
  const map = (
    <ReplayVisualization
      hexMapState={HEX_MAP_STATE}
      replay={makeReplayProjection(0, 0, GAPPED_EVENTS.length)}
      events={GAPPED_EVENTS}
    />
  );
  const { rerender } = render(
    <BattleViewer.Provider value={GameSide.Opponent}>
      {map}
    </BattleViewer.Provider>,
  );
  expect(screen.getByTestId('hex-map-display-mock')).toHaveAttribute(
    'data-friendly',
    GameSide.Opponent,
  );
  rerender(map);
  expect(screen.getByTestId('hex-map-display-mock')).not.toHaveAttribute(
    'data-friendly',
  );
});
