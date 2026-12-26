import type { IClientLifecycleState } from '@/lib/multiplayer/client';

import {
  GameEventType,
  GamePhase,
  GameSide,
} from '@/types/gameplay/GameSessionInterfaces';
import { ErrorCodeSchema } from '@/types/multiplayer/Protocol';

import {
  deriveTacticalLifecyclePosture,
  MATCH_LOAD_FAILED_TEXTS,
  deriveTacticalWireFacts,
  tacticalBoardLifecycle,
  projectionSignalFromServerError,
  type TacticalLifecycleProjectionSignal,
} from '../tacticalLifecycleState';

const LIVE_CLIENT: IClientLifecycleState = {
  blockedBySequenceCollision: false,
  pendingIntentCount: 0,
  ready: true,
  reconnectScheduled: false,
  recoveringFromGap: false,
};

describe('tactical lifecycle posture', () => {
  it.each([
    ['pending', { client: { ...LIVE_CLIENT, pendingIntentCount: 1 } }],
    ['sealed', { sealedChoiceAwaitingReveal: true }],
    ['finalized', { finalizationLanded: true }],
    ['syncing', { client: { ...LIVE_CLIENT, recoveringFromGap: true } }],
    ['reconnecting', { client: { ...LIVE_CLIENT, reconnectScheduled: true } }],
    ['behind', { client: { ...LIVE_CLIENT, ready: false } }],
    [
      'blocked',
      { client: { ...LIVE_CLIENT, blockedBySequenceCollision: true } },
    ],
  ] as const)('derives %s from the client and wire signals', (state, patch) => {
    expect(
      deriveTacticalLifecyclePosture({
        finalizationLanded: false,
        projectionSignal: null,
        sealedChoiceAwaitingReveal: false,
        client: LIVE_CLIENT,
        ...patch,
      }).state,
    ).toBe(state);
  });

  it.each([
    ['rewound', 'PROJECTION_REWOUND'],
    ['rebuilding', 'PROJECTION_REBUILDING'],
  ] as const)(
    'derives the %s posture from the %s signal',
    (state, projectionSignal: TacticalLifecycleProjectionSignal) => {
      expect(
        deriveTacticalLifecyclePosture({
          client: LIVE_CLIENT,
          finalizationLanded: false,
          projectionSignal,
          sealedChoiceAwaitingReveal: false,
        }).state,
      ).toBe(state);
    },
  );

  it.each([
    [{ ready: false, reconnectScheduled: true }, true],
    [{ ready: false }, true],
    [{}, false],
  ])(
    'says why it waits for a match that could not be loaded',
    (client, says) => {
      const posture = deriveTacticalLifecyclePosture({
        client: { ...LIVE_CLIENT, ...client, loadFailed: 'retrying' },
        finalizationLanded: false,
        projectionSignal: null,
        sealedChoiceAwaitingReveal: false,
      });
      expect(posture.message === MATCH_LOAD_FAILED_TEXTS.retrying).toBe(says);
    },
  );

  it.each([
    ['live', {}, 'behind'],
    ['pending', { pendingIntentCount: 1 }, 'behind'],
    ['reconnecting', { reconnectScheduled: true }, 'reconnecting'],
    ['blocked', { blockedBySequenceCollision: true }, 'blocked'],
    ['syncing', { recoveringFromGap: true }, 'syncing'],
    ['behind', { loadFailed: 'retrying' }, 'behind'],
  ] as const)(
    'retains %s feedback during another side’s recovery',
    (message, patch, gate) => {
      const { feedback, tacticalLifecycle } = tacticalBoardLifecycle({
        client: {
          ...LIVE_CLIENT,
          ready: false,
          backgroundRecovery: true,
          ...patch,
        },
        projectionSignal: null,
        sealedChoiceAwaitingReveal: false,
        finalizationLanded: false,
      });
      expect(feedback.state).toBe(message);
      expect(tacticalLifecycle.state).toBe(gate);
      expect(tacticalLifecycle.commandsEnabled).toBe(false);
    },
  );

  it('never invents a projection posture from live client signals alone', () => {
    // A SWEEP, not one sample: the reviewer's routed-live-signal mutant
    // (recoveringFromGap answering 'rebuilding') survived a single-case
    // guard. Every live-signal combination must land on a live posture.
    // Since umbrella 19.2 3b-i the signal itself HAS a live producer -
    // a server PROJECTION_REBUILDING refusal - so what this row still
    // guards is narrower and more important: with no signal, transport
    // facts alone must never answer 'the projection is being rebuilt'.
    const liveVariants = [
      {},
      { pendingIntentCount: 1 },
      { ready: false },
      { recoveringFromGap: true },
      { blockedBySequenceCollision: true },
      { connected: false },
      { pendingIntentCount: 2, ready: false, recoveringFromGap: true },
    ] as const;
    for (const variant of liveVariants) {
      for (const sealed of [false, true]) {
        const posture = deriveTacticalLifecyclePosture({
          client: { ...LIVE_CLIENT, ...variant },
          finalizationLanded: false,
          projectionSignal: null,
          sealedChoiceAwaitingReveal: sealed,
        });
        expect(['rebuilding', 'rewound']).not.toContain(posture.state);
      }
    }
  });

  it("maps the server's PROJECTION_REBUILDING refusal into the rebuilding signal", () => {
    expect(projectionSignalFromServerError('PROJECTION_REBUILDING')).toBe(
      'PROJECTION_REBUILDING',
    );
    expect(
      deriveTacticalLifecyclePosture({
        client: LIVE_CLIENT,
        finalizationLanded: false,
        projectionSignal: projectionSignalFromServerError(
          'PROJECTION_REBUILDING',
        ),
        sealedChoiceAwaitingReveal: false,
      }).state,
    ).toBe('rebuilding');
  });

  it('maps a STALE_BRANCH Error frame onto blocked with the server recovery action', () => {
    const frame = {
      conflictHead: { branchId: 'root', revision: 7 },
      recoveryAction: 'resync-to-active-head',
    };
    const signal = projectionSignalFromServerError('STALE_BRANCH', frame);
    const posture = deriveTacticalLifecyclePosture({
      client: LIVE_CLIENT,
      finalizationLanded: false,
      projectionSignal: signal,
      sealedChoiceAwaitingReveal: false,
    });

    expect(signal).toEqual({
      code: 'STALE_BRANCH',
      conflictHead: frame.conflictHead,
      recoveryAction: frame.recoveryAction,
    });
    expect(posture.state).toBe('blocked');
    expect(posture.commandsEnabled).toBe(false);
    expect(posture.recoveryAction).toBe('resync-to-active-head');
    expect(posture.conflictHead).toEqual(frame.conflictHead);
  });

  it('gives no projection signal to any other server error code', () => {
    // A SWEEP over the real wire enum, not a sample: a mapper that
    // answered 'rebuilding' for every refusal would turn a rate-limit
    // into a frozen board. STALE_BRANCH is the other admitted refusal.
    for (const code of ErrorCodeSchema.options) {
      if (code === 'PROJECTION_REBUILDING' || code === 'STALE_BRANCH') continue;
      expect(projectionSignalFromServerError(code)).toBeNull();
    }
    expect(projectionSignalFromServerError(undefined)).toBeNull();
    expect(projectionSignalFromServerError('NOT_A_WIRE_CODE')).toBeNull();
  });
});

/**
 * Hosted review 262: the finalized notice stayed on the strip through
 * Shooting and Melee as a generic sentence, so it read as a claim about
 * the current phase. It must name the phase whose declarations it means.
 */
describe('finalized notice names its originating phase', () => {
  const wireEvent = (
    type: GameEventType,
    phase: GamePhase,
    payload: unknown,
    sequence: number,
  ) => ({ payload, phase, sequence, turn: 1, type });

  it.each([
    [
      'movement lock while shooting',
      wireEvent(
        GameEventType.PhaseChanged,
        GamePhase.WeaponAttack,
        { fromPhase: GamePhase.Movement },
        5,
      ),
      GamePhase.Movement,
      'Movement declarations have been finalized.',
    ],
    [
      'shooting lock while in melee',
      wireEvent(
        GameEventType.PhaseChanged,
        GamePhase.PhysicalAttack,
        { fromPhase: GamePhase.WeaponAttack },
        9,
      ),
      GamePhase.WeaponAttack,
      'Shooting declarations have been finalized.',
    ],
    [
      'melee reveal',
      wireEvent(
        GameEventType.AttacksRevealed,
        GamePhase.PhysicalAttack,
        {},
        12,
      ),
      GamePhase.PhysicalAttack,
      'Melee declarations have been finalized.',
    ],
  ] as const)('%s', (_label, event, phase, message) => {
    const facts = deriveTacticalWireFacts([event], GameSide.Player);
    expect(facts.finalizedPhase).toBe(phase);
    const posture = deriveTacticalLifecyclePosture({
      client: LIVE_CLIENT,
      projectionSignal: null,
      ...facts,
    });
    expect(posture.state).toBe('finalized');
    expect(posture.message).toBe(message);
    expect(posture.message).not.toMatch(/latest tactical/i);
  });

  it('retires a melee reveal in the next turn without losing current feedback', () => {
    const reveal = wireEvent(
      GameEventType.AttacksRevealed,
      GamePhase.PhysicalAttack,
      {},
      12,
    );
    const movement = {
      ...wireEvent(
        GameEventType.PhaseChanged,
        GamePhase.Movement,
        { fromPhase: GamePhase.Initiative },
        14,
      ),
      turn: 2,
    };
    const facts = deriveTacticalWireFacts([movement, reveal], GameSide.Player);
    expect(
      deriveTacticalLifecyclePosture({
        client: LIVE_CLIENT,
        projectionSignal: null,
        ...facts,
      }),
    ).toMatchObject({
      state: 'live',
      commandsEnabled: true,
      message: 'Tactical match is up to date.',
    });
    expect(
      deriveTacticalWireFacts(
        [
          reveal,
          wireEvent(GameEventType.HeatGenerated, GamePhase.Heat, {}, 13),
        ],
        GameSide.Player,
      ).finalizedPhase,
    ).toBe(GamePhase.PhysicalAttack);
  });

  it('keeps the generic sentence only when no phase is known', () => {
    expect(
      deriveTacticalLifecyclePosture({
        client: LIVE_CLIENT,
        finalizationLanded: true,
        projectionSignal: null,
        sealedChoiceAwaitingReveal: false,
      }).message,
    ).toBe('The latest tactical declarations have been finalized.');
  });

  it('never lets a finalized phase override a refusal or pending notice', () => {
    const facts = {
      finalizationLanded: true,
      finalizedPhase: GamePhase.Movement,
      sealedChoiceAwaitingReveal: false,
    } as const;
    const blocked = deriveTacticalLifecyclePosture({
      client: { ...LIVE_CLIENT, blockedBySequenceCollision: true },
      projectionSignal: null,
      ...facts,
    });
    expect(blocked.message).toBe(
      'Tactical updates stopped because the match stream conflicted.',
    );
    const rebuilding = deriveTacticalLifecyclePosture({
      client: LIVE_CLIENT,
      projectionSignal: 'PROJECTION_REBUILDING',
      ...facts,
    });
    expect(rebuilding.state).toBe('rebuilding');
    expect(rebuilding.message).not.toMatch(/Movement/);
    const pending = deriveTacticalLifecyclePosture({
      client: { ...LIVE_CLIENT, pendingIntentCount: 1 },
      projectionSignal: null,
      ...facts,
    });
    expect(pending.message).toBe('Your command is awaiting the match server.');
  });
});

/**
 * A version-4 alternating match commits a unit's move at its own
 * MovementLocked, and the server already reveals that order to every
 * audience entitled to the unit (`createSealedChoiceReveal`). The strip
 * must not keep saying "sealed" for a move the board already shows. The
 * provenance is the public GameCreated opening's `replayFidelityVersion`
 * (read through `battleRuleEnabled(…, 'sequencedTurns')`), never an
 * ambient guess: a legacy opening keeps the whole-phase seal.
 */
describe('version-4 unit lock reveals the locked move only', () => {
  const opening = (sequenced: boolean) => ({
    payload: {
      ...(sequenced
        ? { replayFidelityVersion: 4, turnSequence: 'alternating' }
        : {}),
      config: {},
      units: [],
    },
    phase: GamePhase.Initiative,
    sequence: 0,
    turn: 1,
    type: GameEventType.GameCreated,
  });
  const declared = (
    unitId: string,
    sequence: number,
    side = GameSide.Player,
  ) => ({
    actorId: unitId,
    payload: { unitId },
    phase: GamePhase.Movement,
    sequence,
    side,
    turn: 1,
    type: GameEventType.MovementDeclared,
  });
  const locked = (
    unitId: string,
    sequence: number,
    side = GameSide.Player,
  ) => ({
    actorId: unitId,
    payload: { unitId },
    phase: GamePhase.Movement,
    sequence,
    side,
    turn: 1,
    type: GameEventType.MovementLocked,
  });

  it('lets a unit whose move was cut short with MP left be ordered again', () => {
    const move = (sequence: number, type: GameEventType, payload: object) => ({
      ...declared('unit-a', sequence),
      type,
      payload: { unitId: 'unit-a', ...payload },
    });
    const sealed = (...events: ReturnType<typeof move>[]) =>
      deriveTacticalWireFacts([opening(true), ...events], GameSide.Player)
        .sealedChoiceAwaitingReveal;
    const walk = move(1, GameEventType.MovementDeclared, { mpUsed: 4 });

    // An order still on its way to its lock stays sealed.
    expect(sealed(walk)).toBe(true);
    // A mine or a sideslip leaves it the rest of its MP too, a skid does not.
    for (const [cause, waits] of [
      ['fall', false],
      ['mine', false],
      ['sideslip', false],
      ['skid', true],
    ] as const) {
      expect([
        cause,
        sealed(
          walk,
          move(2, GameEventType.MovementInterrupted, { cause, mpSpent: 2 }),
        ),
      ]).toEqual([cause, waits]);
    }
    expect(
      sealed(
        move(1, GameEventType.MovementDeclared, {
          standUpAttempt: true,
          standUpSucceeded: false,
        }),
      ),
    ).toBe(false);
  });

  it('keeps an own declaration sealed when only another unit locked', () => {
    // unit-b declared after unit-a locked; unit-b has no lock of its own.
    expect(
      deriveTacticalWireFacts(
        [
          opening(true),
          declared('unit-a', 1),
          locked('unit-a', 2),
          declared('unit-b', 3),
        ],
        GameSide.Player,
      ).sealedChoiceAwaitingReveal,
    ).toBe(true);
    // A lock for a different unit, even later in sequence, reveals nothing.
    expect(
      deriveTacticalWireFacts(
        [opening(true), declared('unit-b', 1), locked('unit-a', 2)],
        GameSide.Player,
      ).sealedChoiceAwaitingReveal,
    ).toBe(true);
  });

  it('does not let an earlier lock of the same unit reveal a later declaration', () => {
    expect(
      deriveTacticalWireFacts(
        [opening(true), locked('unit-a', 1), declared('unit-a', 2)],
        GameSide.Player,
      ).sealedChoiceAwaitingReveal,
    ).toBe(true);
  });

  it('keeps a legacy match sealed through unit locks until the phase ends', () => {
    const events = [opening(false), declared('unit-a', 1), locked('unit-a', 2)];
    expect(deriveTacticalWireFacts(events, GameSide.Player)).toEqual({
      finalizationLanded: false,
      sealedChoiceAwaitingReveal: true,
    });
    expect(
      deriveTacticalWireFacts(
        [
          ...events,
          {
            payload: { fromPhase: GamePhase.Movement },
            phase: GamePhase.WeaponAttack,
            sequence: 3,
            turn: 1,
            type: GameEventType.PhaseChanged,
          },
        ],
        GameSide.Player,
      ),
    ).toEqual({
      finalizationLanded: true,
      finalizedPhase: GamePhase.Movement,
      sealedChoiceAwaitingReveal: false,
    });
  });

  it('treats a mirror with no visible opening as legacy', () => {
    expect(
      deriveTacticalWireFacts(
        [declared('unit-a', 1), locked('unit-a', 2)],
        GameSide.Player,
      ).sealedChoiceAwaitingReveal,
    ).toBe(true);
  });

  it('keeps a version-4 attack sealed until AttacksRevealed', () => {
    const attack = {
      actorId: 'unit-a',
      payload: { attackerId: 'unit-a', targetId: 'enemy-1' },
      phase: GamePhase.WeaponAttack,
      sequence: 4,
      side: GameSide.Player,
      turn: 1,
      type: GameEventType.AttackDeclared,
    };
    const movementClose = {
      payload: { fromPhase: GamePhase.Movement },
      phase: GamePhase.WeaponAttack,
      sequence: 3,
      turn: 1,
      type: GameEventType.PhaseChanged,
    };
    const before = [
      opening(true),
      declared('unit-a', 1),
      locked('unit-a', 2),
      movementClose,
      attack,
    ];
    expect(deriveTacticalWireFacts(before, GameSide.Player)).toEqual({
      finalizationLanded: false,
      sealedChoiceAwaitingReveal: true,
    });
    expect(
      deriveTacticalWireFacts(
        [
          ...before,
          {
            payload: {},
            phase: GamePhase.WeaponAttack,
            sequence: 5,
            turn: 1,
            type: GameEventType.AttacksRevealed,
          },
        ],
        GameSide.Player,
      ),
    ).toEqual({
      finalizationLanded: true,
      finalizedPhase: GamePhase.WeaponAttack,
      sealedChoiceAwaitingReveal: false,
    });
  });

  it("ignores the opponent's locked move when the local side has none sealed", () => {
    expect(
      deriveTacticalWireFacts(
        [
          opening(true),
          declared('enemy-1', 1, GameSide.Opponent),
          locked('enemy-1', 2, GameSide.Opponent),
        ],
        GameSide.Player,
      ),
    ).toEqual({ finalizationLanded: false, sealedChoiceAwaitingReveal: false });
  });

  it('seals the next allied activation until that unit locks in turn', () => {
    // Sequenced turns admit one active unit at a time
    // (`assertActiveUnit`), so an allied unit declares only after the
    // previous one locked. The strip follows each activation in turn.
    const afterFirstLock = [
      opening(true),
      declared('unit-a', 1),
      locked('unit-a', 2),
      declared('unit-b', 3),
    ];
    expect(deriveTacticalWireFacts(afterFirstLock, GameSide.Player)).toEqual({
      finalizationLanded: false,
      sealedChoiceAwaitingReveal: true,
    });

    const facts = deriveTacticalWireFacts(
      [...afterFirstLock, locked('unit-b', 4)],
      GameSide.Player,
    );
    expect(facts).toEqual({
      finalizationLanded: false,
      sealedChoiceAwaitingReveal: false,
    });
    expect(
      deriveTacticalLifecyclePosture({
        client: LIVE_CLIENT,
        projectionSignal: null,
        ...facts,
      }).state,
    ).toBe('live');
  });

  it.each([
    ['a lock carrying another turn', { ...locked('unit-b', 4), turn: 2 }],
    [
      'a lock outside the movement phase',
      { ...locked('unit-b', 4), phase: GamePhase.WeaponAttack },
    ],
  ])('keeps the allied declaration sealed against %s', (_label, staleLock) => {
    expect(
      deriveTacticalWireFacts(
        [
          opening(true),
          declared('unit-a', 1),
          locked('unit-a', 2),
          declared('unit-b', 3),
          staleLock,
        ],
        GameSide.Player,
      ).sealedChoiceAwaitingReveal,
    ).toBe(true);
  });
});
