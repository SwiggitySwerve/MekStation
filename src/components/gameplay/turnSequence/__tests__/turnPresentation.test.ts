import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  type IGameEvent,
  type IGameSession,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';

import { nextStep } from '../../automaticSteps/nextStep';
import {
  advanceLabel,
  attackPassLabel,
  attackPassReason,
  EARLY_MELEE_GUIDANCE,
  GHOST_TARGET_GUIDANCE,
  phaseEntryStage,
  turnInstruction,
  turnStage,
} from '../turnPresentation';

type UnitSeed = readonly [
  GameSide,
  LockState,
  Partial<
    Pick<
      IUnitGameState,
      | 'destroyed'
      | 'shutdown'
      | 'isEvading'
      | 'initiativeEquipment'
      | 'ghostTargetOrders'
    >
  >?,
];

function state(
  phase: GamePhase,
  units: readonly UnitSeed[],
  extra: Partial<IGameState> = {},
): IGameState {
  return {
    phase,
    turn: 2,
    status: GameStatus.Active,
    sequencedTurns: true,
    firstMover: GameSide.Player,
    units: Object.fromEntries(
      units.map(([side, lockState, flags], index) => [
        `u${index}`,
        {
          id: `u${index}`,
          side,
          lockState,
          destroyed: false,
          shutdown: false,
          hasRetreated: false,
          hasEjected: false,
          pilotConscious: true,
          ...flags,
        },
      ]),
    ),
    ...extra,
  } as unknown as IGameState;
}

const P = GameSide.Player;
const O = GameSide.Opponent;

it.each([
  [P, 'Player wins'],
  [O, 'Opponent wins'],
  ['draw', 'Draw'],
] as const)(
  'shows the outcome for %s even if the last phase was shooting',
  (winner, label) => {
    const final = state(GamePhase.WeaponAttack, [[P, LockState.Pending]], {
      status: GameStatus.Completed,
      result: { winner, reason: 'destruction' },
    });
    expect(turnStage(final)).toBe(label);
    expect(turnInstruction(final, P)).toBe('Battle complete.');
    expect(turnInstruction(final, null)).toBe('Battle complete.');
  },
);

describe('turnInstruction', () => {
  it.each([
    [
      GamePhase.Initiative,
      'Waiting for initiative. Winner moves first or defers.',
    ],
    [GamePhase.Heat, 'Surviving units gain heat and cool down.'],
    [GamePhase.End, 'The round ends. Both sides roll initiative again.'],
  ] as const)(
    'describes %s without asking a spectator to act',
    (phase, text) => {
      const stage = state(phase, []);
      expect(turnInstruction(stage, null)).toBe(text);
      expect(turnInstruction(stage, P)).not.toBe(text);
    },
  );

  it('names the initiative winner for a seatless viewer', () => {
    const s = state(GamePhase.Initiative, [], {
      firstMover: undefined,
      initiativeWinner: O,
    });
    expect(turnInstruction(s, null)).toBe(
      'Opponent won initiative and chooses which side acts first.',
    );
    expect(turnInstruction(s, O)).toBe(
      'You won initiative. Choose which side acts first.',
    );
    expect(turnInstruction(s, P)).toBe(
      'The enemy won initiative and chooses which side acts first.',
    );
  });

  it('names the first side for a seatless viewer', () => {
    const s = state(GamePhase.Movement, [
      [P, LockState.Pending],
      [O, LockState.Pending],
    ]);
    expect(turnInstruction(s, null)).toMatch(/^Player goes first\. /);
    expect(turnInstruction(s, P)).toMatch(/^Your side goes first\. /);
    expect(turnInstruction(s, O)).toMatch(/^The enemy goes first\. /);
  });

  it('alternates only while both sides have units left to act', () => {
    const s = state(GamePhase.Movement, [
      [P, LockState.Locked],
      [O, LockState.Pending],
      [P, LockState.Planning],
    ]);
    expect(turnInstruction(s, P)).toBe(
      'Sides alternate moves. Routes stay on the map until movement locks.',
    );
  });

  it('says who goes first only until a unit has acted', () => {
    const units: Parameters<typeof state>[1] = [
      [P, LockState.Pending],
      [O, LockState.Pending],
    ];
    for (const phase of [GamePhase.Movement, GamePhase.WeaponAttack]) {
      expect(turnInstruction(state(phase, units), P)).toMatch(
        /^Your side goes first\. /,
      );
      expect(
        turnInstruction(state(phase, [...units, [P, LockState.Locked]]), P),
      ).not.toMatch(/goes first/);
    }
  });

  it.each([{ destroyed: true }, { shutdown: true }])(
    'does not say it again once the unit that acted is lost: %j',
    (lost) => {
      const s = state(GamePhase.Movement, [
        [P, LockState.Locked, lost],
        [P, LockState.Pending],
        [O, LockState.Pending],
      ]);
      expect(turnInstruction(s, P)).not.toMatch(/goes first/);
    },
  );

  it('drops the first side of a partial roster once another side acts', () => {
    const units: Parameters<typeof state>[1] = [
      [P, LockState.Pending],
      [O, LockState.Pending],
    ];
    const seen = (activeSide: GameSide) =>
      state(GamePhase.Movement, units, {
        fogView: { activeSide } as IGameState['fogView'],
      });
    expect(turnInstruction(seen(P), O)).toMatch(/^The enemy goes first\. /);
    expect(turnInstruction(seen(O), O)).toMatch(/^Your side acts next\. /);
  });

  it('says the last side moves its remaining units', () => {
    const s = state(GamePhase.Movement, [
      [P, LockState.Locked],
      [O, LockState.Locked],
      [O, LockState.Pending],
      [P, LockState.Pending, { destroyed: true }],
    ]);
    expect(turnInstruction(s, null)).toBe(
      'Opponent moves its remaining units. Routes stay on the map until movement locks.',
    );
    expect(turnInstruction(s, O)).toBe(
      'Your side moves its remaining units. Routes stay on the map until movement locks.',
    );
    expect(turnInstruction(s, P)).toBe(
      'The enemy moves its remaining units. Routes stay on the map until movement locks.',
    );
  });

  it('says the last side declares its remaining shots', () => {
    const s = state(GamePhase.WeaponAttack, [
      [P, LockState.Pending],
      [O, LockState.Locked],
    ]);
    expect(turnInstruction(s, null)).toBe(
      'Player declares its remaining shots. All shots take effect together when shooting locks.',
    );
  });

  it('says when every unit has acted', () => {
    const moved = state(GamePhase.Movement, [
      [P, LockState.Locked],
      [O, LockState.Locked],
    ]);
    expect(turnInstruction(moved, null)).toBe(
      'Every unit has moved. Routes stay on the map until movement locks.',
    );
    const shot = state(GamePhase.WeaponAttack, [
      [P, LockState.Locked],
      [O, LockState.Locked],
    ]);
    expect(turnInstruction(shot, P)).toBe(
      'Every unit has declared. All shots take effect together when shooting locks.',
    );
  });
});

describe('turnStage', () => {
  it.each([
    [GamePhase.Initiative, 'Initiative'],
    [GamePhase.Movement, 'Movement'],
    [GamePhase.WeaponAttack, 'Shooting'],
    [GamePhase.PhysicalAttack, 'Melee'],
    [GamePhase.Heat, 'Heat'],
    [GamePhase.End, 'End of Round'],
  ])('names %s as %s on the turn strip', (phase, name) => {
    expect(turnStage(state(phase, [], { turnEvents: [] }))).toBe(name);
  });

  it('names the last step and the next action for the player', () => {
    const end = state(GamePhase.End, []);
    expect(advanceLabel(end)).toBe('End Round');
    expect(turnInstruction(end, P)).toBe(
      'Finish this round, then roll initiative again.',
    );
  });

  it('names melee entered straight from movement as early melee', () => {
    const entry = {
      type: GameEventType.PhaseChanged,
      sequence: 4,
      payload: {
        fromPhase: GamePhase.Movement,
        toPhase: GamePhase.PhysicalAttack,
      },
    } as unknown as IGameEvent;
    const early = state(GamePhase.PhysicalAttack, [], { turnEvents: [entry] });
    expect(turnStage(early)).toBe('Early Melee');
    expect(turnInstruction(early, null)).toBe(
      'Charges, Death From Above and Street Fighter attacks resolve before shooting. These attackers cannot fight again this round.',
    );
    expect(turnInstruction(early, P)).toContain('Declare a charge');
    expect(turnInstruction(early, P)).toContain('melee for the round');
  });
});

describe('phaseEntryStage', () => {
  // The log and replay name a stage from the recorded edge alone, so legacy
  // and v4 (sequenced) logs read alike without rebuilding state.
  it.each([
    ['legacy melee after shooting', GamePhase.WeaponAttack, 'Melee'],
    ['v4 early melee from movement', GamePhase.Movement, 'Early Melee'],
  ] as const)('names %s', (_label, fromPhase, name) => {
    expect(
      phaseEntryStage({ fromPhase, toPhase: GamePhase.PhysicalAttack }),
    ).toBe(name);
  });

  it('names an ordinary phase entry by its stage', () => {
    expect(
      phaseEntryStage({
        fromPhase: GamePhase.Movement,
        toPhase: GamePhase.WeaponAttack,
      }),
    ).toBe('Shooting');
  });
});

describe('EARLY_MELEE_GUIDANCE', () => {
  it('says passing keeps ordinary melee but gives up charge and DFA', () => {
    expect(EARLY_MELEE_GUIDANCE).toContain('this round’s melee');
    expect(EARLY_MELEE_GUIDANCE).toMatch(/\bpass/i);
    expect(EARLY_MELEE_GUIDANCE).toMatch(/\b(keep|save)s?\b[^.]*melee/i);
    expect(EARLY_MELEE_GUIDANCE).toMatch(/charge/i);
    expect(EARLY_MELEE_GUIDANCE).toMatch(/Death From Above|\bDFA\b/i);
    expect(EARLY_MELEE_GUIDANCE).toMatch(/forgo|give(s)? up|lose|cannot/i);
  });
});

describe('attackPassReason', () => {
  const PASS = 'Evading units cannot attack. Pass to end this activation.';
  // u0 is the evading Player actor; u1 is an ordinary Opponent unit.
  const evading = (phase: GamePhase, extra: Partial<IGameState> = {}) =>
    state(
      phase,
      [
        [P, LockState.Pending, { isEvading: true }],
        [O, LockState.Pending],
      ],
      extra,
    );

  it.each([GamePhase.WeaponAttack, GamePhase.PhysicalAttack])(
    'tells only the actor’s own seat to pass in %s',
    (phase) => {
      const s = evading(phase);
      expect(attackPassReason(s, 'u0', P)).toBe(PASS);
      expect(attackPassReason(s, 'u0', O)).toBeNull();
      expect(attackPassReason(s, 'u0', null)).toBeNull();
      expect(attackPassReason(s, 'u1', O)).toBeNull();
      expect(attackPassReason(s, null, P)).toBeNull();
      expect(attackPassReason(s, 'missing', P)).toBeNull();
    },
  );

  it.each([
    GamePhase.Initiative,
    GamePhase.Movement,
    GamePhase.Heat,
    GamePhase.End,
  ])('says nothing in %s', (phase) => {
    expect(attackPassReason(evading(phase), 'u0', P)).toBeNull();
  });

  it.each([GamePhase.WeaponAttack, GamePhase.PhysicalAttack])(
    'leaves a producer-3 battle without sequenced turns unchanged in %s',
    (phase) => {
      const s = evading(phase, { sequencedTurns: undefined });
      expect(attackPassReason(s, 'u0', P)).toBeNull();
    },
  );
});

describe('while units name their ghost targets', () => {
  // A 'Mech command console makes ghost targets without a mode of its own.
  const console = {
    isEvading: true,
    initiativeEquipment: { cockpitType: 'Command Console' },
  } as const;
  const step = (
    flags: UnitSeed[2] = console,
    extra: Partial<IGameState> = { ghostTargets: true },
  ) =>
    state(
      GamePhase.WeaponAttack,
      [
        [P, LockState.Pending, flags],
        [O, LockState.Pending],
      ],
      extra,
    );
  const wait = (currentState: IGameState) =>
    nextStep({
      session: { currentState, events: [] } as unknown as IGameSession,
      side: P,
      activeUnitId: 'u0',
      available: true,
      advance: undefined,
      commandedBy: () => undefined,
      onPass: () => {},
      hasMeleeOption: () => false,
      isHidden: () => false,
    });

  it('offers the ghost target instead of shots, even to an evading unit', () => {
    const reason = attackPassReason(step(), 'u0', P);
    expect(reason).toBe(GHOST_TARGET_GUIDANCE);
    expect(attackPassLabel(reason!)).toBe('Ghost Targets');
    expect(attackPassReason(step(), 'u0', O)).toBeNull();
  });

  it('is a choice that automatic steps leave to the player', () => {
    expect(wait(step())).toBe('choice');
    expect(wait(step(console, {}))).toBeInstanceOf(Function);
  });

  it('goes back to the evading text once the target is named', () => {
    const named = step({ ...console, ghostTargetOrders: { console: null } });
    const reason = attackPassReason(named, 'u0', P);
    expect(attackPassLabel(reason!)).toBe('Evading');
    expect(wait(named)).toBeInstanceOf(Function);
  });
});
