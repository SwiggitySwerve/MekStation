import type { IPhysicalAttackPlan } from '@/lib/battle-session/planning/plannedOrders';
import type { ISelectedUnitProjection } from '@/lib/battle-session/planning/selectedUnit';
import type { ICommitPhysicalAttackArgs } from '@/stores/useGameplayStore.combatFlows';

import { selectPhysicalWeaponUsage } from '@/lib/battle-session/planning/selectPhysicalWeaponUsage';
import {
  classifyPhysicalCommit,
  PhysicalCommitOutcome,
} from '@/stores/useGameplayStore.physicalAttackPlan';
import {
  MovementType,
  type IGameSession,
  type IHexGrid,
  type IUnitGameState,
} from '@/types/gameplay';
import { iNarcPodTargetKey } from '@/utils/gameplay/specialWeaponMechanics';

import type { MeleeTarget } from './PhysicalAttackPanel.renderers';

import { attackTypeLabel } from './PhysicalAttackPanel.helpers';
import {
  buildOptionalElevationContext,
  buildOptionalTerrainContext,
  findSessionUnit,
} from './PhysicalAttackPanel.model';

interface PhysicalAttackCommitArgs {
  selected: ISelectedUnitProjection | null;
  session: IGameSession | null;
  targetState: IUnitGameState | null;
  physicalGrid: IHexGrid | null;
  physicalAttackPlan: IPhysicalAttackPlan;
  interactiveSession: ICommitPhysicalAttackArgs['interactiveSession'] | null;
  attackerTonnage: number;
  /** Omitted: the commit store's stand-in applies. */
  targetTonnage?: number;
  attackerWeapons?: ICommitPhysicalAttackArgs['attackerWeapons'];
  commitPhysicalAttack: (
    args: ICommitPhysicalAttackArgs,
  ) => IGameSession | null;
  meleeTargets: readonly MeleeTarget[];
  selectedMeleeTarget: MeleeTarget | null;
}

/** A not-declared notice, kept with the attacker it was raised for. */
export interface IAttackerNotice {
  readonly message: string;
  readonly attackerId: string;
}

export interface PhysicalAttackCommitResult {
  nextSession: IGameSession | null;
  summary: string | null;
  /** Set when the engine refused the declaration; the draft stays editable. */
  refusal: string | null;
  /** Set when the engine locked the attacker without declaring the attack. */
  notice: string | null;
}

/**
 * Identifies what a draft would declare. The panel sends a draft at most once
 * per session snapshot, so a repeated press cannot declare the order twice.
 */
export function physicalDeclarationKey(plan: IPhysicalAttackPlan): string {
  return JSON.stringify([
    plan.targetUnitId,
    plan.attackType,
    plan.limb,
    plan.twoHandedZweihander,
    plan.selectedINarcPod ? iNarcPodTargetKey(plan.selectedINarcPod) : null,
  ]);
}

export function commitPhysicalAttackSelection({
  selected,
  session,
  targetState,
  physicalGrid,
  physicalAttackPlan,
  interactiveSession,
  attackerTonnage,
  targetTonnage,
  attackerWeapons,
  commitPhysicalAttack,
  meleeTargets,
  selectedMeleeTarget,
}: PhysicalAttackCommitArgs): PhysicalAttackCommitResult {
  const commitArgs = buildCommitArgs({
    selected,
    session,
    targetState,
    physicalGrid,
    physicalAttackPlan,
    interactiveSession,
    attackerTonnage,
    targetTonnage,
    attackerWeapons,
  });
  if (!commitArgs) {
    return { nextSession: null, summary: null, refusal: null, notice: null };
  }

  const describeArgs = {
    physicalAttackPlan,
    meleeTargets,
    selectedMeleeTarget,
  };
  const baseSession = commitArgs.interactiveSession.getSession();
  const nextSession = commitPhysicalAttack(commitArgs);
  if (!nextSession) {
    return {
      nextSession: null,
      summary: null,
      refusal: refusedPhysicalAttackMessage(describeArgs),
      notice: null,
    };
  }
  switch (
    classifyPhysicalCommit(baseSession, nextSession, commitArgs.attackerId)
  ) {
    case PhysicalCommitOutcome.Locked:
      return {
        nextSession,
        summary: null,
        refusal: null,
        notice: lockedPhysicalAttackMessage(describeArgs),
      };
    case PhysicalCommitOutcome.Rejected:
      return {
        nextSession,
        summary: null,
        refusal: rejectedPhysicalAttackMessage(describeArgs),
        notice: null,
      };
    default:
      return {
        nextSession,
        summary: committedPhysicalAttackSummary(describeArgs),
        refusal: null,
        notice: null,
      };
  }
}

function buildCommitArgs({
  selected,
  session,
  targetState,
  physicalGrid,
  physicalAttackPlan,
  interactiveSession,
  attackerTonnage,
  targetTonnage,
  attackerWeapons,
}: Omit<
  PhysicalAttackCommitArgs,
  'commitPhysicalAttack' | 'meleeTargets' | 'selectedMeleeTarget'
>): ICommitPhysicalAttackArgs | null {
  // No target state: none planned, or fog hides it from the viewer.
  if (!interactiveSession || !selected || !targetState) return null;

  const targetUnit = findSessionUnit(session, physicalAttackPlan.targetUnitId);
  const resolvedWeapons =
    attackerWeapons ?? interactiveSession.getUnitWeapons?.(selected.id);
  const { eligibility: attackerWeaponUsage } = selectPhysicalWeaponUsage(
    selected,
    session,
    resolvedWeapons,
  );
  return {
    interactiveSession,
    attackerId: selected.id,
    attackerPiloting: selected.unit.piloting,
    attackerTonnage,
    targetTonnage,
    attackerUnitType: selected.unit.unitType,
    attackerMovementMode: selected.unit.movementMode,
    optionalRules: session?.config.optionalRules,
    targetUnitType: targetUnit?.unitType,
    hexesMoved: selected.state.hexesMovedThisTurn,
    attackerWeapons: resolvedWeapons,
    weaponsFiredFromLeftArm: attackerWeaponUsage.weaponsFiredFromLeftArm,
    weaponsFiredFromRightArm: attackerWeaponUsage.weaponsFiredFromRightArm,
    attackerRanThisTurn: selected.state.movementThisTurn === MovementType.Run,
    attackerJumpedThisTurn:
      selected.state.movementThisTurn === MovementType.Jump,
    elevationContext: buildOptionalElevationContext({
      selected,
      targetState,
      physicalGrid,
      targetUnit,
    }),
    terrainContext: buildOptionalTerrainContext({
      selected,
      targetState,
      physicalGrid,
    }),
  };
}

type PhysicalAttackDescriptionArgs = Pick<
  PhysicalAttackCommitArgs,
  'physicalAttackPlan' | 'meleeTargets' | 'selectedMeleeTarget'
>;

function describePhysicalAttack({
  physicalAttackPlan,
  meleeTargets,
  selectedMeleeTarget,
}: PhysicalAttackDescriptionArgs): string {
  const target = meleeTargets.find((t) => t.id === selectedMeleeTarget?.id);
  const label = attackTypeLabel(
    physicalAttackPlan.attackType ?? 'punch',
    physicalAttackPlan.limb ?? undefined,
  );
  // Picking a club up is aimed at no one.
  return physicalAttackPlan.attackType === 'find-club'
    ? label
    : `${label} vs ${target?.name ?? 'target'}`;
}

function committedPhysicalAttackSummary(
  args: PhysicalAttackDescriptionArgs,
): string {
  return `Declared ${describePhysicalAttack(args)}`;
}

function refusedPhysicalAttackMessage(
  args: PhysicalAttackDescriptionArgs,
): string {
  return `${describePhysicalAttack(args)} was not accepted: it is not legal for this unit right now. Your draft is kept; change the target or attack, or pass.`;
}

function lockedPhysicalAttackMessage(
  args: PhysicalAttackDescriptionArgs,
): string {
  return `${describePhysicalAttack(args)} was not declared: this unit has no physical attacks left this turn, so its physical attacks are now complete.`;
}

function rejectedPhysicalAttackMessage(
  args: PhysicalAttackDescriptionArgs,
): string {
  return `${describePhysicalAttack(args)} was rejected; the event log shows why. Your draft is kept; change the target or attack, or pass.`;
}

export function applyPhysicalAttackCommitResult(
  result: PhysicalAttackCommitResult,
  setSession: (session: IGameSession) => void,
  setCommittedSummary: (summary: string) => void,
  setRefusal: (refusal: string | null) => void = () => undefined,
  setNotice: (notice: string | null) => void = () => undefined,
): void {
  if (result.nextSession) setSession(result.nextSession);
  if (result.summary) setCommittedSummary(result.summary);
  setRefusal(result.refusal);
  setNotice(result.notice);
}
