import {
  GameEventType,
  GamePhase,
  GameSide,
  PSRTrigger,
  type IGameEvent,
} from '@/types/gameplay';

import { replayLog } from '../replayLogRows';

const T = GameEventType;
const event = (sequence: number, type: GameEventType, payload: unknown) =>
  ({
    id: `e${sequence}`,
    gameId: 'g',
    sequence,
    timestamp: '',
    turn: 1,
    phase: GamePhase.WeaponAttack,
    type,
    payload,
  }) as IGameEvent;
const opening = (unitQuirks?: readonly string[]) =>
  event(0, T.GameCreated, {
    units: [
      { id: 'p1', name: 'Warhammer', side: GameSide.Player },
      {
        id: 'o1',
        name: 'Marauder',
        side: GameSide.Opponent,
        piloting: 5,
        unitQuirks,
      },
    ],
  });
const results = (...events: IGameEvent[]) =>
  replayLog(events)
    .flatMap(({ rows }) => rows)
    .slice(1)
    .map(({ result }) => result);

describe('why a shot did less', () => {
  const declared = event(1, T.AttackDeclared, {
    attackerId: 'p1',
    targetId: 'o1',
    weapons: ['mg', 'srm'],
    toHitNumber: 8,
    modifiers: [],
    weaponAttacks: [
      { weaponId: 'mg', weaponName: 'Machine Gun' },
      { weaponId: 'srm', weaponName: 'SRM 6' },
    ],
  });
  const shot = (sequence: number, weaponId: string, roll = 8, hit = true) =>
    event(sequence, T.AttackResolved, {
      attackerId: 'p1',
      targetId: 'o1',
      weaponId,
      roll,
      toHitNumber: 8,
      hit,
      ...(hit && { damage: 1, location: 'center_torso' }),
    });

  it('names Low Profile only for a narrow hit on a unit that has it', () => {
    const low = opening(['low_profile']);
    expect(results(low, declared, shot(2, 'mg'))).toEqual([
      '1 CT · Low Profile',
    ]);
    expect(results(low, declared, shot(2, 'mg', 10))).toEqual(['1 CT']);
    expect(results(low, declared, shot(2, 'mg', 7, false))).toEqual(['Miss']);
    expect(results(opening(), declared, shot(2, 'mg'))).toEqual(['1 CT']);
  });

  it('says that a rack hit a target already destroyed, which one gun does not feel', () => {
    const wreck = event(2, T.UnitDestroyed, {
      unitId: 'o1',
      cause: 'engine_destroyed',
    });
    const fought = results(
      opening(),
      declared,
      wreck,
      shot(3, 'mg'),
      shot(4, 'srm'),
    );
    expect(fought.slice(-2)).toEqual(['1 CT', '1 CT · already destroyed']);
    expect(results(opening(), declared, shot(2, 'srm'))).toEqual(['1 CT']);
  });
});

describe('why a piloting check had another target', () => {
  const check = (
    reasonCode: PSRTrigger,
    targetNumber: number,
    modifiers: number,
  ) =>
    event(1, T.PSRResolved, {
      unitId: 'o1',
      roll: 7,
      targetNumber,
      modifiers,
      passed: true,
      reason: 'Check',
      reasonCode,
    });

  it('names the quirk and what it adds, only where it counts', () => {
    const stable = opening(['stable', 'hard_to_pilot']);
    expect(results(stable, check(PSRTrigger.Kicked, 5, 0))).toEqual([
      '(rolled 7, needed 5+) Stable -1 Hard to Pilot +1 Passed',
    ]);
    expect(
      results(opening(['stable']), check(PSRTrigger.KickMiss, 5, 0)),
    ).toEqual(['(rolled 7, needed 5+) Passed']);
  });

  it('names no quirk for a check with its own fixed target', () => {
    expect(
      results(
        opening(['hard_to_pilot']),
        check(PSRTrigger.SuperchargerFailure, 3, 0),
      ),
    ).toEqual(['(rolled 7, needed 3+) Passed']);
  });
});
