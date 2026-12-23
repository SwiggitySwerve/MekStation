/**
 * C11 exit latches. A unit leaves the battle once: destroyed, ejected or
 * retreated, whichever event lands first. The retreat and withdrawal
 * latches share `retreatTargetEdge`, so the first latch fixes the edge.
 * The reducer enforces this; P2P translation and the non-interactive
 * store eject do not guard, so the reducer is the backstop for them.
 */
import { declarePlayerWithdrawal } from '@/utils/gameplay/morale/withdrawalProcessing';

import {
  destroyed,
  ejected,
  exitFlags,
  play,
  retreated,
  retreatTriggered,
  UNIT,
  unitAfter,
  withdrawalDeclared,
} from './unitExitLatch.c11.test-helpers';

describe('C11: the first latch fixes the target edge', () => {
  it('a withdrawal after a bot retreat keeps the retreat edge', () => {
    const unit = unitAfter(
      retreatTriggered('north'),
      withdrawalDeclared('south'),
    );
    expect(unit.isRetreating).toBe(true);
    expect(unit.isWithdrawing).toBe(true);
    expect(unit.retreatTargetEdge).toBe('north');
  });

  it('a bot retreat after a forced withdrawal keeps the withdrawal edge', () => {
    const unit = unitAfter(
      withdrawalDeclared('south'),
      retreatTriggered('north'),
    );
    expect(unit.isWithdrawing).toBe(true);
    expect(unit.isRetreating).toBe(true);
    expect(unit.retreatTargetEdge).toBe('south');
  });
});

describe('C11: a unit exits the battle only once', () => {
  it.each([
    ['destroyed then ejected', [destroyed, ejected], 'destroyed'],
    ['destroyed then retreated', [destroyed, retreated], 'destroyed'],
    ['ejected then retreated', [ejected, retreated], 'hasEjected'],
    ['retreated then ejected', [retreated, ejected], 'hasRetreated'],
  ] as const)('%s keeps only the first exit', (_label, events, first) => {
    const flags = exitFlags(unitAfter(...events));
    expect(flags).toEqual({
      destroyed: first === 'destroyed',
      hasEjected: first === 'hasEjected',
      hasRetreated: first === 'hasRetreated',
    });
  });

  it.each([
    ['destroyed', destroyed],
    ['ejected', ejected],
    ['retreated', retreated],
  ] as const)(
    'retreat and withdrawal latches are ignored once the unit is %s',
    (_label, exit) => {
      const unit = unitAfter(
        exit,
        retreatTriggered('north'),
        withdrawalDeclared('south'),
      );
      expect(unit.isRetreating ?? false).toBe(false);
      expect(unit.isWithdrawing ?? false).toBe(false);
      expect(unit.retreatTargetEdge).toBeUndefined();
    },
  );
});

describe('C11: unguarded entry paths fall back on the reducer', () => {
  it('declarePlayerWithdrawal on a retreating unit appends nothing', () => {
    const before = play(retreatTriggered('north'));
    const after = declarePlayerWithdrawal(before, UNIT, 'south');
    expect(after.events).toHaveLength(before.events.length);
  });
});
