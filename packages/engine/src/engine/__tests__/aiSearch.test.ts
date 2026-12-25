/** A computer that sees nobody looks for the enemy, with what its side knows. */
import type { IGameSession, IHexCoordinate } from '@/types/gameplay';

import { KnowledgeTrail } from '@/lib/battle-session/fogView/knowledgeTrail';
import { GamePhase, GameSide, MovementType } from '@/types/gameplay';
import {
  advancePhase,
  declareMovement,
  lockMovement,
  rollInitiative,
} from '@/utils/gameplay/gameSession';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { viewerKnownSessionUnits } from '@/utils/gameplay/viewerVisibility';

import { followBattle, hexToSearch } from '../aiSearch';
import {
  advanceTo,
  battle,
  grid,
  MOVER,
  playLiveTurn,
  profiles,
  TARGET,
} from './computerTurnFixtures';

const search = (session: IGameSession, spared: readonly string[] = []) => {
  const battleSoFar = followBattle(session, session.currentState.units[MOVER]);
  return (
    battleSoFar &&
    hexToSearch(
      battleSoFar,
      session,
      grid,
      GameSide.Opponent,
      session.currentState.units[MOVER],
      new Set(spared),
    )
  );
};

const sees = (session: IGameSession, board = grid): boolean =>
  TARGET in viewerKnownSessionUnits(session, board, GameSide.Opponent);

const nextTurn = (session: IGameSession): IGameSession =>
  advancePhase(
    rollInitiative(
      advanceTo(session, GamePhase.Initiative),
      GameSide.Opponent,
      () => 6,
    ),
  );

/** Plays turns in which only the computer moves, until it sees the enemy. */
function searchedFor(target: IHexCoordinate, turns: number) {
  let session = battle(target, { fogOfWar: true, mover: { q: 0, r: -9 } });
  const by = profiles(1);
  const hexes: (IHexCoordinate | undefined)[] = [];
  for (let turn = 0; turn < turns && !sees(session); turn++) {
    hexes.push(search(session));
    session = lockMovement(playLiveTurn(session, by), TARGET);
    if (sees(session)) break;
    session = nextTurn(session);
  }
  return { session, hexes };
}

describe('hexToSearch', () => {
  it.each([
    ['the near corner', { q: 14, r: -14 }],
    ['the far corner', { q: -14, r: 14 }],
    ['the east', { q: 14, r: 0 }],
    ['the west', { q: -14, r: 0 }],
  ])('finds an enemy that waits in %s', (_, corner) => {
    expect(
      sees(battle(corner, { fogOfWar: true, mover: { q: 0, r: -9 } })),
    ).toBe(false);
    expect(sees(searchedFor(corner, 25).session)).toBe(true);
  });

  it('looks over a large map once, not at the same ground again', () => {
    const board = createHexGrid({ radius: 25 });
    const by = {
      ...profiles(1),
      movementByUnit: new Map([[MOVER, { walkMP: 4, runMP: 6, jumpMP: 0 }]]),
    };
    let session = battle(
      { q: 0, r: 25 },
      { fogOfWar: true, mover: { q: 0, r: -24 }, mapRadius: 25 },
    );
    let turns = 0;
    while (!sees(session, board) && turns++ < 45)
      session = nextTurn(
        lockMovement(playLiveTurn(session, by, board), TARGET),
      );
    expect(turns).toBeLessThan(45);
  });

  it('goes along the straight line from its start hex to the other side', () => {
    const start = { q: -2, r: -5 };
    const hex = search(
      battle({ q: 14, r: -14 }, { fogOfWar: true, mover: { q: 0, r: -14 } }),
    );
    // Ten hexes of it were in sight at the start.
    expect(hex && hexDistance(hex, start)).toBe(11);
    expect(hex && hexDistance(hex, { q: 2, r: 5 })).toBe(3);
  });

  describe('once an enemy it saw is out of sight', () => {
    const seenAt = { q: 0, r: -3 };
    const lostSight = (target: IHexCoordinate, turns = 0): IGameSession => {
      let session = advanceTo(
        battle(seenAt, { fogOfWar: true, mover: { q: 0, r: 4 } }),
        GamePhase.Movement,
      );
      expect(sees(session)).toBe(true);
      for (const [id, to] of [
        [MOVER, { q: 0, r: 14 }],
        [TARGET, target],
      ] as const) {
        const { position } = session.currentState.units[id];
        session = lockMovement(
          declareMovement(
            session,
            id,
            position,
            to,
            0,
            MovementType.Walk,
            1,
            1,
          ),
          id,
        );
      }
      for (let turn = 0; turn < turns; turn++) session = nextTurn(session);
      expect(sees(session)).toBe(false);
      return session;
    };
    const away = [
      { q: 14, r: -14 },
      { q: -14, r: 0 },
    ];

    it('goes to where it saw it, wherever it is now', () => {
      for (const hex of away) expect(search(lostSight(hex))).toEqual(seenAt);
    });

    it('does not go there for an enemy it spares', () => {
      const session = lostSight({ q: 14, r: -14 });
      expect(search(session, [TARGET])).not.toEqual(seenAt);
    });

    it('does not go back once its side has seen that nobody is there', () => {
      let session = lostSight({ q: 14, r: -14 });
      session = advanceTo(nextTurn(session), GamePhase.Movement);
      const { position } = session.currentState.units[MOVER];
      session = declareMovement(
        session,
        MOVER,
        position,
        { q: 0, r: 4 },
        0,
        MovementType.Walk,
        1,
        1,
      );
      expect(sees(session)).toBe(false);
      expect(search(session)).toBeDefined();
      expect(search(session)).not.toEqual(seenAt);
    });

    it('gives that up after some turns, and still does not know the place', () => {
      const [one, other] = away.map((hex) => search(lostSight(hex, 6)));
      expect(one).toBeDefined();
      expect(one).not.toEqual(seenAt);
      expect(one).toEqual(other);
    });
  });

  it('follows the battle while it sees an enemy, not all at once later', () => {
    const session = battle(
      { q: 0, r: -3 },
      { fogOfWar: true, mover: { q: 0, r: 4 } },
    );
    expect(sees(session)).toBe(true);
    const followed = jest.spyOn(KnowledgeTrail.prototype, 'after');
    playLiveTurn(session, profiles(1));
    expect(followed).toHaveBeenCalled();
    followed.mockRestore();
  });

  it('gives the same answer from a record that was loaded again', () => {
    const { session } = searchedFor({ q: 14, r: -14 }, 3);
    const loaded: IGameSession = JSON.parse(JSON.stringify(session));
    expect(search(session)).toBeDefined();
    expect(search(loaded)).toEqual(search(session));
  });

  it('is left out where nothing is hidden', () => {
    expect(search(battle({ q: 14, r: -14 }))).toBeUndefined();
  });
});
