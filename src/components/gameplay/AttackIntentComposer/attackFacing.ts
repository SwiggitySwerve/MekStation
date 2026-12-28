import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';
import type { IAttackIntentState } from '@/types/gameplay';

import { primaryTargetThisTurn } from '@/utils/gameplay/attackTargets';
import {
  attackerArcContextFromUnitState,
  attackerSupportsTorsoTwist,
  torsoTwistRange,
} from '@/utils/gameplay/weaponMountFiringArc';

import {
  buildTurretControls,
  buildTwistOptions,
  type ITwistOption,
  type ITurretControl,
} from './AttackIntentComposer.model';

interface IAttackFacing {
  readonly twistOptions: readonly ITwistOption[];
  readonly turrets?: readonly ITurretControl[];
  readonly dial?: { readonly label: string; readonly testId: 'twist' };
  readonly adjustable: boolean;
}

/** A phone asks for a direction only when the composer actually offers a
 * choice. A fired gun, fixed mounting or locked turret cannot start a step. */
export function attackFacing(
  { unit, session, attackerId }: IAttackComposerContext,
  intent: IAttackIntentState,
): IAttackFacing {
  const fired =
    session != null &&
    attackerId != null &&
    primaryTargetThisTurn(session, attackerId) !== undefined;
  const vehicle = unit?.combatState?.kind === 'vehicle';
  const turrets = vehicle
    ? fired
      ? []
      : buildTurretControls(unit, session, intent)
    : undefined;
  const range = unit ? torsoTwistRange(unit) : 1;
  const twistOptions =
    unit &&
    !vehicle &&
    !fired &&
    attackerSupportsTorsoTwist(attackerArcContextFromUnitState(unit.id, unit))
      ? buildTwistOptions(unit.facing, intent.composedTwist, range)
      : [];
  const dial =
    range === 3
      ? {
          label: unit?.combatState?.kind === 'proto' ? 'Main Gun' : 'Turret',
          testId: 'twist' as const,
        }
      : undefined;
  return {
    twistOptions,
    turrets,
    dial,
    adjustable: !!(turrets?.length || twistOptions.length),
  };
}
