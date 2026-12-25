import type { IGameState } from '@/types/gameplay';

import { releaseSwarm } from '@/utils/gameplay/battlearmor/swarmState';
import {
  type IPhysicalAttackInput,
  type PhysicalAttackINarcPodSelection,
  type PhysicalAttackLimb,
  type PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks';
import {
  isPhysicalWeaponAttack,
  isTorsoLimb,
} from '@/utils/gameplay/physicalAttacks/carriedWeapons';
import { removeEquivalentINarcPod } from '@/utils/gameplay/specialWeaponMechanics';

export function armForPhysicalLimb(
  limb: PhysicalAttackLimb | undefined,
): IPhysicalAttackInput['arm'] {
  if (isTorsoLimb(limb)) return undefined;
  return limb === 'leftArm' ? 'left' : 'right';
}

export function defaultPhysicalAttackLimb(
  attackType: PhysicalAttackType,
): PhysicalAttackLimb | undefined {
  if (
    attackType === 'punch' ||
    attackType === 'brush-off' ||
    isPhysicalWeaponAttack(attackType)
  ) {
    return 'rightArm';
  }
  return undefined;
}

export function targetHasBrushOffINarcPods(
  target: IGameState['units'][string],
): boolean {
  return (target.iNarcPods?.length ?? 0) > 0;
}

export function clearBrushOffSwarmingState(
  state: IGameState,
  unitId: string,
): IGameState {
  const units = releaseSwarm(state.units, unitId);
  return units === state.units ? state : { ...state, units };
}

export function removeOneBrushOffINarcPod(
  state: IGameState,
  unitId: string,
  selectedINarcPod?: PhysicalAttackINarcPodSelection,
): IGameState {
  const unit = state.units[unitId];
  const iNarcPods = unit?.iNarcPods;
  if (!unit || !iNarcPods || iNarcPods.length === 0) return state;

  const remainingPods =
    selectedINarcPod === undefined
      ? iNarcPods.slice(1)
      : removeEquivalentINarcPod(iNarcPods, selectedINarcPod);
  if (remainingPods === iNarcPods) return state;

  return {
    ...state,
    units: {
      ...state.units,
      [unitId]: {
        ...unit,
        iNarcPods: remainingPods,
      },
    },
  };
}

export function physicalDeclarationSelectedINarcPod(payload: {
  readonly selectedINarcPod?: PhysicalAttackINarcPodSelection;
}): PhysicalAttackINarcPodSelection | undefined {
  return payload.selectedINarcPod;
}
