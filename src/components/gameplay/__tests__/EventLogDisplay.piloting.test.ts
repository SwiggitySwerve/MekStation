/**
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 * @spec openspec/specs/fog-of-war/spec.md
 */
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  PSRTrigger,
} from '@/types/gameplay';
import {
  createPSRResolvedEvent,
  createPSRTriggeredEvent,
  createUnitFellEvent,
} from '@/utils/gameplay/gameEvents';

import { formatEvent } from '../EventLogDisplay.formatters';

const context = {
  unitId: 'owner-unit',
  gameId: 'battle',
  sequence: 3,
  phase: GamePhase.Movement,
  turn: 1,
};
const check = {
  ...context,
  reason: 'Entering water',
  triggerSource: 'terrain',
  additionalModifier: 1,
};
const fail = createPSRResolvedEvent({
  ...context,
  reason: 'Kicked',
  modifiers: 1,
  targetNumber: 6,
  roll: 4,
  passed: false,
});

function partial(type: GameEventType, payload: unknown = {}) {
  return formatEvent({
    ...fail,
    type,
    payload: payload as IGameEvent['payload'],
  });
}

describe('battle history uses the delivered piloting check', () => {
  it('names a MASC or Supercharger check instead of a piloting check', () => {
    const roll = { ...context, modifiers: 0, targetNumber: 3, roll: 2 };
    expect(
      formatEvent(
        createPSRResolvedEvent({
          ...roll,
          passed: false,
          reason: 'MASC failure',
          reasonCode: PSRTrigger.MASCFailure,
        }),
      ).text,
    ).toMatch(/^MASC check · failed/);
    expect(
      formatEvent(
        createPSRTriggeredEvent({
          ...check,
          reason: 'Supercharger failure',
          reasonCode: PSRTrigger.SuperchargerFailure,
          fixedTargetNumber: 5,
        }),
      ).text,
    ).toBe('Supercharger check · TN 5+');
  });

  it('does not invent a target from a modifier and base piloting skill', () => {
    expect(
      formatEvent(createPSRTriggeredEvent({ ...check, basePilotingSkill: 4 })),
    ).toMatchObject({
      unitId: context.unitId,
      text: 'Piloting check · Entering water · PSR required',
    });
    expect(
      formatEvent(createPSRTriggeredEvent({ ...check, fixedTargetNumber: 8 }))
        .text,
    ).toBe('Piloting check · Entering water · TN 8+');
    expect(
      formatEvent(createPSRTriggeredEvent({ ...check, automaticFailure: true }))
        .text,
    ).toBe('Piloting check · Entering water · automatic failure');
  });

  it('distinguishes both rolls of an Edge reroll from a normal result', () => {
    expect(formatEvent(fail).text).toBe(
      'Piloting check · Kicked · failed (rolled 4, needed 6+)',
    );
    expect(
      partial(fail.type, { ...fail.payload, edgeSuperseded: true }).text,
    ).toBe('Piloting check · Kicked · replaced by Edge (rolled 4, needed 6+)');
    expect(
      partial(fail.type, {
        ...fail.payload,
        passed: true,
        roll: 9,
        edgeReroll: true,
      }).text,
    ).toBe(
      'Piloting check · Kicked · Edge reroll passed (rolled 9, needed 6+)',
    );
  });

  it('distinguishes clear, automatic failure and fall without phantom rolls', () => {
    const result = {
      ...context,
      roll: 0,
      modifiers: 0,
      passed: false,
      reason: 'Gyro hit',
    } as const;
    expect(
      formatEvent(createPSRResolvedEvent({ ...result, targetNumber: 0 })).text,
    ).toBe('Piloting check · Gyro hit · not rolled');
    expect(
      formatEvent(createPSRResolvedEvent({ ...result, automaticFailure: true }))
        .text,
    ).toBe('Piloting check · Gyro hit · automatic failure');
    expect(
      formatEvent(
        createUnitFellEvent({
          ...context,
          newFacing: Facing.South,
          fallDamage: 8,
          pilotDamage: 1,
        }),
      ),
    ).toMatchObject({
      unitId: context.unitId,
      text: 'Fell · 8 damage · 1 pilot wound',
    });
  });

  it('retains a safe label for incomplete events and avoids inventing a winner', () => {
    expect(partial(GameEventType.PSRTriggered).text).toBe('Piloting check');
    expect(
      partial(GameEventType.PSRResolved, {
        reason: 'Stand up',
        passed: false,
        roll: null,
      }).text,
    ).toBe('Piloting check · Stand up');
    expect(partial(GameEventType.UnitFell).text).toBe('Unit fell');
    expect(
      partial(GameEventType.GameEnded, { winner: GameSide.Player }).text,
    ).toBe('Game ended · Player wins');
    expect(partial(GameEventType.GameEnded, { winner: 'invalid' }).text).toBe(
      'Game ended',
    );
    expect(
      partial(GameEventType.GameEnded, { winner: 'draw', reason: 'turn_limit' })
        .text,
    ).toBe('Game ended · Draw (turn limit)');
  });
});
