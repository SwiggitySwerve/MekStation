import type {
  MovementEnhancementActivationKind,
  StandUpMode,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IRuntimeMovementStateChangedPayload } from '@/types/gameplay/GameSessionMovementEvents';
import type {
  Facing,
  IHexCoordinate,
  MovementType,
} from '@/types/gameplay/HexGridInterfaces';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';
import type { VehicleTurret } from '@/utils/gameplay/vehicleTurretLifecycle';

import { getHeatMovementPenalty } from '@/constants/heat';
import {
  GamePhase,
  GameStatus,
  LockState,
} from '@/types/gameplay/GameSessionInterfaces';
import { MovementType as MovementTypeEnum } from '@/types/gameplay/HexGridInterfaces';
import { hasEjectionSystem } from '@/utils/gameplay/ejection';
import { createUnitEjectedEvent } from '@/utils/gameplay/gameEvents';
import {
  activateMovementEnhancement as activateMovementEnhancementAction,
  attemptStandUp as attemptStandUpAction,
  declarePhysicalAttack,
  goProne as goProneAction,
  requestSpot as requestSpotAction,
  pivotVehicleTurret,
  torsoTwist as torsoTwistAction,
  type IPhysicalAttackContext,
} from '@/utils/gameplay/gameSession';
import {
  canActInPhysicalAttack,
  lockPhysicalAttack,
} from '@/utils/gameplay/gameSessionCore';
import { declarePlayerWithdrawal } from '@/utils/gameplay/morale';
import {
  getMaxMP,
  getStandingCost,
  resolveRuntimeMovementCapability,
} from '@/utils/gameplay/movement';
import {
  physicalAttackDeclarationsForTurn,
  type PhysicalAttackLimb,
  type PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks';
import { buildPhysicalTerrainContext } from '@/utils/gameplay/physicalAttacks/terrain';
import { physicalAttackLimit } from '@/utils/gameplay/physicalTiming';
import { representedUnitImmobileReason } from '@/utils/gameplay/unitImmobility';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';
import { entryAt } from '@/utils/indexed';

import type { IApplyMovementInput } from './InteractiveSession.actions.movement';
import type { IInteractiveSessionRuntimeContext } from './InteractiveSession.runtime';

import {
  applyInteractiveSessionAttack,
  applyInteractiveSessionMovement,
  applyInteractiveSessionRuntimeMovementState,
  applyInteractiveSessionVolley,
  type IVolleyGroup,
} from './InteractiveSession.actions';
import {
  d6RollerForInteractiveSessionResolvers,
  diceRollerForInteractiveSessionResolvers,
  elevationDifferenceBetweenInteractiveSessionUnits,
  physicalContextByInteractiveSessionUnit,
  tryFinalizeAndPublishInteractiveSession,
} from './InteractiveSession.lifecycle';
import { buildJumpJetAttackSessionContext } from './InteractiveSession.physicalAttackContext';
import { appendAndPersistInteractiveSessionEvent } from './InteractiveSession.sessionEvents';

export type ApplyMovementArgs = [
  unitId: string,
  to: IHexCoordinate,
  facing: Facing,
  movementType: MovementType,
  path?: readonly IHexCoordinate[],
  standUpMode?: StandUpMode,
  options?: {
    readonly hullDownEntryAttempt?: boolean;
    readonly goProneAttempt?: boolean;
  } & Pick<IApplyMovementInput, 'backward' | 'backwardHexes'>,
];

export type IInteractiveSessionPhysicalAttackOptions = Partial<
  Pick<
    IPhysicalAttackContext,
    | 'attackerTonnage'
    | 'targetTonnage'
    | 'pilotingSkill'
    | 'hexesMoved'
    | 'attackerUnitType'
    | 'attackerMovementMode'
    | 'optionalRules'
    | 'targetUnitType'
    | 'arm'
    | 'twoHandedZweihander'
    | 'selectedINarcPod'
    | 'weaponsFiredFromArm'
    | 'attackerRanThisTurn'
    | 'attackerJumpedThisTurn'
    | 'elevationContext'
    | 'terrainContext'
  >
>;

export function applyInteractiveSessionMovementCommand(
  context: IInteractiveSessionRuntimeContext,
  ...args: ApplyMovementArgs
): void {
  const [unitId, to, facing, movementType, path, standUpMode, options] = args;
  context.setSession(
    applyInteractiveSessionMovement({
      session: context.getSession(),
      grid: context.grid,
      movementByUnit: context.movementByUnit,
      unitId,
      to,
      facing,
      movementType,
      path,
      standUpMode,
      hullDownEntryAttempt: options?.hullDownEntryAttempt,
      goProneAttempt: options?.goProneAttempt,
      backward: options?.backward,
      backwardHexes: options?.backwardHexes,
      diceRoller: diceRollerForInteractiveSessionResolvers(context),
    }),
  );
  tryFinalizeAndPublishInteractiveSession(context);
}

export function attemptInteractiveSessionStandUp(
  context: IInteractiveSessionRuntimeContext,
  unitId: string,
  mode?: StandUpMode,
): void {
  const session = context.getSession();
  if (session.currentState.status !== GameStatus.Active) return;
  if (session.currentState.phase !== GamePhase.Movement) return;

  const unit = session.currentState.units[unitId];
  if (
    !unit ||
    !unit.prone ||
    unit.destroyed ||
    unit.isStuck === true ||
    unit.lockState === LockState.Locked ||
    unit.lockState === LockState.Revealed ||
    representedUnitImmobileReason(unit) !== null
  ) {
    return;
  }

  const rawCapability = context.movementByUnit.get(unitId);
  const movementCapability = rawCapability
    ? (resolveRuntimeMovementCapability(unit, rawCapability) ?? rawCapability)
    : undefined;
  if (movementCapability) {
    const heatPenalty = getHeatMovementPenalty(unit.heat);
    const maxGroundMp = Math.max(
      getMaxMP(movementCapability, MovementTypeEnum.Walk, heatPenalty),
      getMaxMP(movementCapability, MovementTypeEnum.Run, heatPenalty),
    );
    if (maxGroundMp < getStandingCost(movementCapability, mode ?? 'normal')) {
      return;
    }
  }

  context.setSession(
    attemptStandUpAction(
      session,
      unitId,
      diceRollerForInteractiveSessionResolvers(context),
      mode,
      movementCapability,
      context.grid,
    ),
  );
  tryFinalizeAndPublishInteractiveSession(context);
}

export function goInteractiveSessionProne(
  context: IInteractiveSessionRuntimeContext,
  unitId: string,
): void {
  context.setSession(goProneAction(context.getSession(), unitId));
  tryFinalizeAndPublishInteractiveSession(context);
}

export function activateInteractiveSessionMovementEnhancement(
  context: IInteractiveSessionRuntimeContext,
  unitId: string,
  enhancement: MovementEnhancementActivationKind,
): void {
  context.setSession(
    activateMovementEnhancementAction(
      context.getSession(),
      unitId,
      enhancement,
    ),
  );
  tryFinalizeAndPublishInteractiveSession(context);
}

export function pivotInteractiveSessionTurret(
  context: IInteractiveSessionRuntimeContext,
  unitId: string,
  facing: Facing,
  turret?: VehicleTurret,
): void {
  const session = context.getSession();
  const next = pivotVehicleTurret(session, unitId, facing, turret);
  if (next === session) return;
  context.setSession(next);
  tryFinalizeAndPublishInteractiveSession(context);
}

export function twistInteractiveSessionTorso(
  context: IInteractiveSessionRuntimeContext,
  unitId: string,
  secondaryFacing: Facing,
): void {
  context.setSession(
    torsoTwistAction(context.getSession(), unitId, secondaryFacing),
  );
  tryFinalizeAndPublishInteractiveSession(context);
}

export function applyInteractiveSessionRuntimeMovementStateCommand(
  context: IInteractiveSessionRuntimeContext,
  unitId: string,
  patch: Omit<IRuntimeMovementStateChangedPayload, 'unitId'>,
): void {
  context.setSession(
    applyInteractiveSessionRuntimeMovementState({
      session: context.getSession(),
      unitId,
      patch,
      diceRoller: d6RollerForInteractiveSessionResolvers(context),
      tonnageByUnit: context.tonnageByUnit,
    }),
  );
  tryFinalizeAndPublishInteractiveSession(context);
}

export function applyInteractiveSessionAttackCommand(
  context: IInteractiveSessionRuntimeContext,
  attackerId: string,
  targetId: string,
  weaponIds: readonly string[],
  weaponModesByWeaponId?: Readonly<Record<string, WeaponFireMode>>,
  selectedAMSWeaponIds?: Readonly<Record<string, string>>,
): void {
  const targetUnit = context.getSession().currentState.units[targetId];
  context.setSession(
    applyInteractiveSessionAttack({
      session: context.getSession(),
      weaponsByUnit: context.weaponsByUnit,
      attackerId,
      targetId,
      weaponIds,
      weaponModesByWeaponId,
      selectedAMSWeaponIds,
      grid: context.grid,
      targetHex: targetUnit?.position,
    }),
  );
  tryFinalizeAndPublishInteractiveSession(context);
}

/**
 * Composed-volley commit (change `attack-phase-intent-composer`, design D2):
 * declares one attack group per target, primary first, then locks the
 * attacker once — an empty `groups` array is the explicit Hold Fire
 * (lock-only, no declarations). Per-group target hexes resolve from live
 * unit positions inside the volley action.
 */
export function applyInteractiveSessionVolleyCommand(
  context: IInteractiveSessionRuntimeContext,
  attackerId: string,
  groups: readonly IVolleyGroup[],
): void {
  context.setSession(
    applyInteractiveSessionVolley(
      {
        session: context.getSession(),
        weaponsByUnit: context.weaponsByUnit,
        attackerId,
        grid: context.grid,
      },
      groups,
    ),
  );
  tryFinalizeAndPublishInteractiveSession(context);
}

export function applyInteractiveSessionPhysicalAttackCommand(
  context: IInteractiveSessionRuntimeContext,
  attackerId: string,
  targetId: string,
  attackType: PhysicalAttackType,
  limb?: PhysicalAttackLimb,
  options: IInteractiveSessionPhysicalAttackOptions = {},
): void {
  const session = context.getSession();
  if (!canActInPhysicalAttack(session, attackerId)) return;

  const baseContext =
    physicalContextByInteractiveSessionUnit(context).get(attackerId);
  if (!baseContext) return;

  const elevationDifference = elevationDifferenceBetweenInteractiveSessionUnits(
    context,
    attackerId,
    targetId,
  );
  const target = session.currentState.units[targetId];
  const attacker = entryAt(session.currentState.units, attackerId);
  // A jump jet attack counts working jets, not the wing's MP.
  const movement = resolveRuntimeMovementCapability(
    attacker,
    context.movementByUnit.get(attackerId),
  );
  const attackContext: IPhysicalAttackContext = {
    ...baseContext,
    ...buildJumpJetAttackSessionContext({
      attackType,
      limb,
      baseContext,
      elevationDifference,
      jumpMP: movement?.workingJumpJetMP ?? movement?.jumpMP ?? 0,
    }),
    elevationDifference,
    ...(target && {
      terrainContext: buildPhysicalTerrainContext(
        attacker,
        target,
        context.grid,
      ),
    }),
    ...options,
    limb,
    targetMovementComplete: true,
  };

  const allowedPhysicalAttacks = physicalAttackLimit(
    session.currentState,
    attacker,
    attackContext.pilotAbilities ?? attacker.abilities,
  );
  const priorDeclarations = physicalAttackDeclarationsForTurn(
    session.events,
    session.currentState.turn,
    attackerId,
  ).length;
  if (priorDeclarations >= allowedPhysicalAttacks) {
    context.setSession(lockPhysicalAttack(session, attackerId));
    tryFinalizeAndPublishInteractiveSession(context);
    return;
  }

  const declared = declarePhysicalAttack(
    session,
    attackerId,
    targetId,
    attackType,
    attackContext,
  );
  const declarationCount = physicalAttackDeclarationsForTurn(
    declared.events,
    declared.currentState.turn,
    attackerId,
  ).length;
  context.setSession(
    declarationCount >= allowedPhysicalAttacks
      ? lockPhysicalAttack(declared, attackerId)
      : declared,
  );
  tryFinalizeAndPublishInteractiveSession(context);
}

export function completeInteractiveSessionPhysicalAttackCommand(
  context: IInteractiveSessionRuntimeContext,
  unitId: string,
): void {
  context.setSession(lockPhysicalAttack(context.getSession(), unitId));
  tryFinalizeAndPublishInteractiveSession(context);
}

export function requestInteractiveSessionSpot(
  context: IInteractiveSessionRuntimeContext,
  unitId: string,
  targetId: string,
): void {
  context.setSession(requestSpotAction(context.getSession(), unitId, targetId));
  tryFinalizeAndPublishInteractiveSession(context);
}

export function declareInteractiveSessionWithdrawal(
  context: IInteractiveSessionRuntimeContext,
  unitId: string,
  edge: 'north' | 'south' | 'east' | 'west',
): void {
  context.setSession(
    declarePlayerWithdrawal(context.getSession(), unitId, edge),
  );
  tryFinalizeAndPublishInteractiveSession(context);
}

export function ejectInteractiveSessionUnit(
  context: IInteractiveSessionRuntimeContext,
  unitId: string,
): void {
  const session = context.getSession();
  if (session.currentState.status !== GameStatus.Active) return;

  const unit = session.currentState.units[unitId];
  if (!unit || !getUnitOperability(unit).onField || !hasEjectionSystem(unit))
    return;

  appendAndPersistInteractiveSessionEvent(
    context,
    createUnitEjectedEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      session.currentState.phase,
      unitId,
      'player_declared',
    ),
  );
  tryFinalizeAndPublishInteractiveSession(context);
}
