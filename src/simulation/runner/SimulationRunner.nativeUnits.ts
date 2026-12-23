/** @spec openspec/specs/simulation-system/spec.md */
/** Construction and hit transport between the runner and existing family owners. */
import {
  adaptUnitFromData,
  fullUnitFromCustomSnapshot,
} from '@/engine/adapters/CompendiumAdapter';
import { isVehicleDefinition } from '@/engine/adapters/CompendiumAdapter.vehicle';
import { toMovementCapability } from '@/engine/GameEngine.helpers';
import {
  deriveAdaptedUnitsFromSession,
  isCustomCombatUnitRef,
} from '@/engine/InteractiveSession.recovery';
import { gameUnitsWithAdaptedCombatSeeds } from '@/engine/InteractiveSession.setup';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  type IGameState,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IGameCreatedPayload,
} from '@/types/gameplay';
import { formatUnitReference } from '@/types/unit/UnitIndex';
import { isAerospaceUnitType } from '@/utils/construction/aerospace/aerospaceBVUnitAdapter';
import { roll2d6 } from '@/utils/gameplay/diceTypes';
import { applyEvent, createInitialUnitState } from '@/utils/gameplay/gameState';
import { applyHeatChange } from '@/utils/gameplay/gameState/damageResolution';
import { resolveNativeAttackHitEvents } from '@/utils/gameplay/nativeAttackHitEvents';

import type { resolveWeaponHit } from './phases/weaponAttackHitResolution';
import type { IHydratedUnitData } from './UnitHydrationTypes';

import { facingForPositionedUnit } from '../deployment';
import { createGameEvent } from './phases/utils';
import { consumeWeaponAmmo } from './phases/weaponAttackHitResolution.helpers';
import { DEFAULT_GUNNERY, DEFAULT_PILOTING } from './SimulationRunnerConstants';
export type IRunnerHydratedUnitData = IHydratedUnitData & {
  readonly sourceUnit?: IGameUnit;
};

export function nativeRunnerConstruction(data: IRunnerHydratedUnitData): {
  unit: IGameUnit;
  movement: ReturnType<typeof toMovementCapability>;
  state: ReturnType<typeof createInitialUnitState>;
} | null {
  const vehicle = isVehicleDefinition(data.fullUnit);
  if (!vehicle && !isAerospaceUnitType(data.fullUnit)) return null;
  const adapted = {
    ...adaptUnitFromData(data.fullUnit, { side: data.side }),
    id: data.runnerUnitId,
  };
  const base: IGameUnit = {
    id: data.runnerUnitId,
    name: data.fullUnit.chassis,
    side: data.side,
    unitRef: formatUnitReference(
      data.fullUnit.id,
      vehicle ? 'vehicles' : 'aerospace',
    ),
    pilotRef: runnerPilotRef(data.runnerUnitId),
    gunnery: data.gunnery ?? DEFAULT_GUNNERY,
    piloting: data.piloting ?? DEFAULT_PILOTING,
    ...data.sourceUnit,
  };
  const [unit] = gameUnitsWithAdaptedCombatSeeds(
    [{ ...base, id: data.runnerUnitId, side: data.side }],
    [adapted],
    [],
  );
  return {
    unit,
    movement: toMovementCapability(adapted),
    state: createInitialUnitState(
      unit,
      data.position,
      facingForPositionedUnit(data.side),
    ),
  };
}

/** A new autonomous run uses recorded custom construction, never the mutable library. */
export async function runnerHydrationFromSession(
  session: IGameSession,
): Promise<Map<string, IRunnerHydratedUnitData>> {
  for (const unit of session.units)
    if (isCustomCombatUnitRef(unit.unitRef) && !unit.customUnitDefinition)
      throw new Error(
        `Runner requires recorded custom construction: ${unit.unitRef}`,
      );
  const adapted = await deriveAdaptedUnitsFromSession(session);
  const hydration = new Map<string, IRunnerHydratedUnitData>();
  const counts = { [GameSide.Player]: 0, [GameSide.Opponent]: 0 };
  for (const sourceUnit of session.units) {
    const unit = adapted.find((candidate) => candidate.id === sourceUnit.id);
    const fullUnit = sourceUnit.customUnitDefinition
      ? fullUnitFromCustomSnapshot(sourceUnit.customUnitDefinition)
      : await getCanonicalUnitService().getById(sourceUnit.unitRef);
    if (!unit || !fullUnit)
      throw new Error(`Runner construction missing: ${sourceUnit.unitRef}`);
    const id = runnerUnitId(sourceUnit.side, counts[sourceUnit.side]++);
    hydration.set(id, {
      runnerUnitId: id,
      side: sourceUnit.side,
      position: session.currentState.units[sourceUnit.id].position,
      fullUnit,
      aiWeapons: unit.weapons,
      gunnery: sourceUnit.gunnery,
      piloting: sourceUnit.piloting,
      sourceUnit,
    });
  }
  return hydration;
}

/** Reuse replay's native heat projection for the runner's already-calculated total. */
export function synchronizeNativeRunnerHeat(state: IGameState): IGameState {
  for (const unit of Object.values(state.units))
    if (unit.combatState?.kind === 'aero')
      state = applyHeatChange(state, {
        unitId: unit.id,
        amount: 0,
        source: 'external',
        newTotal: unit.heat,
      });
  return state;
}

/** Native hit resolution and replay are shared with GameEngine/InteractiveSession. */
export function tryResolveNativeRunnerHit(
  options: Parameters<typeof resolveWeaponHit>[0],
): IGameState | null {
  const { currentState, events, weapon, d6Roller } = options;
  const targetState = currentState.units[options.targetId];
  if (!targetState.combatState) return null;
  const created =
    events[0]?.type === GameEventType.GameCreated
      ? (events[0].payload as IGameCreatedPayload)
      : undefined;
  const weaponData = {
    weaponId: options.weaponId,
    weaponName: weapon.name,
    damage: weapon.damage,
    heat: weapon.heat,
  };
  const diceRoller = () => roll2d6(d6Roller);
  const resolved = resolveNativeAttackHitEvents({
    gameId: options.gameId,
    history: events,
    turn: currentState.turn,
    phase: GamePhase.WeaponAttack,
    roster: created?.units,
    attackerId: options.unitId,
    attackerPosition: currentState.units[options.unitId]?.position,
    targetId: options.targetId,
    weaponId: options.weaponId,
    weaponData,
    targetState,
    attackRollTotal: options.attackRoll,
    toHitNumber: options.toHitNumber,
    attackDirection: options.firingArc,
    diceRoller,
    d6Roller,
  });
  if (!resolved) return null;
  const state = applyNativeRunnerEvents(currentState, events, resolved);
  return consumeWeaponAmmo({
    currentState: state,
    events,
    gameId: options.gameId,
    attackerId: options.unitId,
    weapon,
    ammoWeaponType: options.ammoWeaponType,
    ammoSpent: options.ammoSpent,
  });
}

/** Give the shared events runner identities and apply each through the public fold. */
export function applyNativeRunnerEvents(
  currentState: IGameState,
  events: IGameEvent[],
  resolved: readonly IGameEvent[],
): IGameState {
  let state = currentState;
  for (const event of resolved) {
    const transported = createGameEvent({
      gameId: event.gameId,
      sequence: events.length,
      type: event.type,
      turn: event.turn,
      phase: event.phase,
      payload: event.payload,
      actorId: event.actorId,
    });
    events.push(transported);
    state = applyEvent(state, transported);
  }
  return state;
}

/** Explicit zero-MP setup placement records the runner's actual native formation. */
export function appendNativeRunnerDeploymentEvents(
  state: IGameState,
  events: IGameEvent[],
  gameId: string,
): void {
  for (const unit of Object.values(state.units)) {
    if (
      unit.combatState?.kind !== 'vehicle' &&
      unit.combatState?.kind !== 'proto' &&
      unit.combatState?.kind !== 'aero'
    )
      continue;
    events.push(
      createGameEvent({
        gameId,
        sequence: events.length,
        type: GameEventType.MovementDeclared,
        turn: 0,
        phase: GamePhase.Movement,
        actorId: unit.id,
        payload: {
          unitId: unit.id,
          from: unit.position,
          to: unit.position,
          facing: unit.facing,
          movementType: MovementType.Stationary,
          mpUsed: 0,
          heatGenerated: 0,
        },
      }),
    );
  }
}

export function runnerUnitId(side: GameSide, index: number): string {
  return `${side === GameSide.Player ? 'player' : 'opponent'}-${index + 1}`;
}

export function runnerPilotRef(id: string): string {
  return `pilot-${id}`;
}
