import {
  checkStatefulProperties,
  createSeededRng,
  formatModelCheckFailure,
  verifyStateMachine,
} from '../stateMachineModelChecker';

describe('stateMachineModelChecker', () => {
  describe('verifyStateMachine (exhaustive BFS)', () => {
    type DoorState =
      | { readonly kind: 'closed'; readonly locked: boolean }
      | { readonly kind: 'open'; readonly locked: false };
    type DoorAction = 'open' | 'close' | 'lock' | 'unlock';

    const doorKey = (s: DoorState): string => `${s.kind}:${s.locked}`;

    it('proves a valid finite state machine and reports exact state/transition counts', () => {
      const result = verifyStateMachine<DoorState, DoorAction>({
        initialState: { kind: 'closed', locked: false },
        actions: ['open', 'close', 'lock', 'unlock'],
        step: (state, action) => {
          if (state.kind === 'closed') {
            if (action === 'open' && !state.locked) {
              return { kind: 'open', locked: false };
            }
            if (action === 'lock' && !state.locked) {
              return { kind: 'closed', locked: true };
            }
            if (action === 'unlock' && state.locked) {
              return { kind: 'closed', locked: false };
            }
            return null;
          }
          if (action === 'close') {
            return { kind: 'closed', locked: false };
          }
          return null;
        },
        stateKey: doorKey,
        invariants: [
          {
            name: 'open-door-never-locked',
            check: (s) => !(s.kind === 'open' && s.locked),
          },
        ],
        transitionInvariants: [
          {
            name: 'never-lock-while-open',
            check: (from, action) =>
              !(from.kind === 'open' && action === 'lock'),
          },
        ],
        checkDeadlocks: true,
      });

      expect(result).toEqual({
        proved: true,
        truncated: false,
        statesExplored: 3,
        transitionsExplored: 4,
        maxDepthReached: 1,
        terminalStatesFound: 0,
      });
    });

    it('finds the provably shortest counterexample trace on a planted state violation', () => {
      interface ICounterState {
        readonly value: number;
      }
      type CounterAction = 'inc1' | 'inc2' | 'noop';

      const result = verifyStateMachine<ICounterState, CounterAction>({
        initialState: { value: 0 },
        actions: ['noop', 'inc1', 'inc2'],
        step: (s, a) => {
          if (a === 'noop') return s;
          if (a === 'inc1') return s.value < 5 ? { value: s.value + 1 } : null;
          return s.value < 5 ? { value: s.value + 2 } : null;
        },
        stateKey: (s) => String(s.value),
        invariants: [
          {
            name: 'never-reach-4',
            check: (s) => s.value !== 4,
            describeFailure: (s) => `reached forbidden value ${s.value}`,
          },
        ],
      });

      expect(result.proved).toBe(false);
      if (result.proved || result.reason === 'truncated') {
        throw new Error('Expected invariant violation');
      }
      expect(result.reason).toBe('invariant-violation');
      expect(result.violationName).toBe('never-reach-4');
      // Shortest path to 4 is inc2 -> inc2 (length 2), not inc1 x 4 (length 4).
      expect(result.counterexample).toEqual(['inc2', 'inc2']);
      expect(result.failingState).toEqual({ value: 4 });
      expect(formatModelCheckFailure(result, (a) => a)).toContain(
        'inc2 -> inc2',
      );
    });

    it('detects transition invariant violations with exact edge details', () => {
      const result = verifyStateMachine<number, 'up' | 'jump'>({
        initialState: 0,
        actions: ['up', 'jump'],
        step: (s, a) =>
          a === 'up' ? (s < 3 ? s + 1 : null) : s === 1 ? 3 : null,
        stateKey: String,
        invariants: [],
        transitionInvariants: [
          {
            name: 'single-step-only',
            check: (from, _action, to) => Math.abs(to - from) <= 1,
          },
        ],
      });

      expect(result.proved).toBe(false);
      if (result.proved || result.reason === 'truncated') {
        throw new Error('Expected transition invariant violation');
      }
      expect(result.reason).toBe('transition-invariant-violation');
      expect(result.counterexample).toEqual(['up', 'jump']);
      expect(result.failingFromState).toBe(1);
      expect(result.failingAction).toBe('jump');
      expect(result.failingState).toBe(3);
    });

    it('detects non-terminal deadlocks while allowing declared terminal states', () => {
      type Phase = 'start' | 'stuck' | 'done';
      const result = verifyStateMachine<Phase, 'go-done' | 'go-stuck'>({
        initialState: 'start',
        actions: ['go-done', 'go-stuck'],
        step: (s, a) => {
          if (s !== 'start') return null;
          return a === 'go-done' ? 'done' : 'stuck';
        },
        stateKey: (s) => s,
        invariants: [],
        isTerminal: (s) => s === 'done',
        checkDeadlocks: true,
      });

      expect(result.proved).toBe(false);
      if (result.proved || result.reason === 'truncated') {
        throw new Error('Expected deadlock');
      }
      expect(result.reason).toBe('deadlock');
      expect(result.counterexample).toEqual(['go-stuck']);
      expect(result.failingState).toBe('stuck');
    });

    it('never claims proved=true when bounded by maxStates or maxDepth', () => {
      const byStates = verifyStateMachine<number, 'inc'>({
        initialState: 0,
        actions: ['inc'],
        step: (s) => s + 1,
        stateKey: String,
        invariants: [{ name: 'non-negative', check: (s) => s >= 0 }],
        maxStates: 5,
      });
      expect(byStates.proved).toBe(false);
      expect(byStates.truncated).toBe(true);
      if (byStates.proved) throw new Error('Expected truncation');
      expect(byStates.reason).toBe('truncated');

      const byDepth = verifyStateMachine<number, 'inc'>({
        initialState: 0,
        actions: ['inc'],
        step: (s) => s + 1,
        stateKey: String,
        invariants: [{ name: 'non-negative', check: (s) => s >= 0 }],
        maxDepth: 3,
      });
      expect(byDepth.proved).toBe(false);
      expect(byDepth.truncated).toBe(true);
      if (byDepth.proved) throw new Error('Expected truncation');
      expect(byDepth.reason).toBe('truncated');
    });

    it('checks state invariants even when a transition lands on an already-visited abstract stateKey', () => {
      interface IAbstractState {
        readonly phase: 'a' | 'b';
        readonly corrupt: boolean;
      }
      const result = verifyStateMachine<IAbstractState, 'advance' | 'corrupt'>({
        initialState: { phase: 'a', corrupt: false },
        actions: ['advance', 'corrupt'],
        step: (s, a) => {
          if (a === 'advance') return { phase: 'b', corrupt: false };
          return s.phase === 'b' ? { phase: 'a', corrupt: true } : null;
        },
        stateKey: (s) => s.phase,
        invariants: [
          {
            name: 'never-corrupt',
            check: (s) => !s.corrupt,
          },
        ],
      });

      expect(result.proved).toBe(false);
      if (result.proved || result.reason === 'truncated') {
        throw new Error('Expected invariant violation');
      }
      expect(result.reason).toBe('invariant-violation');
      expect(result.violationName).toBe('never-corrupt');
      expect(result.counterexample).toEqual(['advance', 'corrupt']);
      expect(result.statesExplored).toBe(2);
    });
  });

  describe('checkStatefulProperties (seeded PRNG + 1-minimal shrinking)', () => {
    it('is strictly deterministic for a given seed', () => {
      const rngA = createSeededRng(42);
      const rngB = createSeededRng(42);
      const seqA = Array.from({ length: 20 }, () => rngA.nextInt(1000));
      const seqB = Array.from({ length: 20 }, () => rngB.nextInt(1000));
      expect(seqA).toEqual(seqB);
    });

    it('finds a violation in an unbounded state space and shrinks noisy traces to 1-minimal', () => {
      interface IState {
        readonly armed: boolean;
        readonly fired: boolean;
        readonly noiseCount: number;
      }
      type Action = 'noise' | 'arm' | 'fire';

      const result = checkStatefulProperties<IState, Action>({
        initialState: { armed: false, fired: false, noiseCount: 0 },
        generateAction: (_s, rng) =>
          rng.pick(['noise', 'noise', 'noise', 'arm', 'fire']),
        step: (s, a) => {
          if (a === 'noise') return { ...s, noiseCount: s.noiseCount + 1 };
          if (a === 'arm') return { ...s, armed: true };
          return { ...s, fired: s.armed };
        },
        invariants: [
          {
            name: 'never-fire',
            check: (s) => !s.fired,
          },
        ],
        seed: 20261206,
        runs: 50,
        maxSteps: 40,
      });

      expect(result.proved).toBe(false);
      if (result.proved) {
        throw new Error('Expected failure');
      }
      expect(result.reason).toBe('invariant-violation');
      expect(result.violationName).toBe('never-fire');
      expect(result.counterexample).toEqual(['arm', 'fire']);
      expect(result.originalTrace.length).toBeGreaterThanOrEqual(
        result.counterexample.length,
      );
    });

    it('returns proved=true when all seeded runs satisfy invariants', () => {
      const result = checkStatefulProperties<number, 'inc' | 'dec'>({
        initialState: 0,
        generateAction: (_s, rng) => rng.pick(['inc', 'dec']),
        step: (s, a) => (a === 'inc' ? s + 1 : Math.max(0, s - 1)),
        invariants: [{ name: 'non-negative', check: (s) => s >= 0 }],
        seed: 99,
        runs: 40,
        maxSteps: 30,
      });

      expect(result).toEqual({
        proved: true,
        seed: 99,
        runsExecuted: 40,
        totalSteps: 1200,
      });
    });
  });
});
