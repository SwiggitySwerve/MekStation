import type { IWeapon } from '@/simulation/ai/types';
import type { IWeaponAttack } from '@/types/gameplay/CombatInterfaces';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { hasReachedEdge } from '@/simulation/ai/RetreatAI';
import {
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameSession,
  type IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import {
  Facing,
  RangeBracket,
  type IHexGrid,
  type IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';
import {
  createRetreatTriggeredEvent,
  createUnitRetreatedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  declareAttack,
  declareMovement,
  declarePhysicalAttack,
  lockAttack,
  lockMovement,
} from '@/utils/gameplay/gameSession';
import { isActivationComplete } from '@/utils/gameplay/gameSessionActivation';
import {
  canActInPhysicalAttack,
  lockPhysicalAttack,
} from '@/utils/gameplay/gameSessionCore';
import { appendInteractiveMovementTerrainEffects } from '@/utils/gameplay/gameSessionMovementTerrain';
import {
  buildMovementEventPath,
  hexesEnteredAlongPath,
  maxMovementCostForCapability,
} from '@/utils/gameplay/movement/eventPath';
import { gridWithUnitOccupants } from '@/utils/gameplay/movement/occupancy';
import { planMovement } from '@/utils/gameplay/movement/validation';
import {
  getAllowedPhysicalAttackCount,
  physicalAttackDeclarationsForTurn,
} from '@/utils/gameplay/physicalAttacks';
import { waterDepthAtPosition } from '@/utils/gameplay/waterDepth';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import { toAIUnitState } from './GameEngine.helpers';

function elevationDifferenceBetween(
  grid: IHexGrid,
  attacker: IUnitGameState,
  target: IUnitGameState | undefined,
): number {
  if (!target) return 0;
  const attackerHex = grid.hexes.get(
    `${attacker.position.q},${attacker.position.r}`,
  );
  const targetHex = grid.hexes.get(`${target.position.q},${target.position.r}`);
  return (targetHex?.elevation ?? 0) - (attackerHex?.elevation ?? 0);
}

export interface IInteractiveSessionAIContext {
  readonly side: GameSide;
  readonly getSession: () => IGameSession;
  readonly setSession: (session: IGameSession) => void;
  readonly appendAndPersistEvent: (event: IGameEvent) => void;
  readonly weaponsByUnit: Map<string, readonly IWeapon[]>;
  readonly movementByUnit: Map<string, IMovementCapability>;
  readonly gunneryByUnit: Map<string, number>;
  readonly pilotingByUnit: Map<string, number>;
  readonly tonnageByUnit: Map<string, number>;
  readonly grid: IHexGrid;
  readonly botPlayer: BotPlayer;
}

export function runInteractiveSessionAITurn(
  context: IInteractiveSessionAIContext,
  unitId?: string,
): void {
  const session = context.getSession();
  const { phase } = session.currentState;
  const gameUnitSides = indexGameUnitSides(session);
  const sortedEntries = Object.entries(session.currentState.units)
    .filter(([candidateId]) => unitId === undefined || candidateId === unitId)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([candidateId, unit]) =>
        [
          candidateId,
          unit,
          unit.side ?? gameUnitSides.get(candidateId),
        ] as const,
    );

  if (phase === GamePhase.Movement) {
    runInteractiveSessionMovementAI(context, sortedEntries);
    return;
  }

  if (phase === GamePhase.WeaponAttack) {
    runInteractiveSessionWeaponAI(context, sortedEntries);
    return;
  }

  if (phase === GamePhase.PhysicalAttack) {
    runInteractiveSessionPhysicalAI(context, sortedEntries);
  }
}

type InteractiveSessionAIUnitEntry = readonly [
  string,
  IUnitGameState,
  GameSide?,
];

function indexGameUnitSides(
  session: IGameSession,
): ReadonlyMap<string, GameSide> {
  return new Map(session.units.map((unit) => [unit.id, unit.side] as const));
}

function runInteractiveSessionMovementAI(
  context: IInteractiveSessionAIContext,
  sortedEntries: readonly InteractiveSessionAIUnitEntry[],
): void {
  let session = context.getSession();
  const setSession = (next: IGameSession): void => {
    session = next;
    context.setSession(next);
  };

  for (const [unitId, unit, unitSide] of sortedEntries) {
    if (
      unitSide !== context.side ||
      unit.destroyed ||
      isActivationComplete(unit)
    ) {
      continue;
    }

    const weapons = context.weaponsByUnit.get(unitId) ?? [];
    const gunnery = context.gunneryByUnit.get(unitId) ?? 4;
    const cap = context.movementByUnit.get(unitId) ?? {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
    };

    emitRetreatIfNeeded(context, unitId, weapons, gunnery);
    session = context.getSession();
    const refreshedUnit = session.currentState.units[unitId];
    const aiUnit = toAIUnitState(refreshedUnit, weapons, gunnery);
    // V211-01: plan and validate against live occupancy (every unit's
    // current position, including moves already declared/locked this turn)
    // so the bot can never end movement stacked on another unit. The
    // static context grid only carries terrain, never occupants.
    // @spec openspec/specs/movement-system/spec.md — committed validation
    //   occupancy/stacking gate (same grid the player commit path uses).
    const occupiedGrid = gridWithUnitOccupants(
      context.grid,
      session.currentState.units,
    );
    const moveEvt = context.botPlayer.playMovementPhase(
      aiUnit,
      occupiedGrid,
      cap,
    );
    if (moveEvt) {
      const validation = planMovement(
        occupiedGrid,
        {
          unitId,
          coord: refreshedUnit.position,
          facing: refreshedUnit.facing,
          prone: refreshedUnit.prone ?? false,
          isStuck: refreshedUnit.isStuck ?? false,
          ...(refreshedUnit.canUnstickByJumping === true
            ? { canUnstickByJumping: true }
            : {}),
        },
        moveEvt.payload.to,
        moveEvt.payload.facing as Facing,
        moveEvt.payload.movementType,
        cap,
        refreshedUnit.heat,
        undefined,
        { pilotAbilities: refreshedUnit.abilities },
      );
      if (!validation.valid) {
        setSession(lockMovement(session, unitId));
        emitUnitRetreatedIfNeeded(context, unitId);
        continue;
      }

      // Record the route validation charged for; jumps and turns in place
      // have none and keep the event-path builder.
      const eventPath =
        validation.path ??
        buildMovementEventPath({
          grid: occupiedGrid,
          from: refreshedUnit.position,
          to: moveEvt.payload.to,
          movementType: moveEvt.payload.movementType,
          maxCost: Math.min(
            validation.mpCost,
            maxMovementCostForCapability(cap, moveEvt.payload.movementType),
          ),
          movementContext: { pilotAbilities: refreshedUnit.abilities },
        });
      setSession(
        declareMovement(
          session,
          unitId,
          refreshedUnit.position,
          moveEvt.payload.to,
          moveEvt.payload.facing as Facing,
          moveEvt.payload.movementType,
          validation.mpCost,
          validation.heatGenerated,
          eventPath,
          { hexesMoved: hexesEnteredAlongPath(eventPath) },
        ),
      );
      setSession(
        appendInteractiveMovementTerrainEffects(session, {
          grid: occupiedGrid,
          unitId,
          fromFacing: refreshedUnit.facing,
          capability: cap,
        }),
      );
    }
    setSession(lockMovement(session, unitId));
    emitUnitRetreatedIfNeeded(context, unitId);
  }
}

function runInteractiveSessionWeaponAI(
  context: IInteractiveSessionAIContext,
  sortedEntries: readonly InteractiveSessionAIUnitEntry[],
): void {
  let session = context.getSession();
  const setSession = (next: IGameSession): void => {
    session = next;
    context.setSession(next);
  };

  for (const [unitId, unit, unitSide] of sortedEntries) {
    if (
      unitSide !== context.side ||
      unit.destroyed ||
      isActivationComplete(unit)
    ) {
      continue;
    }

    const weapons = context.weaponsByUnit.get(unitId) ?? [];
    const gunnery = context.gunneryByUnit.get(unitId) ?? 4;

    emitRetreatIfNeeded(context, unitId, weapons, gunnery);
    session = context.getSession();
    const refreshedUnit = session.currentState.units[unitId];
    const aiUnit = toAIUnitState(refreshedUnit, weapons, gunnery);
    const enemies = buildEnemyAIUnits(context, context.side);
    const atkEvt = context.botPlayer.playAttackPhase(aiUnit, enemies);
    if (atkEvt) {
      const weaponAttacks: IWeaponAttack[] = buildWeaponAttacks(
        atkEvt.payload.weapons,
        weapons,
        unitId,
        undefined,
        {
          calledShots: atkEvt.payload.calledShots,
          teammateCalledShots: atkEvt.payload.teammateCalledShots,
        },
      );
      setSession(
        declareAttack(
          session,
          unitId,
          atkEvt.payload.targetId,
          weaponAttacks,
          3,
          RangeBracket.Short,
          undefined,
          undefined,
          false,
          [],
          null,
          atkEvt.payload.selectedAMSWeaponIds,
        ),
      );
    }
    setSession(lockAttack(session, unitId));
  }
}

function runInteractiveSessionPhysicalAI(
  context: IInteractiveSessionAIContext,
  sortedEntries: readonly InteractiveSessionAIUnitEntry[],
): void {
  let session = context.getSession();
  const setSession = (next: IGameSession): void => {
    session = next;
    context.setSession(next);
  };

  for (const [unitId, unit, unitSide] of sortedEntries) {
    if (
      unitSide !== context.side ||
      unit.destroyed ||
      isActivationComplete(unit)
    ) {
      continue;
    }
    if (unit.isWithdrawing) {
      setSession(lockPhysicalAttack(session, unitId));
      continue;
    }
    if (!canActInPhysicalAttack(session, unitId)) continue;

    const weapons = context.weaponsByUnit.get(unitId) ?? [];
    const gunnery = context.gunneryByUnit.get(unitId) ?? 4;
    const aiUnit = toAIUnitState(unit, weapons, gunnery);
    const enemies = buildEnemyAIUnits(context, context.side);
    let declarationCount = physicalAttackDeclarationsForTurn(
      session.events,
      session.currentState.turn,
      unitId,
    ).length;
    const attackLimit = getAllowedPhysicalAttackCount(unit.abilities);
    while (declarationCount < attackLimit) {
      const physEvt = context.botPlayer.playPhysicalAttackPhase(
        aiUnit,
        enemies,
      );
      if (!physEvt) break;
      const targetUnit = session.currentState.units[physEvt.payload.targetId];
      setSession(
        declarePhysicalAttack(
          session,
          physEvt.payload.attackerId,
          physEvt.payload.targetId,
          declarationCount === 0
            ? physEvt.payload.attackType
            : physEvt.payload.attackType === 'punch'
              ? 'kick'
              : 'punch',
          {
            attackerTonnage: context.tonnageByUnit.get(unitId) ?? 65,
            pilotingSkill: context.pilotingByUnit.get(unitId) ?? 5,
            hexesMoved: unit.hexesMovedThisTurn,
            isUnderwater:
              waterDepthAtPosition(context.grid, unit.position) > 0 ||
              (targetUnit
                ? waterDepthAtPosition(context.grid, targetUnit.position) > 0
                : false),
            pilotAbilities: unit.abilities,
            unitQuirks: unit.unitQuirks,
            elevationDifference: elevationDifferenceBetween(
              context.grid,
              unit,
              targetUnit,
            ),
            targetMovementComplete: true,
          },
        ),
      );
      declarationCount += 1;
    }
    setSession(lockPhysicalAttack(session, unitId));
  }
}

function emitRetreatIfNeeded(
  context: IInteractiveSessionAIContext,
  unitId: string,
  weapons: readonly IWeapon[],
  gunnery: number,
): void {
  const session = context.getSession();
  const unit = session.currentState.units[unitId];
  if (!unit) return;
  const aiUnit = toAIUnitState(unit, weapons, gunnery);
  const evt = context.botPlayer.evaluateRetreat(aiUnit, session);
  if (!evt) return;
  const sequence = session.events.length;
  const { turn, phase } = session.currentState;
  context.appendAndPersistEvent(
    createRetreatTriggeredEvent(
      session.id,
      sequence,
      turn,
      phase,
      evt.payload.unitId,
      evt.payload.edge,
      evt.payload.reason,
    ),
  );
}

function emitUnitRetreatedIfNeeded(
  context: IInteractiveSessionAIContext,
  unitId: string,
): void {
  const session = context.getSession();
  const postMoveUnit = session.currentState.units[unitId];
  if (
    !postMoveUnit ||
    postMoveUnit.destroyed ||
    postMoveUnit.hasEjected ||
    !postMoveUnit.isRetreating ||
    postMoveUnit.hasRetreated ||
    !postMoveUnit.retreatTargetEdge ||
    !hasReachedEdge(
      postMoveUnit.position,
      postMoveUnit.retreatTargetEdge,
      session.config.mapRadius,
    )
  ) {
    return;
  }

  const sequence = session.events.length;
  const { turn, phase } = session.currentState;
  context.appendAndPersistEvent(
    createUnitRetreatedEvent(
      session.id,
      sequence,
      turn,
      phase,
      unitId,
      postMoveUnit.retreatTargetEdge,
    ),
  );
}

function buildEnemyAIUnits(
  context: IInteractiveSessionAIContext,
  side: GameSide,
) {
  const session = context.getSession();
  const gameUnitSides = indexGameUnitSides(session);
  return Object.keys(session.currentState.units)
    .map((uid) => {
      const unit = session.currentState.units[uid];
      return toAIUnitState(
        unit,
        context.weaponsByUnit.get(uid) ?? [],
        context.gunneryByUnit.get(uid) ?? 4,
      );
    })
    .filter((unit) => {
      const unitState = session.currentState.units[unit.unitId];
      const unitSide = unitState.side ?? gameUnitSides.get(unit.unitId);
      return (
        !unit.destroyed &&
        !unitState.hasEjected &&
        unitSide !== undefined &&
        unitSide !== side
      );
    });
}
