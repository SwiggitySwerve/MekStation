/**
 * What the battle screen draws again while animations play. A shot starts and
 * ends once each; neither may render the layout or the map. A move must.
 */
import { render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { useAnimationQueue } from '@/stores/useAnimationQueue';

import type { IGameEvent } from './addInteractiveCombatCoreUI.smoke.test-helpers';

import * as H from './addInteractiveCombatCoreUI.smoke.test-helpers';

const mockRenders = { layout: 0, map: 0 };

jest.mock('../GameplayLayout.render', () => {
  const React = jest.requireActual('react');
  const actual = jest.requireActual('../GameplayLayout.render');
  return {
    ...actual,
    GameplayLayoutView: (props: object) => {
      mockRenders.layout += 1;
      return React.createElement(actual.GameplayLayoutView, props);
    },
  };
});

jest.mock('../HexMapDisplay/HexMapDisplay.state', () => {
  const actual = jest.requireActual('../HexMapDisplay/HexMapDisplay.state');
  return {
    ...actual,
    useHexMapDisplayState: (props: object) => {
      mockRenders.map += 1;
      return actual.useHexMapDisplayState(props);
    },
  };
});

const opening = H.createWeaponPhaseSession(2);
const interactiveSession = H.createInteractiveSessionStub(opening);
const shared = {
  interactiveSession,
  selectedUnitId: 'unit-player-1',
  onUnitSelect: jest.fn(),
  onAction: jest.fn(),
  isPlayerTurn: true,
  unitWeapons: H.createDemoWeapons(),
  maxArmor: H.createDemoMaxArmor(),
  maxStructure: H.createDemoMaxStructure(),
  pilotNames: H.createDemoPilotNames(),
  heatSinks: H.createDemoHeatSinks(),
  unitSpas: H.createDemoUnitSpas(),
  playerSide: H.GameSide.Player,
};
const mapId = opening.id;
const path = [
  { q: 0, r: 0 },
  { q: 0, r: 1 },
];
const nextSequence =
  Math.max(...opening.events.map((event) => event.sequence)) + 1;

function shot(id: string, sequence: number): IGameEvent {
  return {
    id,
    gameId: mapId,
    sequence,
    timestamp: '2026-04-30T00:00:00.000Z',
    type: H.GameEventType.AttackResolved,
    turn: 1,
    phase: H.GamePhase.WeaponAttack,
    actorId: 'unit-player-1',
    payload: {
      attackerId: 'unit-player-1',
      targetId: 'unit-opponent-1',
      weaponId: 'medium-laser',
      roll: 8,
      toHitNumber: 7,
      hit: true,
    },
  } as IGameEvent;
}

function page(events: readonly IGameEvent[]) {
  return (
    <H.GameplayLayout
      {...shared}
      session={{ ...opening, events: [...opening.events, ...events] }}
    />
  );
}

/** The layout and map renders caused by one step. */
function rendersOf(step: () => void): { layout: number; map: number } {
  mockRenders.layout = 0;
  mockRenders.map = 0;
  H.act(step);
  return { ...mockRenders };
}

const queue = () => useAnimationQueue.getState();
const shotsDrawn = () =>
  H.screen.getByTestId('attack-effects-layer').querySelectorAll('g').length;
const NOTHING = { layout: 0, map: 0 };

describe('battle screen renders while animations play', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    H.act(() => queue().reset());
  });

  afterEach(() => {
    H.act(() => queue().reset());
    jest.useRealTimers();
  });

  it('draws a shot from start to end without rendering the layout or the map', () => {
    const { rerender } = render(page([]));
    const idle = shotsDrawn();
    // The new event itself renders the screen; the shot it starts must not.
    const quiet = {
      ...shot('quiet', nextSequence),
      type: H.GameEventType.PhaseChanged,
      payload: {},
    } as IGameEvent;
    const eventOnly = rendersOf(() => rerender(page([quiet])));
    const fired = shot('shot', nextSequence + 1);
    const eventAndShot = rendersOf(() => rerender(page([quiet, fired])));

    expect(queue().active.map((animation) => animation.kind)).toEqual([
      'effect',
    ]);
    expect(shotsDrawn()).toBeGreaterThan(idle);
    expect(eventAndShot).toEqual(eventOnly);

    const ending = rendersOf(() => jest.advanceTimersByTime(10_000));
    expect(queue().active).toEqual([]);
    expect(shotsDrawn()).toBe(idle);
    expect(ending).toEqual(NOTHING);
  });

  it('renders for a move, and not for the shots that play around it', () => {
    render(page([]));
    const move = (id: string) => ({
      id,
      mapId,
      unitId: 'unit-player-1',
      kind: 'movement' as const,
      path,
      mode: 'walk' as never,
    });
    const effect = { id: 'shot', mapId, kind: 'effect' as const };

    for (const step of [
      () => queue().enqueue(move('first')),
      () => queue().enqueue(move('waiting')),
    ]) {
      const renders = rendersOf(step);
      expect(renders.layout).toBeGreaterThan(0);
    }
    expect(queue().queue).toHaveLength(1);

    // A shot after a waiting move waits too.
    expect(rendersOf(() => queue().enqueue(effect))).toEqual(NOTHING);
    expect(queue().queue.map(({ id }) => id)).toEqual(['waiting', 'shot']);

    // The first move ends: the second and the shot start together.
    const handover = rendersOf(() => queue().complete('first'));
    expect(handover.layout).toBeGreaterThan(0);
    expect(handover.map).toBeGreaterThan(0);
    expect(queue().active.map(({ id }) => id)).toEqual(['waiting', 'shot']);

    expect(rendersOf(() => queue().complete('shot'))).toEqual(NOTHING);
    const end = rendersOf(() => queue().complete('waiting'));
    expect(end.layout).toBeGreaterThan(0);
    expect(end.map).toBeGreaterThan(0);
  });
});
