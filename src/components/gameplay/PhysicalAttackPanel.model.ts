import type { IPhysicalAttackPlan } from '@/lib/battle-session/planning/plannedOrders';
import type { ISelectedUnitProjection } from '@/lib/battle-session/planning/selectedUnit';
import type { ICommitPhysicalAttackArgs } from '@/stores/useGameplayStore.physicalAttackPlan';
import type {
  IPhysicalAttackInput,
  IPhysicalAttackOption,
  PhysicalOrderLimb,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks/types';

import { selectPhysicalWeaponUsage } from '@/lib/battle-session/planning/selectPhysicalWeaponUsage';
import {
  LockState,
  MovementType,
  type IGameSession,
  type IHexGrid,
  type IINarcPodState,
  type IUnitGameState,
} from '@/types/gameplay';
import { chainWhipInputFields } from '@/utils/gameplay/chainWhipHold';
import { coordToKey, hexDistance } from '@/utils/gameplay/hexMath';
import { lostLocations } from '@/utils/gameplay/legDamage';
import { limbsOfOrder } from '@/utils/gameplay/physicalAttacks/bothArms';
import { carriedWeaponLimb } from '@/utils/gameplay/physicalAttacks/carriedWeapons';
import { physicalAttackCircumstances } from '@/utils/gameplay/physicalAttacks/circumstances';
import { computePushDisplacement } from '@/utils/gameplay/physicalAttacks/displacementOutcomeValidation';
import {
  buildPhysicalElevationContext,
  physicalAttackUnitHeight,
} from '@/utils/gameplay/physicalAttacks/elevation';
import { getEligiblePhysicalAttacks } from '@/utils/gameplay/physicalAttacks/eligibility';
import { physicalAttackPushDestinationValid } from '@/utils/gameplay/physicalAttacks/pushDestination';
import { physicalFlightFacts } from '@/utils/gameplay/physicalAttacks/targetFlight';
import { buildPhysicalTerrainContext } from '@/utils/gameplay/physicalAttacks/terrain';
import { isZweihanderPhysicalAttackType } from '@/utils/gameplay/physicalAttacks/types';
import { isAirborneVTOLOrWiGEForPhysicalAttack } from '@/utils/gameplay/physicalAttacks/unitState';
import { isAdjacentEnemy } from '@/utils/gameplay/physicalTiming';
import { hasSPA } from '@/utils/gameplay/spaModifiers';
import {
  buildINarcPodBrushOffTargetOptions,
  iNarcPodTargetKey,
} from '@/utils/gameplay/specialWeaponMechanics';

import type { PhysicalAttackIntent } from './PhysicalAttackPanel';
import type { MeleeTarget } from './PhysicalAttackPanel.renderers';

import { EMPTY_DAMAGE, intentVariantFor } from './PhysicalAttackPanel.helpers';
import {
  NEVER_HIDDEN,
  type PhysicalTargetHidden,
} from './PhysicalAttackPanel.visibility';

type PhysicalGrid = IHexGrid;

interface PhysicalAttackProjectionArgs {
  selected: ISelectedUnitProjection | null;
  session: IGameSession | null;
  isHidden?: PhysicalTargetHidden;
}

export function buildMeleeTargets({
  selected,
  session,
  isHidden = NEVER_HIDDEN,
}: PhysicalAttackProjectionArgs): MeleeTarget[] {
  if (!selected || !session) return [];

  const list: MeleeTarget[] = [];
  for (const [unitId, unitState] of Object.entries(
    session.currentState.units,
  )) {
    if (isHidden(unitId)) continue;
    if (!isAdjacentEnemy(selected.state, unitState)) continue;

    const carrierName =
      session.units.find((u) => u.id === unitId)?.name ?? unitId;
    list.push({
      id: unitId,
      carrierUnitId: unitId,
      name: carrierName,
      position: unitState.position,
    });
    list.push(
      ...buildINarcPodBrushOffTargetOptions({
        carrierUnitId: unitId,
        carrierName,
        pods: unitState.iNarcPods,
      }).map((target) => ({
        id: target.id,
        carrierUnitId: target.carrierUnitId,
        name: target.name,
        position: unitState.position,
        selectedINarcPod: target.selectedINarcPod,
      })),
    );
  }
  return list;
}

/**
 * The target a unit need not tap: the only one listed, while the unit has not
 * declared or finished its melee. Listing its attacks stages and sends nothing.
 */
export function soleMeleeTarget(
  selected: ISelectedUnitProjection | null,
  meleeTargets: readonly MeleeTarget[],
): MeleeTarget | undefined {
  return meleeTargets.length === 1 &&
    selected?.state.lockState === LockState.Pending
    ? meleeTargets[0]
    : undefined;
}

export function selectCurrentMeleeTarget(
  meleeTargets: readonly MeleeTarget[],
  physicalAttackPlan: IPhysicalAttackPlan,
): MeleeTarget | null {
  const selectedPodKey = physicalAttackPlan.selectedINarcPod
    ? iNarcPodTargetKey(physicalAttackPlan.selectedINarcPod)
    : undefined;
  return (
    meleeTargets.find((target) =>
      isSelectedMeleeTarget(
        target,
        physicalAttackPlan.targetUnitId,
        selectedPodKey,
      ),
    ) ?? null
  );
}

function isSelectedMeleeTarget(
  target: MeleeTarget,
  targetUnitId: string | null,
  selectedPodKey: string | undefined,
): boolean {
  if (target.carrierUnitId !== targetUnitId) return false;
  if (!target.selectedINarcPod) return selectedPodKey === undefined;
  return selectedPodKey === iNarcPodTargetKey(target.selectedINarcPod);
}

export function selectedINarcPodKeyFor(
  physicalAttackPlan: IPhysicalAttackPlan,
  targetINarcPods: readonly IINarcPodState[],
): string {
  if (physicalAttackPlan.selectedINarcPod) {
    return iNarcPodTargetKey(physicalAttackPlan.selectedINarcPod);
  }
  return targetINarcPods[0] ? iNarcPodTargetKey(targetINarcPods[0]) : '';
}

export function findPhysicalAttackTargetState(
  session: IGameSession | null,
  targetUnitId: string | null,
  isHidden: PhysicalTargetHidden = NEVER_HIDDEN,
): IUnitGameState | null {
  if (!session || !targetUnitId || isHidden(targetUnitId)) return null;
  return session.currentState.units[targetUnitId] ?? null;
}

/**
 * Stand-in weight when the engine has no entry, matching the engine's own
 * attacker default (`buildEnginePhysicalContext`).
 */
const PHYSICAL_ATTACK_STAND_IN_TONNAGE = 65;

export interface IPhysicalAttackTonnages {
  readonly attackerTonnage: number;
  readonly targetTonnage: number;
}

/**
 * The panel's one tonnage owner. Weights come from the engine's tonnage map
 * (`InteractiveSession.getUnitTonnage`, the entries the physical command
 * resolves with), so row, forecast and commit agree. A missing entry uses
 * the stand-in.
 */
export function resolvePhysicalAttackTonnages({
  interactiveSession,
  attackerId,
  targetId,
}: {
  readonly interactiveSession: Pick<
    ICommitPhysicalAttackArgs['interactiveSession'],
    'getUnitTonnage'
  > | null;
  readonly attackerId: string | undefined;
  readonly targetId: string | null;
}): IPhysicalAttackTonnages {
  const engineTonnage = (unitId: string | null | undefined) =>
    unitId ? interactiveSession?.getUnitTonnage?.(unitId) : undefined;
  return {
    attackerTonnage:
      engineTonnage(attackerId) ?? PHYSICAL_ATTACK_STAND_IN_TONNAGE,
    targetTonnage: engineTonnage(targetId) ?? PHYSICAL_ATTACK_STAND_IN_TONNAGE,
  };
}

interface BuildPhysicalAttackOptionsArgs {
  selected: ISelectedUnitProjection | null;
  targetState: IUnitGameState | null;
  session: IGameSession | null;
  physicalAttackPlan: IPhysicalAttackPlan;
  selectedTargetIsINarcPod: boolean;
  attackerTonnage: number;
  /** Absent in a server battle when the client has no weight for the target. */
  targetTonnage?: number;
  physicalGrid: PhysicalGrid | null;
  attackerWeapons?: ICommitPhysicalAttackArgs['attackerWeapons'];
  /** The engine's jump MP, which limits a DFA on a flying target. */
  attackerJumpMP?: number;
}

export function buildPhysicalAttackOptions({
  selected,
  targetState,
  session,
  physicalAttackPlan,
  selectedTargetIsINarcPod,
  attackerTonnage,
  targetTonnage,
  physicalGrid,
  attackerWeapons,
  attackerJumpMP,
}: BuildPhysicalAttackOptionsArgs): readonly IPhysicalAttackOption[] {
  if (!selected || !targetState) return [];

  const targetUnit = findSessionUnit(session, physicalAttackPlan.targetUnitId);
  const attackerWeaponUsage = selectPhysicalWeaponUsage(
    selected,
    session,
    attackerWeapons,
  );
  const envArgs = { selected, targetState, physicalGrid, targetUnit };
  const projected = getEligiblePhysicalAttacks(
    selected.state,
    targetState,
    {
      attackerTonnage,
      attackerPilotingSkill: selected.state.piloting ?? selected.unit.piloting,
      targetTonnage,
      attackerUnitType: selected.unit.unitType,
      attackerMovementMode: selected.unit.movementMode,
      optionalRules: session?.config.optionalRules,
      targetUnitType: targetUnit?.unitType,
      targetIsINarcPod: selectedTargetIsINarcPod,
      ...attackerWeaponUsage.eligibility,
      limbsUsedThisTurn: undefined,
      attackerJumpMP,
      attackerRanThisTurn: selected.state.movementThisTurn === MovementType.Run,
      attackerJumpedThisTurn:
        selected.state.movementThisTurn === MovementType.Jump,
      elevationContext: buildOptionalElevationContext(envArgs),
      terrainContext: buildOptionalTerrainContext(envArgs),
    },
    session?.currentState,
  );
  return selectedTargetIsINarcPod
    ? projected.filter((option) => option.attackType === 'brush-off')
    : projected;
}

export function buildPhysicalAttackForecastInput({
  selected,
  targetState,
  session,
  physicalAttackPlan,
  selectedTargetIsINarcPod,
  attackerTonnage,
  targetTonnage,
  physicalGrid,
  attackerWeapons,
  attackerJumpMP,
}: BuildPhysicalAttackOptionsArgs): IPhysicalAttackInput | null {
  if (!selected || !physicalAttackPlan.attackType) return null;
  // A planned target the viewer cannot see gets no forecast.
  if (physicalAttackPlan.targetUnitId !== null && !targetState) return null;

  const targetUnit = findSessionUnit(session, physicalAttackPlan.targetUnitId);
  const twoHandedZweihander =
    isZweihanderPhysicalAttackType(physicalAttackPlan.attackType) &&
    physicalAttackPlan.twoHandedZweihander;
  const attackerWeaponUsage = selectPhysicalWeaponUsage(
    selected,
    session,
    attackerWeapons,
  );
  const envArgs = { selected, targetState, physicalGrid, targetUnit };
  const terrain = buildOptionalTerrainContext(envArgs);
  return {
    attackerTonnage,
    targetTonnage,
    pilotingSkill: selected.state.piloting ?? selected.unit.piloting,
    pilotAbilities: selected.state.abilities,
    componentDamage: selected.state.componentDamage ?? EMPTY_DAMAGE,
    attackType: physicalAttackPlan.attackType,
    // The first arm's punch stands for both; the preview adds the other.
    limb:
      limbsOfOrder(physicalAttackPlan.limb ?? undefined)[0] ??
      carriedWeaponLimb(
        selected.state.criticalSlotManifest,
        physicalAttackPlan.attackType,
      ),
    twoHandedZweihander,
    heat: selected.state.heat,
    hasTSM: selected.state.hasTSM,
    hasIndustrialTSM: selected.state.hasIndustrialTSM,
    unitQuirks: selected.state.unitQuirks,
    attackerIsQuad: selected.state.isQuad,
    attackerHeight: physicalAttackUnitHeight(selected.state),
    targetHeight: physicalAttackUnitHeight(targetState),
    attackerProne: selected.state.prone,
    attackerCarriedClub: selected.state.carriedClub,
    limbsInAttackerHex:
      session?.currentState.limbsInHex?.[coordToKey(selected.state.position)],
    attackerHullDown: selected.state.hullDown,
    attackerGrappledTargetId: selected.state.grappledUnitId,
    attackerChainWhipGrappled: selected.state.isChainWhipGrappled,
    ...(targetState && chainWhipInputFields(selected.state, targetState)),
    targetDistance: targetState
      ? hexDistance(selected.state.position, targetState.position)
      : undefined,
    attackerUnitType: selected.unit.unitType,
    attackerMovementMode: selected.unit.movementMode,
    attackerConversionMode: selected.state.conversionMode,
    attackerIsAirborneVTOLOrWiGE: isAirborneVTOLOrWiGEForPhysicalAttack(
      selected.state,
      selected.unit.movementMode,
      terrain?.attackerTerrainFeatures,
    ),
    optionalRules: session?.config.optionalRules,
    attackerDestroyedLocations: lostLocations(selected.state),
    targetUnitType: targetUnit?.unitType,
    targetIsINarcPod: selectedTargetIsINarcPod,
    ...physicalAttackCircumstances(selected.state, targetState),
    hexesMoved: selected.state.hexesMovedThisTurn,
    ...attackerWeaponUsage.forAttack({
      attackType: physicalAttackPlan.attackType,
      limb: physicalAttackPlan.limb,
      twoHandedZweihander,
    }),
    leftLegWeaponFiredThisTurn:
      attackerWeaponUsage.eligibility.leftLegWeaponFiredThisTurn,
    rightLegWeaponFiredThisTurn:
      attackerWeaponUsage.eligibility.rightLegWeaponFiredThisTurn,
    attackerRanThisTurn: selected.state.movementThisTurn === MovementType.Run,
    attackerJumpedThisTurn:
      selected.state.movementThisTurn === MovementType.Jump,
    elevationContext: buildOptionalElevationContext(envArgs),
    terrainContext: terrain,
    attackerJumpMP,
    ...(targetState &&
      physicalFlightFacts(selected.state, targetState, terrain)),
  };
}

interface OptionalPhysicalContextArgs {
  selected: ISelectedUnitProjection;
  targetState: IUnitGameState | null;
  physicalGrid: PhysicalGrid | null;
  targetUnit?: IGameSession['units'][number];
}

export function buildOptionalElevationContext({
  selected,
  targetState,
  physicalGrid,
  targetUnit,
}: OptionalPhysicalContextArgs): IPhysicalAttackInput['elevationContext'] {
  if (!targetState || !physicalGrid) return undefined;
  return buildPhysicalElevationContext(
    selected.state,
    targetState,
    physicalGrid,
    {
      targetUnit,
    },
  );
}

export function buildOptionalTerrainContext({
  selected,
  targetState,
  physicalGrid,
}: OptionalPhysicalContextArgs): IPhysicalAttackInput['terrainContext'] {
  if (!targetState || !physicalGrid) return undefined;
  return buildPhysicalTerrainContext(selected.state, targetState, physicalGrid);
}

export function buildPhysicalAttackIntent(
  option: IPhysicalAttackOption,
  selected: ISelectedUnitProjection | null,
  targetState: IUnitGameState | null,
  grid: PhysicalGrid | null,
): PhysicalAttackIntent | null {
  if (!selected || !targetState) return null;

  const variant = intentVariantFor(option.attackType);
  if (!variant) return null;
  const intent = {
    variant,
    from: selected.state.position,
    to: targetState.position,
  };
  if (variant !== 'push') return intent;
  const attackerFacing = selected.state.facing;
  return {
    ...intent,
    pushDestination: computePushDisplacement(
      targetState.position,
      attackerFacing,
    ),
    pushDestinationValid: physicalAttackPushDestinationValid({
      attackType: 'push',
      grid: grid ?? undefined,
      target: targetState,
      attackerFacing,
    }),
  };
}

interface SelectPhysicalAttackTargetArgs {
  target: MeleeTarget;
  setPhysicalAttackTarget: (unitId: string | null) => void;
  setPhysicalAttackType: (
    attackType: PhysicalAttackType | null,
    limb?: PhysicalOrderLimb | null,
  ) => void;
  setPhysicalAttackINarcPod: (pod: IINarcPodState | undefined) => void;
  clearIntent: () => void;
}

export function selectPhysicalAttackTarget({
  target,
  setPhysicalAttackTarget,
  setPhysicalAttackType,
  setPhysicalAttackINarcPod,
  clearIntent,
}: SelectPhysicalAttackTargetArgs): void {
  setPhysicalAttackTarget(target.carrierUnitId);
  setPhysicalAttackType(null);
  setPhysicalAttackINarcPod(target.selectedINarcPod);
  clearIntent();
}

interface SelectINarcPodArgs {
  podKey: string;
  targetINarcPods: readonly IINarcPodState[];
  setPhysicalAttackINarcPod: (pod: IINarcPodState | undefined) => void;
}

export function selectPhysicalAttackINarcPod({
  podKey,
  targetINarcPods,
  setPhysicalAttackINarcPod,
}: SelectINarcPodArgs): void {
  setPhysicalAttackINarcPod(
    targetINarcPods.find((pod) => iNarcPodTargetKey(pod) === podKey),
  );
}

interface StagePhysicalAttackOptionArgs {
  option: IPhysicalAttackOption;
  selectedINarcPod: IPhysicalAttackPlan['selectedINarcPod'];
  targetINarcPods: readonly IINarcPodState[];
  setPhysicalAttackType: (
    attackType: PhysicalAttackType | null,
    limb?: PhysicalOrderLimb | null,
  ) => void;
  setPhysicalAttackTwoHandedZweihander: (enabled: boolean) => void;
  setPhysicalAttackINarcPod: (pod: IINarcPodState | undefined) => void;
}

/** Puts a row's attack into the draft plan. Sends nothing. */
export function stagePhysicalAttackOption({
  option,
  selectedINarcPod,
  targetINarcPods,
  setPhysicalAttackType,
  setPhysicalAttackTwoHandedZweihander,
  setPhysicalAttackINarcPod,
}: StagePhysicalAttackOptionArgs): void {
  setPhysicalAttackType(option.attackType, option.limb ?? null);
  setPhysicalAttackTwoHandedZweihander(false);
  if (option.attackType === 'brush-off' && selectedINarcPod === undefined) {
    setPhysicalAttackINarcPod(targetINarcPods[0]);
  }
}

export function physicalAttackAnnouncement(
  meleeTargetCount: number,
  hasTarget: boolean,
  eligibleCount: number,
): string {
  if (meleeTargetCount === 0) {
    return 'Physical Attack phase — no eligible targets in reach';
  }
  if (!hasTarget) {
    return `Physical Attack phase — ${meleeTargetCount} target${meleeTargetCount === 1 ? '' : 's'} in reach`;
  }
  return `Physical Attack phase — ${eligibleCount} eligible option${eligibleCount === 1 ? '' : 's'}`;
}

export function eligiblePhysicalAttackOptionCount(
  options: readonly IPhysicalAttackOption[],
): number {
  return options.filter((option) => option.restrictionsFailed.length === 0)
    .length;
}

export function showZweihanderToggleFor(
  attackType: PhysicalAttackType | null,
  abilities: readonly string[] | undefined,
  limb?: PhysicalOrderLimb | null,
): boolean {
  return (
    limb !== 'bothArms' &&
    isZweihanderPhysicalAttackType(attackType) &&
    hasSPA(abilities ?? [], 'zweihander')
  );
}

export function forecastTargetName(
  meleeTargets: readonly MeleeTarget[],
  targetUnitId: string | null,
): string | undefined {
  return meleeTargets.find((t) => t.id === targetUnitId)?.name;
}

export function findSessionUnit(
  session: IGameSession | null,
  unitId: string | null,
): IGameSession['units'][number] | undefined {
  if (!session || !unitId) return undefined;
  return session.units.find((unit) => unit.id === unitId);
}
