/**
 * A map that closes or turns to another battle takes its animations with it.
 * One left behind has no token to end it and would hold every later phase.
 */
import type { InteractiveSession } from '@/engine/GameEngine';
import type { IGameSession } from '@/types/gameplay';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameStatus } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import {
  GamePhase,
  HexMapDisplay,
  MovementType,
  act,
  makeToken,
  render,
  resetAnimationQueueAroundEach,
  useAnimationQueue,
} from './HexMapDisplay.movementAnimation.test-helpers';

const path = [
  { q: 0, r: 0 },
  { q: 1, r: 0 },
];
const tokens = [
  makeToken({ unitId: 'first', position: path[1] }),
  makeToken({ unitId: 'second', position: path[1] }),
];
const board = (mapId: string) => (
  <HexMapDisplay
    mapId={mapId}
    size={hexagonOf(2)}
    tokens={tokens}
    selectedHex={null}
  />
);

/** Two of the player's moves share a hex, so the second waits its turn. */
function moveBoth(mapId: string): void {
  act(() => {
    for (const unitId of ['first', 'second'])
      useAnimationQueue.getState().enqueue({
        id: `${mapId}-${unitId}`,
        mapId,
        unitId,
        kind: 'movement',
        path,
        mode: MovementType.Walk,
      });
  });
  expect(playing()).toEqual([[`${mapId}-first`], [`${mapId}-second`]]);
}

const playing = () => {
  const { active, queue } = useAnimationQueue.getState();
  return [active, queue].map((list) => list.map(({ id }) => id));
};

/** On the board, a battle in Heat, which anyone may end. */
function openBattle(id: string): jest.Mock {
  const advancePhase = jest.fn();
  const session = {
    id,
    units: [],
    events: [],
    currentState: {
      gameId: id,
      status: GameStatus.Active,
      turn: 1,
      phase: GamePhase.Heat,
      units: {},
    },
  } as unknown as IGameSession;
  useGameplayStore.setState({
    session,
    interactiveSession: {
      advancePhase,
      getSession: () => session,
      isGameOver: () => false,
    } as unknown as InteractiveSession,
  });
  return advancePhase;
}

const pressEndPhase = () =>
  act(() => useGameplayStore.getState().advanceInteractivePhase());

describe('the animations of a map that goes away', () => {
  resetAnimationQueueAroundEach();
  afterEach(() => useGameplayStore.getState().reset());

  it('do not hold the next battle once the map has closed', () => {
    const { unmount } = render(board('battle-1'));
    moveBoth('battle-1');
    act(() => unmount());
    expect(playing()).toEqual([[], []]);

    const advance = openBattle('battle-2');
    pressEndPhase();
    expect(advance).toHaveBeenCalledTimes(1);
  });

  it('do not hold the next battle when the same map turns to it', () => {
    const { rerender, unmount } = render(board('battle-1'));
    moveBoth('battle-1');
    rerender(board('battle-2'));

    const advance = openBattle('battle-2');
    pressEndPhase();
    expect(advance).toHaveBeenCalledTimes(1);
    act(() => unmount());
  });

  it('let a press that waited for them end its phase, once', () => {
    const advance = openBattle('battle-1');
    const { unmount } = render(board('battle-1'));
    moveBoth('battle-1');
    pressEndPhase();
    expect(advance).not.toHaveBeenCalled();
    act(() => unmount());
    expect(advance).toHaveBeenCalledTimes(1);
  });

  it('drop a press whose battle has left the board', () => {
    const left = openBattle('battle-1');
    const { rerender, unmount } = render(board('battle-1'));
    moveBoth('battle-1');
    pressEndPhase();
    const next = openBattle('battle-2');
    rerender(board('battle-2'));
    expect(playing()).toEqual([[], []]);
    act(() => unmount());
    expect(left).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it('go alone: another map keeps its own, and a new drawing ends none', () => {
    const { rerender, unmount } = render(board('battle-1'));
    moveBoth('battle-1');
    rerender(board('battle-1'));
    expect(playing()).toEqual([['battle-1-first'], ['battle-1-second']]);

    act(() => {
      useAnimationQueue
        .getState()
        .enqueue({ id: 'other', mapId: 'battle-2', unitId: 'first', path });
    });
    act(() => unmount());
    expect(playing()).toEqual([['other'], []]);
  });
});
