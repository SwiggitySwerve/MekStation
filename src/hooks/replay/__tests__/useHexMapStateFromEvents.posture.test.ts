import {
  Facing,
  GameEventType,
  GamePhase,
  IGameEvent,
  IMovementDeclaredPayload,
  IMovementInterruptedPayload,
  IPSRResolvedPayload,
  IUnitFellPayload,
  IUnitToken,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';

import { deriveHexMapStateFromEvents } from '../useHexMapStateFromEvents';
import {
  makeEvent,
  makeStandardGameCreatedEvent,
} from './useHexMapStateFromEvents.test-helpers';

describe('deriveHexMapStateFromEvents posture scenarios', () => {
  // ===========================================================================
  // Audit 2026-06-09 G (W5.1b) — posture-as-movement events must reach the
  // replay token projection. Live play commits voluntary posture changes as
  // `MovementDeclared` payload flags / steps (see `goProneActiveUnitLogic` /
  // `standActiveUnitLogic` in `useGameplayStore.movementPlan.ts`), and the
  // authoritative state reducer derives prone in `applyMovementDeclared`
  // (`packages/engine/src/utils/gameplay/gameState/actionLocking.ts`). The replay reducer
  // mirrors that derivation and projects it onto `IUnitToken.isProne`.
  // ===========================================================================

  describe('posture-as-movement: MovementDeclared posture flags project isProne', () => {
    /** Same-hex Stationary move carrying posture flags, like live play emits. */
    function postureMovementEvent(
      sequence: number,
      payload: Partial<IMovementDeclaredPayload> &
        Pick<IMovementDeclaredPayload, 'unitId'>,
    ): IGameEvent {
      const fullPayload: IMovementDeclaredPayload = {
        from: { q: 0, r: 0 },
        to: { q: 0, r: 0 },
        facing: Facing.North,
        movementType: MovementType.Stationary,
        mpUsed: 0,
        heatGenerated: 0,
        ...payload,
      };
      return makeEvent({
        sequence,
        type: GameEventType.MovementDeclared,
        payload: fullPayload,
        actorId: payload.unitId,
      });
    }

    function playerFell(sequence: number): IGameEvent {
      return makeEvent({
        sequence,
        type: GameEventType.UnitFell,
        payload: {
          unitId: 'player-1',
          fallDamage: 5,
          newFacing: Facing.South,
          pilotDamage: 0,
        } satisfies IUnitFellPayload,
      });
    }

    function tokenFor(
      events: readonly IGameEvent[],
      cursor: number,
      unitId: string,
    ): IUnitToken | undefined {
      return deriveHexMapStateFromEvents(events, cursor).tokens.find(
        (t) => t.unitId === unitId,
      );
    }

    it('a fall turns the token the way the unit fell', () => {
      const events = [makeStandardGameCreatedEvent(), playerFell(1)];

      expect(tokenFor(events, 1, 'player-1')?.facing).toBe(Facing.South);
    });

    it('a move broken off by a fall renders the token prone at once', () => {
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        makeEvent({
          sequence: 1,
          type: GameEventType.MovementInterrupted,
          payload: {
            unitId: 'player-1',
            cause: 'fall',
            at: { q: 0, r: 0 },
            facing: Facing.North,
            hexesMoved: 1,
            mpSpent: 1,
            path: [{ q: 0, r: 0 }],
          } satisfies IMovementInterruptedPayload,
          actorId: 'player-1',
        }),
      ];

      expect(tokenFor(events, 1, 'player-1')?.isProne).toBe(true);
    });

    // A unit that stays down is prone only if it is not hull down.
    it('a fall ends hull down, so a later turn on the ground stays prone', () => {
      const events = [
        makeStandardGameCreatedEvent(),
        postureMovementEvent(1, {
          unitId: 'player-1',
          hullDownEntryAttempt: true,
        }),
        playerFell(2),
        postureMovementEvent(3, { unitId: 'player-1', stayProne: true }),
      ];

      expect(tokenFor(events, 3, 'player-1')?.isProne).toBe(true);
    });

    it('voluntary go-prone (goProneAttempt) renders the token prone from that cursor onward', () => {
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        postureMovementEvent(1, { unitId: 'player-1', goProneAttempt: true }),
      ];

      expect(tokenFor(events, 0, 'player-1')?.isProne).toBe(false);
      expect(tokenFor(events, 1, 'player-1')?.isProne).toBe(true);
    });

    it.each([
      [GamePhase.Movement, false],
      [GamePhase.WeaponAttack, true],
    ])('a walk shown in %s that ends prone: prone is %s', (toPhase, prone) => {
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        makeEvent({
          sequence: 1,
          type: GameEventType.PhaseChanged,
          payload: { fromPhase: GamePhase.Initiative, toPhase },
        }),
        {
          ...postureMovementEvent(2, {
            unitId: 'player-1',
            to: { q: 0, r: -1 },
            path: [
              { q: 0, r: 0 },
              { q: 0, r: -1 },
            ],
            movementType: MovementType.Walk,
            goProneAttempt: true,
          }),
          phase: GamePhase.Movement,
        },
      ];

      expect(tokenFor(events, 2, 'player-1')?.isProne).toBe(prone);
    });

    /** Bogs down, then maybe gets free, then walks after the phase is over. */
    function lateWalkAfterBog(freed: readonly IGameEvent[]): boolean {
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        makeEvent({
          sequence: 1,
          type: GameEventType.UnitStuck,
          payload: { unitId: 'player-1', canUnstickByJumping: true },
        }),
        ...freed,
        makeEvent({
          sequence: 3,
          type: GameEventType.PhaseChanged,
          payload: {
            fromPhase: GamePhase.Movement,
            toPhase: GamePhase.WeaponAttack,
          },
        }),
        {
          ...postureMovementEvent(4, {
            unitId: 'player-1',
            to: { q: 0, r: -1 },
            path: [
              { q: 0, r: 0 },
              { q: 0, r: -1 },
            ],
            movementType: MovementType.Walk,
            goProneAttempt: true,
          }),
          phase: GamePhase.Movement,
        },
      ];
      return tokenFor(events, 4, 'player-1')?.isProne === true;
    }

    function recoveryRoll(
      passed: boolean,
      reasonCode: PSRTrigger = PSRTrigger.SwampUnstuck,
    ): IGameEvent {
      return makeEvent({
        sequence: 2,
        type: GameEventType.PSRResolved,
        payload: {
          unitId: 'player-1',
          targetNumber: 5,
          roll: passed ? 9 : 3,
          modifiers: 0,
          passed,
          reason: 'Swamp',
          reasonCode,
        } satisfies IPSRResolvedPayload,
      });
    }

    it.each([
      ['is still bogged down', [], false],
      [
        'jumped out of the bog',
        [
          postureMovementEvent(2, {
            unitId: 'player-1',
            movementType: MovementType.Jump,
          }),
        ],
        true,
      ],
      ['passed the roll to get out', [recoveryRoll(true)], true],
      ['failed the roll to get out', [recoveryRoll(false)], false],
      [
        'passed another roll',
        [recoveryRoll(true, PSRTrigger.EnteringRubble)],
        false,
      ],
    ])(
      'a walk shown after its phase, ending prone, of a unit that %s',
      (_name, freed, prone) => {
        expect(lateWalkAfterBog(freed)).toBe(prone);
      },
    );

    it('goProne step in payload.steps renders the token prone (runner step chain)', () => {
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        postureMovementEvent(1, {
          unitId: 'player-1',
          steps: [{ kind: 'goProne', index: 0, at: { q: 0, r: 0 }, mpCost: 1 }],
        }),
      ];

      expect(tokenFor(events, 1, 'player-1')?.isProne).toBe(true);
    });

    // MovePathHandler.java:5088-5120: a move drops the unit when it ends, and a
    // move cut short never does.
    it.each([false, true])(
      'drops a unit that moved when its move locks (bogged down: %s)',
      (bogged) => {
        const events: IGameEvent[] = [
          makeStandardGameCreatedEvent(),
          postureMovementEvent(1, {
            unitId: 'player-1',
            to: { q: 0, r: -1 },
            path: [
              { q: 0, r: 0 },
              { q: 0, r: -1 },
            ],
            movementType: MovementType.Walk,
            goProneAttempt: true,
          }),
          makeEvent({
            sequence: 2,
            type: bogged
              ? GameEventType.UnitStuck
              : GameEventType.MovementLocked,
            payload: { unitId: 'player-1' },
            actorId: 'player-1',
          }),
          makeEvent({
            sequence: 3,
            type: GameEventType.MovementLocked,
            payload: { unitId: 'player-1' },
            actorId: 'player-1',
          }),
        ];

        expect(tokenFor(events, 1, 'player-1')?.isProne).toBe(false);
        expect(tokenFor(events, 3, 'player-1')?.isProne).toBe(!bogged);
      },
    );

    it.each([
      ['turns', MovementType.Walk, Facing.Northeast],
      ['evades', MovementType.Evade, Facing.North],
    ])(
      'keeps a prone unit prone when it %s where it lies',
      (_name, movementType, facing) => {
        const events: IGameEvent[] = [
          makeStandardGameCreatedEvent(),
          playerFell(1),
          postureMovementEvent(2, {
            unitId: 'player-1',
            movementType,
            facing,
            stayProne: true,
          }),
        ];

        expect(tokenFor(events, 2, 'player-1')?.isProne).toBe(true);
      },
    );

    it('does not lay a hull-down unit flat when it turns where it is', () => {
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        postureMovementEvent(1, {
          unitId: 'player-1',
          hullDownEntryAttempt: true,
        }),
        postureMovementEvent(2, {
          unitId: 'player-1',
          movementType: MovementType.Walk,
          facing: Facing.Northeast,
          stayProne: true,
        }),
      ];

      expect(tokenFor(events, 2, 'player-1')?.isProne).toBe(false);
    });

    it.each(['mine', 'probe'] as const)(
      'drops a unit whose move a %s broke off at its end',
      (cause) => {
        const to = { q: 0, r: -1 };
        const events: IGameEvent[] = [
          makeStandardGameCreatedEvent(),
          postureMovementEvent(1, {
            unitId: 'player-1',
            to,
            path: [{ q: 0, r: 0 }, to],
            movementType: MovementType.Walk,
            goProneAttempt: true,
          }),
          makeEvent({
            sequence: 2,
            type: GameEventType.MovementInterrupted,
            actorId: 'player-1',
            payload: {
              unitId: 'player-1',
              at: to,
              facing: Facing.North,
              hexesMoved: 1,
              path: [{ q: 0, r: 0 }, to],
              cause,
              mpSpent: 2,
            },
          }),
        ];

        expect(tokenFor(events, 1, 'player-1')?.isProne).toBe(false);
        expect(tokenFor(events, 2, 'player-1')?.isProne).toBe(true);
      },
    );

    it('successful stand-up clears prone again; cursor before the stand-up still shows prone', () => {
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        postureMovementEvent(1, { unitId: 'player-1', goProneAttempt: true }),
        postureMovementEvent(2, {
          unitId: 'player-1',
          movementType: MovementType.Walk,
          standUpAttempt: true,
          standUpSucceeded: true,
          mpUsed: 2,
        }),
      ];

      expect(tokenFor(events, 1, 'player-1')?.isProne).toBe(true);
      expect(tokenFor(events, 2, 'player-1')?.isProne).toBe(false);
    });

    it('failed stand-up attempt leaves the token prone', () => {
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        postureMovementEvent(1, { unitId: 'player-1', goProneAttempt: true }),
        postureMovementEvent(2, {
          unitId: 'player-1',
          standUpAttempt: true,
          standUpSucceeded: false,
          mpUsed: 2,
        }),
      ];

      expect(tokenFor(events, 2, 'player-1')?.isProne).toBe(true);
    });

    it('hull-down entry does not mark the token prone', () => {
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        postureMovementEvent(1, {
          unitId: 'player-1',
          hullDownEntryAttempt: true,
        }),
      ];

      expect(tokenFor(events, 1, 'player-1')?.isProne).toBe(false);
    });

    it('UnitFell marks the token prone and UnitStood clears it (projection pin)', () => {
      // Pins the previously write-only accumulator prone state: before the
      // W5.1b fix, UnitFell/UnitStood mutated the accumulator but the token
      // never carried the result.
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        playerFell(1),
        makeEvent({
          sequence: 2,
          type: GameEventType.UnitStood,
          payload: {
            unitId: 'player-1',
            turn: 2,
            roll: 8,
            targetNumber: 6,
          } as never,
        }),
      ];

      expect(tokenFor(events, 1, 'player-1')?.isProne).toBe(true);
      expect(tokenFor(events, 2, 'player-1')?.isProne).toBe(false);
    });

    it('ordinary movement by a fallen unit without posture flags renders standing (legacy mirror)', () => {
      // Mirrors the applyMovementDeclared fallback branch: a prone unit that
      // commits a non-stationary move with no stand-up flags is treated as
      // standing (legacy event streams predating posture flags).
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        playerFell(1),
        postureMovementEvent(2, {
          unitId: 'player-1',
          movementType: MovementType.Walk,
          to: { q: 1, r: 0 },
          mpUsed: 1,
        }),
      ];

      expect(tokenFor(events, 2, 'player-1')?.isProne).toBe(false);
    });
  });
});
