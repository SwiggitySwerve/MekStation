import type { IAIUnitState, IWeapon } from '@/simulation/ai/types';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { withAttackSight } from '@/simulation/ai/AIAttackSight';
import { BotPlayer, type IAttackEvent } from '@/simulation/ai/BotPlayer';
import { hasReachedEdge } from '@/simulation/ai/RetreatAI';
import {
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameSession,
  type IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import {
  type IHexGrid,
  type IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';
import {
  createRetreatTriggeredEvent,
  createUnitRetreatedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  declarePhysicalAttack,
  lockAttack,
} from '@/utils/gameplay/gameSession';
import {
  getActivePhaseUnitId,
  isActivationComplete,
} from '@/utils/gameplay/gameSessionActivation';
import {
  canActInPhysicalAttack,
  lockPhysicalAttack,
} from '@/utils/gameplay/gameSessionCore';
import { gridWithUnitOccupants } from '@/utils/gameplay/movement/occupancy';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { physicalAttackDeclarationsForTurn } from '@/utils/gameplay/physicalAttacks';
import {
  physicalAttackLimit,
  isEarlyPhysical,
  movementAttack,
} from '@/utils/gameplay/physicalTiming';

import { declareAuthoritativeAIAttack } from './aiAttackDeclaration';
import { executeAuthoritativeAIMovement } from './aiMovementResolution';
import { toAIUnitState } from './GameEngine.helpers';
import { canUnitAct, canUnitBeTargeted } from './GameEngine.phaseGuards';
import { buildEnginePhysicalContext } from './InteractiveSession.physicalAttackContext';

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
  readonly d6Roller?: D6Roller;
}

export function runInteractiveSessionAITurn(
  context: IInteractiveSessionAIContext,
  unitId?: string,
): void {
  const session = context.getSession();
  const { phase } = session.currentState;
  const gameUnitSides = indexGameUnitSides(session);
  const active = session.currentState.sequencedTurns
    ? getActivePhaseUnitId(session)
    : undefined;
  const sortedEntries = Object.entries(session.currentState.units)
    .filter(([candidateId]) => active === undefined || candidateId === active)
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
    const rawCap = context.movementByUnit.get(unitId) ?? {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
    };

    emitRetreatIfNeeded(context, unitId, weapons, gunnery);
    session = context.getSession();
    const refreshedUnit = session.currentState.units[unitId];
    const cap =
      resolveRuntimeMovementCapability(refreshedUnit, rawCap) ?? rawCap;
    // V211-01: plan and validate against live occupancy (every unit's
    // current position, including moves already declared/locked this turn)
    // so the bot respects stacking and pass-through rules. The
    // static context grid only carries terrain, never occupants.
    // @spec openspec/specs/movement-system/spec.md — committed validation
    //   occupancy/stacking gate (same grid the player commit path uses).
    const occupiedGrid = gridWithUnitOccupants(
      context.grid,
      session.currentState.units,
      refreshedUnit,
      context.movementByUnit,
      session.currentState,
    );
    setSession(
      executeAuthoritativeAIMovement({
        session,
        grid: occupiedGrid,
        movementByUnit: context.movementByUnit,
        unitId,
        unit: refreshedUnit,
        capability: cap,
        botPlayer: context.botPlayer,
        weapons,
        gunnery,
        d6Roller: context.d6Roller,
      }),
    );
    emitUnitRetreatedIfNeeded(context, unitId);
  }
}

type AttackChoiceContext = Pick<
  IInteractiveSessionAIContext,
  | 'side'
  | 'getSession'
  | 'weaponsByUnit'
  | 'gunneryByUnit'
  | 'botPlayer'
  | 'grid'
>;

/** An AI proposal only. The caller still owns validation and commitment. */
export function chooseInteractiveWeaponAttack(
  context: AttackChoiceContext,
  unit: IUnitGameState,
): IAttackEvent | null {
  const session = context.getSession();
  const aiUnit = toAIUnitState(
    unit,
    context.weaponsByUnit.get(unit.id) ?? [],
    context.gunneryByUnit.get(unit.id) ?? 4,
  );
  const enemies = buildEnemyAIUnits(context, context.side);
  const shooter = withAttackSight(aiUnit, enemies, context.grid, {
    currentState: session.currentState,
    events: session.events,
    rosterUnits: session.units,
    environmentalConditions: session.config.environmentalConditions,
    optionalRules: session.config.optionalRules,
  });
  return context.botPlayer.playAttackPhase(
    shooter,
    enemies,
    undefined,
    context.grid,
  );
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
      !canUnitAct(unit) ||
      isActivationComplete(unit)
    ) {
      continue;
    }

    const weapons = context.weaponsByUnit.get(unitId) ?? [];
    const gunnery = context.gunneryByUnit.get(unitId) ?? 4;

    emitRetreatIfNeeded(context, unitId, weapons, gunnery);
    session = context.getSession();
    const refreshedUnit = session.currentState.units[unitId];
    if (!refreshedUnit || !canUnitAct(refreshedUnit)) {
      continue;
    }
    const atkEvt = chooseInteractiveWeaponAttack(context, refreshedUnit);
    if (atkEvt) {
      setSession(
        declareAuthoritativeAIAttack({
          session,
          attackerId: unitId,
          attackEvent: atkEvt,
          weaponsByUnit: context.weaponsByUnit,
          grid: context.grid,
        }),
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
    const attackLimit = physicalAttackLimit(session.currentState, unit);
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
            ? ((isEarlyPhysical(session.currentState)
                ? movementAttack(unit)
                : null) ?? physEvt.payload.attackType)
            : physEvt.payload.attackType === 'punch'
              ? 'kick'
              : 'punch',
          buildEnginePhysicalContext({
            unit,
            grid: context.grid,
            target: targetUnit,
            weapons,
            attackerTonnage: context.tonnageByUnit.get(unitId),
            pilotingSkill: context.pilotingByUnit.get(unitId),
          }),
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

export function buildEnemyAIUnits(
  context: Pick<
    AttackChoiceContext,
    'getSession' | 'weaponsByUnit' | 'gunneryByUnit'
  >,
  side: GameSide,
): IAIUnitState[] {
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
        canUnitBeTargeted(unitState) &&
        unitSide !== undefined &&
        unitSide !== side
      );
    });
}
