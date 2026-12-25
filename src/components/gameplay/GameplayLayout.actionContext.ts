import type { IPlannedMovement } from '@/lib/battle-session/planning/plannedOrders';
import type {
  IGameSession,
  IHex,
  IHexGrid,
  IMovementCapability,
  IMovementRangeHex,
  ITacticalCommandContext,
  IUnitGameState,
} from '@/types/gameplay';
import type { IPhysicalAttackOption } from '@/utils/gameplay/physicalAttacks/types';

import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { isInFlight } from '@/utils/gameplay/aerospace/flightState';
import {
  infantryAltitudeControl,
  landingHexFull,
} from '@/utils/gameplay/movement/altitudeOrder';
import {
  hasWorkingMASC,
  hasWorkingSupercharger,
} from '@/utils/gameplay/movement/movementBoosterState';
import { spotRefusal } from '@/utils/gameplay/spotRefusal';
import { isPhaseActivationEligible } from '@/utils/gameplay/unitOperability';

import type { ICommandPreviewInputs } from './TacticalActionDock';
import type { ICommandRegistryContext } from './TacticalActionDock/useCommandRegistry';

import { smallUnitKind } from './SmallUnitStatus';

interface BuildTacticalActionContextParams {
  readonly session: IGameSession;
  readonly grid: IHexGrid | null;
  readonly selectedUnitId: string | null;
  readonly activeTargetId: string | null;
  readonly focusedTargetId: string | null;
  readonly commandPreviewInputs: ICommandPreviewInputs;
  readonly movementProjectionByHex: Readonly<Record<string, IMovementRangeHex>>;
  readonly physicalAttackTargetId: string | null;
  readonly physicalAttackOptionsByTargetId: Readonly<
    Record<string, readonly IPhysicalAttackOption[]>
  >;
  readonly phase: ITacticalCommandContext['phase'];
  readonly canAct: boolean;
  readonly selectedUnit: IUnitGameState | null;
  readonly selectedUnitMapHex: IHex | null;
  readonly plannedMovement: IPlannedMovement | null;
  readonly selectedStandUpImpossibleReason: string | undefined;
  readonly optionalRules?: readonly string[];
  readonly selectedMovementCapability: IMovementCapability | null;
}

export function buildTacticalActionContext({
  session,
  grid,
  selectedUnitId,
  activeTargetId,
  focusedTargetId,
  commandPreviewInputs,
  movementProjectionByHex,
  physicalAttackTargetId,
  physicalAttackOptionsByTargetId,
  phase,
  canAct,
  selectedUnit,
  selectedUnitMapHex,
  plannedMovement,
  selectedStandUpImpossibleReason,
  optionalRules,
  selectedMovementCapability,
}: BuildTacticalActionContextParams): ICommandRegistryContext {
  const smallKind = smallUnitKind(selectedUnit ?? undefined);
  const spotTargetId = activeTargetId ?? focusedTargetId;
  const cannotSpot = selectedUnitId
    ? spotRefusal(session, selectedUnitId, spotTargetId, grid)
    : null;
  return {
    // Keep inspection selection, but offer unit commands only to live actors.
    activeUnitId: isPhaseActivationEligible(selectedUnit ?? undefined, phase)
      ? selectedUnitId
      : null,
    selectedUnitId,
    targetUnitId: activeTargetId ?? null,
    focusedTargetUnitId: focusedTargetId,
    targetCombatProjection: getTargetCombatProjection(
      activeTargetId,
      commandPreviewInputs,
    ),
    combatProjectionByTargetId: commandPreviewInputs.combatInfoByTargetId,
    targetMovementProjection: commandPreviewInputs.movementInfo ?? null,
    movementProjectionByHex,
    targetPhysicalAttackOptions: getTargetPhysicalAttackOptions(
      physicalAttackTargetId,
      physicalAttackOptionsByTargetId,
    ),
    physicalAttackOptionsByTargetId,
    hoveredHex: null,
    phase,
    canAct,
    activeUnitProne: selectedUnit?.prone ?? false,
    activeUnitHullDown: selectedUnit?.hullDown ?? false,
    activeUnitLockState: selectedUnit?.lockState,
    activeUnitHeat: selectedUnit?.heat ?? 0,
    activeUnitMpSpentBeforeFall: selectedUnit?.movingOnAfterFall?.mpSpent,
    activeUnitHasPlannedMovement: hasPlannedMovement(
      plannedMovement,
      selectedUnit,
    ),
    activeUnitHasMASC: selectedUnit ? hasWorkingMASC(selectedUnit) : false,
    activeUnitHasSupercharger: selectedUnit
      ? hasWorkingSupercharger(selectedUnit)
      : false,
    activeUnitVibroClawCount: getVibroClawCount(selectedUnit),
    activeUnitConversionMode: selectedUnit?.conversionMode,
    activeUnitVehicleMotionType: getVehicleMotionType(selectedUnit),
    activeUnitVehicleAltitude: getVehicleAltitude(selectedUnit),
    activeUnitInfantryAltitude: selectedUnit
      ? infantryAltitudeControl(selectedUnit, selectedMovementCapability)
      : undefined,
    activeUnitAltitudeMpSpent: selectedUnit?.pendingAltitudeControlMpCost,
    activeUnitLandingHexFull:
      !!selectedUnit &&
      !!grid &&
      landingHexFull(selectedUnit, session.currentState.units, grid),
    activeUnitProtoGlider: getProtoGliderState(selectedUnit),
    activeUnitProtoAltitude: getProtoAltitude(selectedUnit),
    activeUnitLamAirMekAltitude: selectedUnit?.lamAirMekAltitude,
    activeUnitTerrain: selectedUnitMapHex?.terrain,
    activeUnitElevation: selectedUnitMapHex?.elevation,
    ...(cannotSpot ? { activeUnitSpotRefusal: cannotSpot } : {}),
    ...(selectedUnitId &&
    cannotSpot &&
    !spotRefusal(session, selectedUnitId, null)
      ? { activeUnitSpotTargetRefused: true }
      : {}),
    ...(smallKind ? { activeUnitSmallKind: smallKind } : {}),
    ...(isInFlight(selectedUnit ?? undefined)
      ? { activeUnitInFlight: true }
      : {}),
    activeUnitInfantryMounted: selectedUnit?.infantryMounted,
    activeUnitInfantryMountHeight: selectedUnit?.infantryMountHeight,
    activeUnitStandUpImpossibleReason: selectedStandUpImpossibleReason,
    activeUnitComponentDamage: selectedUnit?.componentDamage,
    activeUnitGyroType: selectedUnit?.gyroType,
    activeUnitDestroyedLocations: selectedUnit?.destroyedLocations,
    optionalRules,
    movementCapability: selectedMovementCapability,
  };
}

function getTargetCombatProjection(
  activeTargetId: string | null,
  commandPreviewInputs: ICommandPreviewInputs,
): ITacticalCommandContext['targetCombatProjection'] {
  if (!activeTargetId) return null;
  return (
    commandPreviewInputs.combatInfoByTargetId?.[activeTargetId] ??
    commandPreviewInputs.combatInfo ??
    null
  );
}

function getTargetPhysicalAttackOptions(
  targetUnitId: string | null,
  optionsByTargetId: Readonly<Record<string, readonly IPhysicalAttackOption[]>>,
): readonly IPhysicalAttackOption[] | null {
  if (!targetUnitId) return null;
  return optionsByTargetId[targetUnitId] ?? null;
}

function hasPlannedMovement(
  plannedMovement: IPlannedMovement | null,
  selectedUnit: IUnitGameState | null,
): boolean {
  return Boolean(
    plannedMovement &&
    (!plannedMovement.unitId || plannedMovement.unitId === selectedUnit?.id),
  );
}

// Vibro-claw count for the equipment-reality gate on the vibro-claw
// physical command (0 for non-squads and claw-less squads — the command
// builder drops the button entirely, per battle-armor-combat's
// "UI MUST hide" clause).
function getVibroClawCount(selectedUnit: IUnitGameState | null): number {
  if (selectedUnit?.combatState?.kind !== 'squad') return 0;
  const squad = selectedUnit.combatState.state;
  return squad.hasVibroClaws ? squad.vibroClawCount : 0;
}

function getVehicleMotionType(
  selectedUnit: IUnitGameState | null,
): ITacticalCommandContext['activeUnitVehicleMotionType'] {
  if (selectedUnit?.combatState?.kind !== 'vehicle') return undefined;
  return selectedUnit.combatState.state.motionType;
}

function getVehicleAltitude(
  selectedUnit: IUnitGameState | null,
): number | undefined {
  if (selectedUnit?.combatState?.kind !== 'vehicle') return undefined;
  return selectedUnit.combatState.state.altitude ?? 0;
}

function getProtoGliderState(
  selectedUnit: IUnitGameState | null,
): boolean | undefined {
  if (selectedUnit?.combatState?.kind !== 'proto') return undefined;
  return selectedUnit.combatState.state.chassisType === ProtoChassis.GLIDER;
}

function getProtoAltitude(
  selectedUnit: IUnitGameState | null,
): number | undefined {
  if (selectedUnit?.combatState?.kind !== 'proto') return undefined;
  return selectedUnit.combatState.state.altitude ?? 0;
}
