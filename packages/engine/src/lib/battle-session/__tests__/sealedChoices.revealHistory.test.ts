import type { IGameEvent } from '@/types/gameplay';

import {
  createSealedChoiceReveal,
  filterSealedChoices,
  isSealedChoiceRevealPoint,
  sealedDeclarationsRevealedBy,
} from '@/lib/battle-session/sealedChoices';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type UnitOrder,
} from '@/types/gameplay';
import {
  createAttackDeclaredEvent,
  createAttackInvalidEvent,
  createAttacksRevealedEvent,
  createGameEndedEvent,
  createMovementLockedEvent,
  createPhaseChangedEvent,
  createPhysicalAttackDeclaredEvent,
} from '@/utils/gameplay/gameEvents';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';

/**
 * Replay must judge each sealed declaration by the reveal events that
 * delivered it live, not by the last close of its turn and phase. A
 * physical window's close delivers only its own window's orders; both
 * weapon closes (the attack reveal and the phase change) offer every
 * earlier weapon order, so a viewer refused at the first is delivered at
 * the second when the fog rules allow it there.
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

  it('opens every order when the battle ends, and none that stays secret before', () => {
    const base = (sequence: number, type: GameEventType) =>
      createEventBase(GAME, sequence, type, 1, GamePhase.WeaponAttack, 'red');
    const shelling = {
      ...base(1, GameEventType.HexAttackDeclared),
      payload: {
        attackerId: 'red',
        hex: { q: 3, r: 0 },
        targetKind: 'artillery',
        range: 20,
        weaponAttacks: [{ weaponId: 'arrow', landsTurn: 3 }],
      },
    } as unknown as IGameEvent;
    const charges: IGameEvent = {
      ...base(2, GameEventType.UnitOrderGiven),
      payload: { unitId: 'red', order: 'lay-charges' satisfies UnitOrder },
    };
    const arrival: IGameEvent = {
      ...base(3, GameEventType.ArrivalHexChosen),
      payload: { unitId: 'red', hex: { q: 3, r: 0 } },
    };
    const shown = weapon(4, 'red');
    const close = createPhaseChangedEvent(
      GAME,
      5,
      1,
      GamePhase.WeaponAttack,
      GamePhase.PhysicalAttack,
    );
    const unshown = physical(6, 'red');
    const end = createGameEndedEvent(
      GAME,
      7,
      1,
      GamePhase.PhysicalAttack,
      GameSide.Player,
      'concede',
    );
    const running = [shelling, charges, arrival, shown, close, unshown];
    const over = [...running, end];
    const nobody = new Set<string>();

    expect(filterSealedChoices({ events: running }, nobody)).toEqual([
      shown,
      close,
    ]);
    expect(filterSealedChoices({ events: over }, nobody)).toEqual(over);
    // Live, the end itself offers the orders that no reveal offered before.
    expect(sealedDeclarationsRevealedBy(over, end)).toEqual([
      shelling,
      charges,
      arrival,
      unshown,
    ]);
    // Read as of a moment before the end, they are still sealed.
    const before = createSealedChoiceReveal(over, close.sequence);
    expect(
      [shelling, charges, arrival, unshown].map((order) => before(order)),
    ).toEqual([false, false, false, false]);
  });

  it.each<UnitOrder>(['detonate', 'detonate-half'])(
    'shows a %s order no reveal opened at the end, and to nobody before',
    (order) => {
      const detonation: IGameEvent = {
        ...createEventBase(
          GAME,
          1,
          GameEventType.UnitOrderGiven,
          1,
          GamePhase.WeaponAttack,
          'red',
        ),
        payload: { unitId: 'red', order },
      };
      // The battle ends inside the weapon phase, so no close opens the order.
      const end = createGameEndedEvent(
        GAME,
        2,
        1,
        GamePhase.WeaponAttack,
        GameSide.Player,
        'concede',
      );
      const over = [detonation, end];
      const others = new Set(['blue']);
      const seesEverything = () => true;

      expect(filterSealedChoices({ events: [detonation] }, others)).toEqual([]);
      expect(
        createSealedChoiceReveal(over, detonation.sequence)(
          detonation,
          seesEverything,
          seesEverything,
        ),
      ).toBe(false);

      expect(filterSealedChoices({ events: over }, others)).toEqual(over);
      expect(sealedDeclarationsRevealedBy(over, end)).toEqual([detonation]);
    },
  );

  it('keeps a refused attack from the others, not a shot that failed later', () => {
    const invalid = (sequence: number, reason: 'OutOfRange' | 'OutOfAmmo') =>
      createAttackInvalidEvent(GAME, sequence, 1, 'red', 'target', reason);
    const refused = invalid(1, 'OutOfRange');
    const opened = createAttacksRevealedEvent(GAME, 2, 1, ['red'], 1);
    const failed = invalid(3, 'OutOfAmmo');
    const end = createGameEndedEvent(
      GAME,
      4,
      1,
      GamePhase.WeaponAttack,
      GameSide.Player,
      'concede',
    );
    const running = [refused, opened, failed];
    const over = [...running, end];
    const others = new Set(['blue']);

    expect(filterSealedChoices({ events: running }, others)).toEqual([
      opened,
      failed,
    ]);
    expect(filterSealedChoices({ events: running }, new Set(['red']))).toEqual(
      running,
    );
    expect(sealedDeclarationsRevealedBy(over, end)).toEqual([refused]);
    expect(filterSealedChoices({ events: over }, others)).toEqual(over);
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
