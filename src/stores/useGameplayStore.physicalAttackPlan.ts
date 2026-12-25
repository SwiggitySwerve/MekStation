import { create } from 'zustand';

import type { InteractiveSession } from '@/engine/GameEngine';
import type { IPhysicalAttackPlan } from '@/lib/battle-session/planning/plannedOrders';
import type { IWeaponLocationSource } from '@/utils/gameplay/gameSessionPhysicalWeaponUsage';
import type {
  IPhysicalAttackInput,
  PhysicalOrderLimb,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks/types';

import { selectPhysicalWeaponUsage } from '@/lib/battle-session/planning/selectPhysicalWeaponUsage';
import {
  GameEventType,
  IGameSession,
  MovementType,
  type IAttackLockedPayload,
  type IPhysicalAttackDeclaredPayload,
  type PhysicalAttackINarcPodSelection,
} from '@/types/gameplay';
import { isZweihanderPhysicalAttackType } from '@/utils/gameplay/physicalAttacks/types';

export interface IPhysicalAttackPlanState {
  readonly physicalAttackPlan: IPhysicalAttackPlan;
  setPhysicalAttackTarget: (unitId: string | null) => void;
  setPhysicalAttackType: (
    attackType: PhysicalAttackType | null,
    limb?: PhysicalOrderLimb | null,
  ) => void;
  /**
   * Stages a dock command or hotkey: target and attack in one step. The panel
   * previews the staged attack inline; nothing is sent until the player
   * declares it.
   */
  stagePhysicalAttackCommand: (
    targetUnitId: string | null,
    attackType: PhysicalAttackType,
    limb?: PhysicalOrderLimb | null,
  ) => void;
  setPhysicalAttackTwoHandedZweihander: (enabled: boolean) => void;
  setPhysicalAttackINarcPod: (
    pod: PhysicalAttackINarcPodSelection | undefined,
  ) => void;
  clearPhysicalAttackPlan: () => void;
  /**
   * Returns null, keeping the draft, when nothing is committed or the engine
   * leaves the session unchanged. Otherwise returns the engine session, which
   * may hold only a lock or a rejection; see `classifyPhysicalCommit`.
   */
  commitPhysicalAttack: (
    args: ICommitPhysicalAttackArgs,
  ) => IGameSession | null;
}

export interface ICommitPhysicalAttackArgs {
  readonly interactiveSession: InteractiveSession;
  readonly attackerId: string;
  readonly attackerPiloting: number;
  readonly attackerTonnage?: number;
  readonly targetTonnage?: number;
  readonly attackerUnitType?: IPhysicalAttackInput['attackerUnitType'];
  readonly attackerMovementMode?: IPhysicalAttackInput['attackerMovementMode'];
  readonly optionalRules?: IPhysicalAttackInput['optionalRules'];
  readonly targetUnitType?: IPhysicalAttackInput['targetUnitType'];
  readonly hexesMoved?: number;
  readonly attackerRanThisTurn?: boolean;
  readonly attackerJumpedThisTurn?: boolean;
  readonly attackerWeapons?: readonly IWeaponLocationSource[];
  readonly weaponsFiredFromLeftArm?: readonly string[];
  readonly weaponsFiredFromRightArm?: readonly string[];
  readonly elevationContext?: IPhysicalAttackInput['elevationContext'];
  readonly terrainContext?: IPhysicalAttackInput['terrainContext'];
}

const EMPTY_PHYSICAL_PLAN: IPhysicalAttackPlan = {
  targetUnitId: null,
  attackType: null,
  limb: null,
  twoHandedZweihander: false,
};

export const usePhysicalAttackPlanStore = create<IPhysicalAttackPlanState>(
  (set) => ({
    physicalAttackPlan: EMPTY_PHYSICAL_PLAN,

    setPhysicalAttackTarget: (unitId) =>
      set((state) => {
        const { selectedINarcPod: _selectedINarcPod, ...basePlan } =
          state.physicalAttackPlan;
        return {
          physicalAttackPlan: {
            ...basePlan,
            targetUnitId: unitId,
          },
        };
      }),

    setPhysicalAttackType: (attackType, limb = null) =>
      set((state) => {
        const { selectedINarcPod, ...basePlan } = state.physicalAttackPlan;
        const nextPlan: IPhysicalAttackPlan = {
          ...basePlan,
          attackType,
          limb,
          twoHandedZweihander:
            limb !== 'bothArms' &&
            isZweihanderPhysicalAttackType(attackType) &&
            state.physicalAttackPlan.twoHandedZweihander,
        };
        if (attackType === 'brush-off' && selectedINarcPod !== undefined) {
          return {
            physicalAttackPlan: {
              ...nextPlan,
              selectedINarcPod,
            },
          };
        }
        return { physicalAttackPlan: nextPlan };
      }),

    stagePhysicalAttackCommand: (targetUnitId, attackType, limb = null) =>
      set((state) => {
        const { selectedINarcPod, ...basePlan } = state.physicalAttackPlan;
        const nextPlan: IPhysicalAttackPlan = {
          ...basePlan,
          targetUnitId,
          attackType,
          limb,
          twoHandedZweihander:
            limb !== 'bothArms' &&
            isZweihanderPhysicalAttackType(attackType) &&
            state.physicalAttackPlan.twoHandedZweihander,
        };
        if (attackType === 'brush-off' && selectedINarcPod !== undefined) {
          return {
            physicalAttackPlan: {
              ...nextPlan,
              selectedINarcPod,
            },
          };
        }
        return { physicalAttackPlan: nextPlan };
      }),

    setPhysicalAttackTwoHandedZweihander: (enabled) =>
      set((state) => ({
        physicalAttackPlan: {
          ...state.physicalAttackPlan,
          twoHandedZweihander: isZweihanderPhysicalAttackType(
            state.physicalAttackPlan.attackType,
          )
            ? enabled
            : false,
        },
      })),

    setPhysicalAttackINarcPod: (pod) =>
      set((state) => {
        const { selectedINarcPod: _selectedINarcPod, ...basePlan } =
          state.physicalAttackPlan;
        return {
          physicalAttackPlan:
            pod === undefined
              ? basePlan
              : { ...basePlan, selectedINarcPod: pod },
        };
      }),

    clearPhysicalAttackPlan: () =>
      set({ physicalAttackPlan: EMPTY_PHYSICAL_PLAN }),

    commitPhysicalAttack: (args) => {
      const plan = usePhysicalAttackPlanStore.getState().physicalAttackPlan;
      if (!plan.targetUnitId || !plan.attackType) {
        return null;
      }

      const baseSession = args.interactiveSession.getSession();
      const attackerState =
        baseSession.currentState.units[args.attackerId] ?? null;
      const attackerTonnage = args.attackerTonnage ?? 65;
      const targetTonnage = args.targetTonnage ?? 65;
      const hexesMoved =
        args.hexesMoved ?? attackerState?.hexesMovedThisTurn ?? 0;
      const { arm, weaponsFiredFromArm } = selectPhysicalWeaponUsage(
        { id: args.attackerId, state: attackerState },
        baseSession,
        args.attackerWeapons ??
          args.interactiveSession.getUnitWeapons?.(args.attackerId),
      ).forAttack({
        attackType: plan.attackType,
        limb: plan.limb,
        twoHandedZweihander: plan.twoHandedZweihander,
        explicitWeaponsFiredFromArm: explicitWeaponsFiredFromArmForCommit(
          plan.attackType,
          plan.limb,
          args,
        ),
      });

      args.interactiveSession.applyPhysicalAttack(
        args.attackerId,
        plan.targetUnitId,
        plan.attackType,
        plan.limb ?? undefined,
        {
          attackerTonnage,
          targetTonnage,
          pilotingSkill: args.attackerPiloting,
          hexesMoved,
          attackerUnitType: args.attackerUnitType,
          attackerMovementMode: args.attackerMovementMode,
          optionalRules: args.optionalRules,
          targetUnitType: args.targetUnitType,
          arm,
          twoHandedZweihander: plan.twoHandedZweihander,
          selectedINarcPod: plan.selectedINarcPod,
          ...(weaponsFiredFromArm !== undefined ? { weaponsFiredFromArm } : {}),
          attackerRanThisTurn:
            args.attackerRanThisTurn ??
            attackerState?.movementThisTurn === MovementType.Run,
          attackerJumpedThisTurn:
            args.attackerJumpedThisTurn ??
            attackerState?.movementThisTurn === MovementType.Jump,
          elevationContext: args.elevationContext,
          terrainContext: args.terrainContext,
        },
      );

      // Sequenced play refuses an illegal declaration by appending nothing.
      // Report that as a refusal and keep the draft so the player can edit it.
      // A spent physical limit appends only a lock, and legacy play appends a
      // rejection record: both are authoritative history, so return the
      // session. Clear the draft only when the attacker can no longer use it.
      const nextSession = args.interactiveSession.getSession();
      const outcome = classifyPhysicalCommit(
        baseSession,
        nextSession,
        args.attackerId,
      );
      if (outcome === PhysicalCommitOutcome.Unchanged) return null;
      if (outcome !== PhysicalCommitOutcome.Rejected) {
        set({ physicalAttackPlan: EMPTY_PHYSICAL_PLAN });
      }
      return nextSession;
    },
  }),
);

export enum PhysicalCommitOutcome {
  /** No event appended: the engine refused the declaration. */
  Unchanged = 'unchanged',
  /** A `PhysicalAttackDeclared` for the attacker was appended. */
  Declared = 'declared',
  /** Only a `PhysicalAttackLocked` for the attacker: its limit was spent. */
  Locked = 'locked',
  /** Other events only, such as a legacy rejection record. */
  Rejected = 'rejected',
}

/** Classifies a physical commit by the events the engine appended. */
export function classifyPhysicalCommit(
  before: IGameSession,
  after: IGameSession,
  attackerId: string,
): PhysicalCommitOutcome {
  const appended = after.events.slice(before.events.length);
  if (appended.length === 0) return PhysicalCommitOutcome.Unchanged;
  if (
    appended.some(
      (event) =>
        event.type === GameEventType.PhysicalAttackDeclared &&
        (event.payload as IPhysicalAttackDeclaredPayload).attackerId ===
          attackerId,
    )
  ) {
    return PhysicalCommitOutcome.Declared;
  }
  if (
    appended.some(
      (event) =>
        event.type === GameEventType.PhysicalAttackLocked &&
        (event.payload as IAttackLockedPayload).unitId === attackerId,
    )
  ) {
    return PhysicalCommitOutcome.Locked;
  }
  return PhysicalCommitOutcome.Rejected;
}

function explicitWeaponsFiredFromArmForCommit(
  attackType: PhysicalAttackType,
  limb: PhysicalOrderLimb | null,
  args: ICommitPhysicalAttackArgs,
): readonly string[] | undefined {
  if (
    attackType === 'thrash' ||
    attackType === 'grapple' ||
    attackType === 'leg-attack' ||
    attackType === 'swarm'
  ) {
    return undefined;
  }
  if (attackType === 'push') {
    if (
      args.weaponsFiredFromLeftArm === undefined &&
      args.weaponsFiredFromRightArm === undefined
    ) {
      return undefined;
    }
    return [
      ...(args.weaponsFiredFromLeftArm ?? []),
      ...(args.weaponsFiredFromRightArm ?? []),
    ];
  }
  if (limb === 'leftArm') return args.weaponsFiredFromLeftArm;
  if (limb === 'rightArm') return args.weaponsFiredFromRightArm;
  return undefined;
}
