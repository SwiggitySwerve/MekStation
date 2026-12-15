/**
 * Turn activity for the board, the physical attack preview and the order
 * submitted from that preview. The session resolver owns mount and firing
 * rules, including rejections and defensive fire.
 * @spec openspec/specs/game-engine-orchestration/spec.md
 */
import type { IGameEvent, IGameState, IUnitGameState } from '@/types/gameplay';

import {
  armSideForPhysicalLimb,
  resolveRuntimePhysicalWeaponUsage,
  resolveWeaponsFiredForPhysicalAttack,
  toPhysicalEligibilityWeaponUsage,
  type IPhysicalEligibilityWeaponUsage,
  type IResolveWeaponsFiredForPhysicalAttackOptions,
  type IWeaponLocationSource,
} from '@/utils/gameplay/gameSessionPhysicalWeaponUsage';

interface IAttackWeaponUsage {
  readonly arm: 'left' | 'right' | undefined;
  readonly weaponsFiredFromArm: readonly string[] | undefined;
}

interface ISelectedPhysicalWeaponUsage {
  readonly eligibility: IPhysicalEligibilityWeaponUsage;
  forAttack(
    options: Omit<IResolveWeaponsFiredForPhysicalAttackOptions, 'arm'>,
  ): IAttackWeaponUsage;
}

export function selectPhysicalWeaponUsage(
  selected: { readonly id: string; readonly state: IUnitGameState | null },
  session: {
    readonly currentState: IGameState;
    readonly events?: readonly IGameEvent[];
  } | null,
  weapons?: readonly IWeaponLocationSource[],
): ISelectedPhysicalWeaponUsage {
  const usage = resolveRuntimePhysicalWeaponUsage({
    unit: selected.state,
    unitId: selected.id,
    gameState: session?.currentState,
    events: session?.events,
    weapons,
  });
  return {
    eligibility: toPhysicalEligibilityWeaponUsage(usage),
    forAttack(
      options: Omit<IResolveWeaponsFiredForPhysicalAttackOptions, 'arm'>,
    ): IAttackWeaponUsage {
      return {
        arm: armSideForPhysicalLimb(options.limb),
        weaponsFiredFromArm: resolveWeaponsFiredForPhysicalAttack(
          usage,
          options,
        ),
      };
    },
  };
}
