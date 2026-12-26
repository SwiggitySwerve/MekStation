/** Construction and hit transport between the runner and existing family owners. */
import {
  adaptUnitFromData,
  fullUnitFromCustomSnapshot,
} from '@/engine/adapters/CompendiumAdapter';
import {
  isBattleArmorDefinition,
  isInfantryDefinition,
} from '@/engine/adapters/CompendiumAdapter.smallUnits';
import { isVehicleDefinition } from '@/engine/adapters/CompendiumAdapter.vehicle';
import { deriveAdaptedUnitsFromSession } from '@/engine/InteractiveSession.recovery';
import { gameUnitsWithAdaptedCombatSeeds } from '@/engine/InteractiveSession.setup';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { isCustomCombatReference } from '@/services/units/customCombatDefinition';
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
import { toMovementCapability } from '@/utils/gameplay/adaptedUnitProjection';
import { withBattleFuel } from '@/utils/gameplay/aerospace/fuel';
import { isAntiArmorBin } from '@/utils/gameplay/antiArmorMissiles';
import { isArmorPiercingBin } from '@/utils/gameplay/armorPiercing';
import { roll2d6 } from '@/utils/gameplay/diceTypes';
import { applyEvent, createInitialUnitState } from '@/utils/gameplay/gameState';
import { applyHeatChange } from '@/utils/gameplay/gameState/damageResolution';
import {
  type INativeAttackHit,
  resolveNativeAttackHitEvents,
} from '@/utils/gameplay/nativeAttackHitEvents';
import { withBattleQuirks } from '@/utils/gameplay/quirkModifiers';
import { isTandemChargeBin } from '@/utils/gameplay/tandemCharge';
import { entryAt, itemAt } from '@/utils/indexed';

import type { IWeapon } from '../ai/types';
import type { resolveWeaponHit } from './phases/weaponAttackHitResolution';
import type { IHydratedUnitData } from './UnitHydrationTypes';

import { facingForPositionedUnit } from '../deployment';
import { createGameEvent } from './phases/utils';
import { consumeWeaponAmmo } from './phases/weaponAttackHitResolution.helpers';
import { DEFAULT_GUNNERY, DEFAULT_PILOTING } from './SimulationRunnerConstants';
import {
  hydrateEdgePointsFromFullUnit,
  hydratePilotAbilitiesFromFullUnit,
} from './UnitHydrationMovement';
import { withCatalogFiringModes } from './UnitHydrationWeapons';

export type IRunnerHydratedUnitData = IHydratedUnitData & {
  readonly sourceUnit?: IGameUnit;
};

/**
 * A runner unit, built the way a player's battle builds one: the compendium
 * adapter, the seeds recorded with the battle, then the shared fold. The
 * catalog entry may carry its pilot's abilities and Edge.
 */
export function runnerConstruction(
  data: IRunnerHydratedUnitData,
  optionalRules?: readonly string[],
): {
  unit: IGameUnit;
  movement: ReturnType<typeof toMovementCapability>;
  state: ReturnType<typeof createInitialUnitState>;
  weapons: readonly IWeapon[];
} {
  const { fullUnit, runnerUnitId: id, side } = data;
  const family = isVehicleDefinition(fullUnit)
    ? 'vehicles'
    : isAerospaceUnitType(fullUnit)
      ? 'aerospace'
      : isInfantryDefinition(fullUnit)
        ? 'infantry'
        : isBattleArmorDefinition(fullUnit)
          ? 'battlearmor'
          : undefined;
  const adapted = {
    ...adaptUnitFromData(fullUnit, { side }),
    id,
  };
  const abilities = hydratePilotAbilitiesFromFullUnit(fullUnit);
  const edgePointsRemaining = hydrateEdgePointsFromFullUnit(fullUnit);
  const base: IGameUnit = {
    name: [fullUnit.chassis, fullUnit.model].filter(Boolean).join(' ') || id,
    unitRef: family ? formatUnitReference(fullUnit.id, family) : fullUnit.id,
    pilotRef: runnerPilotRef(id),
    gunnery: data.gunnery ?? DEFAULT_GUNNERY,
    piloting: data.piloting ?? DEFAULT_PILOTING,
    ...(abilities ? { abilities } : {}),
    ...(edgePointsRemaining !== undefined ? { edgePointsRemaining } : {}),
    ...data.sourceUnit,
    id,
    side,
  };
  const unit = itemAt(
    gameUnitsWithAdaptedCombatSeeds([base], [adapted], []),
    0,
  );
  return {
    unit,
    movement: toMovementCapability(adapted),
    state: withBattleFuel(
      createInitialUnitState(
        withBattleQuirks(unit, optionalRules),
        data.position,
        facingForPositionedUnit(side),
      ),
      unit,
      optionalRules,
    ),
    weapons: adapted.weapons.map(withCatalogFiringModes),
  };
}

/** A new autonomous run uses recorded custom construction, never the mutable library. */
export async function runnerHydrationFromSession(
  session: IGameSession,
): Promise<Map<string, IRunnerHydratedUnitData>> {
  for (const unit of session.units)
    if (isCustomCombatReference(unit.unitRef) && !unit.customUnitDefinition)
      throw new Error(
        `Runner requires recorded custom construction: ${unit.unitRef}`,
      );
  const adapted = await deriveAdaptedUnitsFromSession(session);
  const hydration = new Map<string, IRunnerHydratedUnitData>();
  const counts = new Map<GameSide, number>();
  for (const sourceUnit of session.units) {
    const unit = adapted.find((candidate) => candidate.id === sourceUnit.id);
    const fullUnit = sourceUnit.customUnitDefinition
      ? fullUnitFromCustomSnapshot(sourceUnit.customUnitDefinition)
      : await getCanonicalUnitService().getById(sourceUnit.unitRef);
    if (!unit || !fullUnit)
      throw new Error(`Runner construction missing: ${sourceUnit.unitRef}`);
    const count = counts.get(sourceUnit.side) ?? 0;
    counts.set(sourceUnit.side, count + 1);
    const id = runnerUnitId(sourceUnit.side, count);
    hydration.set(id, {
      runnerUnitId: id,
      side: sourceUnit.side,
      position: entryAt(session.currentState.units, sourceUnit.id).position,
      fullUnit,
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
  options: Parameters<typeof resolveWeaponHit>[0] &
    Pick<INativeAttackHit, 'glancingModifier'>,
): IGameState | null {
  const { currentState, events, weapon, d6Roller } = options;
  const targetState = entryAt(currentState.units, options.targetId);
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
    mode: options.mode,
    ...(options.aimedLocation && { aimedLocation: options.aimedLocation }),
    // A grounded DropShip's side is judged from the call.
    ...(options.calledShotDirection && {
      calledShotDirection: options.calledShotDirection,
    }),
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
    // Armor-piercing, anti-armor and tandem-charge rounds do their own thing
    // to the target, so the hit must know which bin they came from.
    ...((isArmorPiercingBin(options.roundBin) ||
      isAntiArmorBin(options.roundBin) ||
      isTandemChargeBin(options.roundBin)) && {
      ammoBinId: options.roundBin?.binId,
    }),
    targetState,
    attackerState: currentState.units[options.unitId],
    attackRollTotal: options.attackRoll,
    toHitNumber: options.toHitNumber,
    glancingModifier: options.glancingModifier,
    laterHit: options.ammoSpent,
    attackDirection: options.firingArc,
    grid: options.grid,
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
    const transported = createGameEvent(
      event.gameId,
      events.length,
      event.type,
      event.turn,
      event.phase,
      event.payload,
      event.actorId,
    );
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
    if (!unit.combatState) continue;
    events.push(
      createGameEvent(
        gameId,
        events.length,
        GameEventType.MovementDeclared,
        0,
        GamePhase.Movement,
        {
          unitId: unit.id,
          from: unit.position,
          to: unit.position,
          facing: unit.facing,
          movementType: MovementType.Stationary,
          mpUsed: 0,
          heatGenerated: 0,
        },
        unit.id,
      ),
    );
  }
}

export function runnerUnitId(side: GameSide, index: number): string {
  return `${side}-${index + 1}`;
}

function runnerPilotRef(id: string): string {
  return `pilot-${id}`;
}
