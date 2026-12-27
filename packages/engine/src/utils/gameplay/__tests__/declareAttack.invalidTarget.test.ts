import { withUnitState } from '@/__tests__/helpers/sessionState';
import {
  GameEventType,
  GameSide,
  RangeBracket,
  type IAttackInvalidPayload,
  type IGameSession,
  type IUnitGameState,
} from '@/types/gameplay';

import { declareAttack } from '../gameSessionCore';
import {
  buildMediumLaserAttack,
  setupWeaponAttackSession,
} from './declareAttack.test-helpers';

function invalidEventsSince(
  result: IGameSession,
  initialEventCount: number,
): readonly IAttackInvalidPayload[] {
  return result.events
    .slice(initialEventCount)
    .filter((event) => event.type === GameEventType.AttackInvalid)
    .map((event) => event.payload as IAttackInvalidPayload);
}

describe('declareAttack invalid target handling', () => {
  it.each<{
    name: string;
    targetId: string;
    patch?: Partial<IUnitGameState>;
    details: string;
  }>([
    {
      name: 'missing target',
      targetId: 'missing-target',
      details: "Target 'missing-target' does not exist",
    },
    {
      name: 'destroyed target',
      targetId: 'target',
      patch: { destroyed: true },
      details: "Target 'target' is destroyed",
    },
    {
      name: 'same-side target',
      targetId: 'target',
      patch: { side: GameSide.Player },
      details: "Target 'target' is on the same side as attacker",
    },
    {
      name: 'retreated target',
      targetId: 'target',
      patch: { hasRetreated: true },
      details: "Target 'target' has retreated",
    },
    {
      name: 'ejected target',
      targetId: 'target',
      patch: { hasEjected: true },
      details: "Target 'target' has ejected",
    },
  ])(
    'emits AttackInvalid before declaration for $name',
    ({ details, patch, targetId }) => {
      let session = setupWeaponAttackSession();
      if (patch) {
        session = withUnitState(session, 'target', {
          ...session.currentState.units.target,
          ...patch,
        });
      }
      const initialEventCount = session.events.length;

      const result = declareAttack(
        session,
        'attacker',
        targetId,
        [buildMediumLaserAttack()],
        3,
        RangeBracket.Short,
      );

      expect(invalidEventsSince(result, initialEventCount)).toEqual([
        {
          attackerId: 'attacker',
          targetId,
          weaponId: 'medium-laser-1',
          reason: 'InvalidTarget',
          details,
        },
      ]);
      expect(
        result.events
          .slice(initialEventCount)
          .some((event) => event.type === GameEventType.AttackDeclared),
      ).toBe(false);
      expect(result.currentState.units.attacker.heat).toBe(
        session.currentState.units.attacker.heat,
      );
      expect(result.currentState.units.target?.damageThisPhase ?? 0).toBe(
        session.currentState.units.target?.damageThisPhase ?? 0,
      );
    },
  );

  it.each<{
    name: string;
    patch: Partial<IUnitGameState>;
    reason: string;
    details: string;
  }>([
    {
      name: 'an evading attacker',
      patch: { isEvading: true },
      reason: 'AttackerEvading',
      details: "Attacker 'attacker' is evading and cannot fire ranged weapons",
    },
    {
      name: 'a sprinting attacker',
      patch: { sprintedThisTurn: true },
      reason: 'AttackerSprinted',
      details: "Attacker 'attacker' sprinted and cannot fire ranged weapons",
    },
  ])(
    'emits AttackInvalid before declaration for $name',
    ({ patch, reason, details }) => {
      const session = setupWeaponAttackSession();
      const patched = withUnitState(session, 'attacker', {
        ...session.currentState.units.attacker,
        ...patch,
      });
      const initialEventCount = patched.events.length;

      const result = declareAttack(
        patched,
        'attacker',
        'target',
        [buildMediumLaserAttack()],
        3,
        RangeBracket.Short,
      );

      expect(invalidEventsSince(result, initialEventCount)).toEqual([
        {
          attackerId: 'attacker',
          targetId: 'target',
          weaponId: 'medium-laser-1',
          reason,
          details,
        },
      ]);
      expect(
        result.events
          .slice(initialEventCount)
          .some((event) => event.type === GameEventType.AttackDeclared),
      ).toBe(false);
      expect(result.currentState.units.attacker.heat).toBe(
        patched.currentState.units.attacker.heat,
      );
      expect(result.currentState.units.target.damageThisPhase ?? 0).toBe(
        patched.currentState.units.target.damageThisPhase ?? 0,
      );
    },
  );
});
