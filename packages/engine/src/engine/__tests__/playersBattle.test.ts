/** Against the computer the page gets the player's view, never the battle. */
import type { InteractiveSession } from '@/engine/InteractiveSession';

import {
  fogBattle,
  GRID,
  hiddenBattle,
} from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { GamePhase, GameSide, GameStatus } from '@/types/gameplay';
import { canAdvancePhase } from '@/utils/gameplay/gameSessionCore';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { GameEngine } from '../GameEngine';
import { playersBattle } from '../playersBattle';

const REDS = ['red-1', 'red-2'];

/** Everything the screens can read of a battle. */
const readable = (battle: InteractiveSession): string =>
  JSON.stringify([
    battle.getSession(),
    battle.getState(),
    battle.getActiveUnitId(),
  ]);

/** One step as the page takes it, from what the player may read alone. */
function step(shown: InteractiveSession): void {
  const session = shown.getSession();
  const winner = pendingInitiativeWinner(session);
  const { fogView } = session.currentState;
  if (winner) shown.advancePhase(winner);
  else if (fogView?.activeSide) {
    expect(canAdvancePhase(session)).toBe(false);
    shown.runAITurn(fogView.activeSide);
  } else shown.advancePhase();
}

/** Plays to the end and looks at the battle after each step. */
function play(
  battle: InteractiveSession,
  look: (shown: InteractiveSession) => void,
): InteractiveSession {
  const shown = playersBattle(battle);
  for (let steps = 0; steps < 2000 && !battle.isGameOver(); steps++) {
    look(shown);
    step(shown);
  }
  expect(battle.isGameOver()).toBe(true);
  return shown;
}

describe('playersBattle', () => {
  it('never names a unit the player has not found, and plays on past it', () => {
    let unseenTurns = 0;
    let found = 0;
    const battle = hiddenBattle();
    play(battle, (shown) => {
      const { fogView, units } = shown.getState();
      const unknown = REDS.filter((id) => !fogView?.contacts[id]);
      const text = readable(shown);
      for (const id of unknown) {
        expect(text).not.toContain(id);
        expect(shown.getUnitWeapons(id)).toEqual([]);
        expect(shown.hasUnitWeaponRoster(id)).toBe(false);
        expect(shown.getUnitTonnage(id)).toBeUndefined();
        expect(shown.getMovementCapability(id)).toBeNull();
        expect(units[id]).toBeUndefined();
      }
      if (
        fogView?.activeSide === GameSide.Opponent &&
        fogView.activeUnitId === null
      )
        unseenTurns++;
      found = Math.max(found, REDS.length - unknown.length);
    });
    expect(unseenTurns).toBeGreaterThan(2);
    expect(found).toBe(2);
  });

  it('says no more of a unit than the player knows of it', () => {
    let looked = 0;
    play(hiddenBattle('contact'), (shown) => {
      const text = readable(shown);
      for (const id of REDS) {
        if (shown.getState().fogView?.contacts[id]) looked++;
        expect(text).not.toContain(`Design of ${id}`);
        expect(text).not.toContain(`Pilot of ${id}`);
        expect(text).not.toContain(`ref-${id}`);
        expect(text).not.toContain(`${id}-laser`);
        expect(shown.getUnitWeapons(id)).toEqual([]);
        expect(shown.getUnitTonnage(id)).toBeUndefined();
      }
    });
    expect(looked).toBeGreaterThan(5);
  });

  it('gives the own units whole, and an enemy in sight once known exactly', () => {
    const battle = hiddenBattle();
    let exact = 0;
    play(battle, (shown) => {
      expect(shown.getUnitWeapons('blue-1')).toBe(
        battle.getUnitWeapons('blue-1'),
      );
      expect(shown.getMovementCapability('blue-1')).toBe(
        battle.getMovementCapability('blue-1'),
      );
      for (const id of REDS) {
        const contact = shown.getState().fogView?.contacts[id];
        const known = contact?.seen === true && contact.detail === 'exact';
        if (known) exact++;
        expect(shown.getUnitWeapons(id)).toEqual(
          known ? battle.getUnitWeapons(id) : [],
        );
      }
    });
    expect(exact).toBeGreaterThan(0);
  });

  it('opens the whole battle once it is over', () => {
    const battle = hiddenBattle();
    const shown = play(battle, () => {});
    expect(shown.getSession()).toBe(battle.getSession());
    expect(shown.getState().status).toBe(GameStatus.Completed);
    expect(shown.getGrid()).toBe(battle.getGrid());
  });

  it('gives a new object when the battle goes on, and only then', () => {
    const battle = hiddenBattle();
    const shown = playersBattle(battle);
    const before = shown.getSession();
    expect(shown.getSession()).toBe(before);
    battle.advancePhase();
    expect(shown.getSession()).not.toBe(before);
    expect(shown.getState().phase).toBe(battle.getState().phase);
    expect(shown.getState().phase).toBe(GamePhase.Initiative);
  });

  it('keeps the same board while the ground stays as it is', () => {
    const battle = hiddenBattle();
    const shown = playersBattle(battle);
    const board = shown.getGrid();
    battle.advancePhase();
    expect(shown.getGrid()).toBe(board);
  });

  it('is made once, and leaves an open battle as it is', () => {
    const battle = hiddenBattle();
    const shown = playersBattle(battle);
    expect(playersBattle(battle)).toBe(shown);
    expect(playersBattle(shown)).toBe(shown);
    expect(fogBattle().length).toBeGreaterThan(0);
    const open = new GameEngine({
      seed: 7,
      grid: GRID,
      sequencedTurns: true,
    }).createInteractiveSession([], [], []);
    expect(playersBattle(open)).toBe(open);
  });
});
