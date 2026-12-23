import type { IGameEvent } from '@/types/gameplay';

import {
  createSealedChoiceReveal,
  isSealedChoiceRevealPoint,
  sealedDeclarationsRevealedBy,
} from '@/lib/gameplay/sealedChoices';
import { GamePhase } from '@/types/gameplay';
import {
  createAttackDeclaredEvent,
  createAttacksRevealedEvent,
  createMovementLockedEvent,
  createPhaseChangedEvent,
  createPhysicalAttackDeclaredEvent,
} from '@/utils/gameplay/gameEvents';

/**
 * Replay must judge each sealed declaration by the reveal events that
 * delivered it live, not by the last close of its turn and phase. A
 * physical window's close delivers only its own window's orders; both
 * weapon closes (the attack reveal and the phase change) offer every
 * earlier weapon order, so a viewer refused at the first is delivered at
 * the second when the fog rules allow it there.
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 */
describe('sealed choice reveal history', () => {
  const GAME = 'reveal-history';

  function physical(sequence: number, attackerId: string): IGameEvent {
    return createPhysicalAttackDeclaredEvent(
      GAME,
      sequence,
      1,
      attackerId,
      'target',
      'kick',
      7,
    );
  }

  function weapon(sequence: number, attackerId: string): IGameEvent {
    return createAttackDeclaredEvent(
      GAME,
      sequence,
      1,
      attackerId,
      'target',
      ['laser'],
      8,
      [],
    );
  }

  /** The reveal events whose fog check the reveal consults. */
  function consultedCloses(
    events: readonly IGameEvent[],
    declaration: IGameEvent,
    allowed: (close: IGameEvent) => boolean,
  ): { readonly revealed: boolean; readonly consulted: readonly number[] } {
    const consulted: number[] = [];
    const reveal = createSealedChoiceReveal(events, events.at(-1)!.sequence);
    const revealed = reveal(declaration, undefined, (close) => {
      consulted.push(close.sequence);
      return allowed(close);
    });
    return { revealed, consulted };
  }

  describe('two physical windows in one turn', () => {
    const early = physical(1, 'red');
    const earlyClose = createPhaseChangedEvent(
      GAME,
      2,
      1,
      GamePhase.PhysicalAttack,
      GamePhase.WeaponAttack,
    );
    const openMelee = createPhaseChangedEvent(
      GAME,
      3,
      1,
      GamePhase.WeaponAttack,
      GamePhase.PhysicalAttack,
    );
    const late = physical(4, 'blue');
    const lateClose = createPhaseChangedEvent(
      GAME,
      5,
      1,
      GamePhase.PhysicalAttack,
      GamePhase.Heat,
    );
    const events = [early, earlyClose, openMelee, late, lateClose];

    it('judges an early declaration only by the close of its own window', () => {
      expect(sealedDeclarationsRevealedBy(events, earlyClose)).toEqual([early]);
      expect(
        consultedCloses(events, early, (close) => close === earlyClose),
      ).toEqual({ revealed: true, consulted: [earlyClose.sequence] });
      // The later close never delivered it live, so it cannot reveal it.
      expect(
        consultedCloses(events, early, (close) => close === lateClose).revealed,
      ).toBe(false);
    });

    it('judges a late declaration only by the later close', () => {
      expect(
        consultedCloses(events, late, (close) => close === lateClose),
      ).toEqual({ revealed: true, consulted: [lateClose.sequence] });
    });
  });

  describe('attack reveal and weapon phase close in one turn', () => {
    const before = weapon(1, 'red');
    const attacksRevealed = createAttacksRevealedEvent(GAME, 2, 1, ['red'], 1);
    const after = weapon(3, 'blue');
    const weaponClose = createPhaseChangedEvent(
      GAME,
      4,
      1,
      GamePhase.WeaponAttack,
      GamePhase.PhysicalAttack,
    );
    const events = [before, attacksRevealed, after, weaponClose];

    it('reveals an order visible at the attack reveal even if hidden at the phase close', () => {
      expect(
        consultedCloses(events, before, (close) => close === attacksRevealed),
      ).toEqual({
        revealed: true,
        consulted: [attacksRevealed.sequence],
      });
    });

    it('keeps the second live offer at the phase close', () => {
      expect(sealedDeclarationsRevealedBy(events, weaponClose)).toEqual([
        before,
        after,
      ]);
      expect(
        consultedCloses(events, before, (close) => close === weaponClose),
      ).toEqual({
        revealed: true,
        consulted: [attacksRevealed.sequence, weaponClose.sequence],
      });
    });

    it('judges an order declared after the attack reveal by the phase close alone', () => {
      expect(
        consultedCloses(events, after, (close) => close === attacksRevealed)
          .revealed,
      ).toBe(false);
      expect(
        consultedCloses(events, after, (close) => close === weaponClose),
      ).toEqual({ revealed: true, consulted: [weaponClose.sequence] });
    });

    it('agrees with live selection for every reveal point', () => {
      for (const close of [attacksRevealed, weaponClose]) {
        const live = sealedDeclarationsRevealedBy(events, close);
        for (const declaration of [before, after]) {
          expect(
            consultedCloses(events, declaration, (c) => c === close).revealed,
          ).toBe(live.includes(declaration));
        }
      }
    });

    it('stays sealed before any close and for an audience refused at every close', () => {
      const reveal = createSealedChoiceReveal(events, before.sequence);
      expect(reveal(before)).toBe(false);
      expect(consultedCloses(events, before, () => false).revealed).toBe(false);
    });
  });

  it('names exactly the reveal points the fog state must be kept for', () => {
    expect(
      isSealedChoiceRevealPoint(createMovementLockedEvent(GAME, 1, 1, 'red')),
    ).toBe(true);
    expect(
      isSealedChoiceRevealPoint(createAttacksRevealedEvent(GAME, 2, 1, [], 0)),
    ).toBe(true);
    expect(
      isSealedChoiceRevealPoint(
        createPhaseChangedEvent(
          GAME,
          3,
          1,
          GamePhase.WeaponAttack,
          GamePhase.PhysicalAttack,
        ),
      ),
    ).toBe(true);
    expect(
      isSealedChoiceRevealPoint(
        createPhaseChangedEvent(
          GAME,
          4,
          1,
          GamePhase.Initiative,
          GamePhase.Movement,
        ),
      ),
    ).toBe(false);
    expect(isSealedChoiceRevealPoint(weapon(5, 'red'))).toBe(false);
  });
});
