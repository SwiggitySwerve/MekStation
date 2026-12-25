import type { BotPlayer, IAttackEvent } from '@/simulation/ai/BotPlayer';
import type { IAIUnitState, IWeapon } from '@/simulation/ai/types';
import type {
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { withAttackSight } from '@/simulation/ai/AIAttackSight';
import {
  chooseGearOrders,
  type GearOrder,
} from '@/simulation/ai/AISwitchedGear';
import { homingGunsLast } from '@/simulation/ai/AITagMarks';
import {
  GamePhase,
  type GameSide,
  type IGameEvent,
  type IGameSession,
  type IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import { placeOf } from '@/utils/gameplay/aerospace/flightAttack';
import { isInFlight } from '@/utils/gameplay/aerospace/flightState';
import { swarmHostId } from '@/utils/gameplay/battlearmor/swarm';
import { declareBombing } from '@/utils/gameplay/bombAttack';
import { isHeldByChainWhip } from '@/utils/gameplay/chainWhipHold';
import { choosesGhostTarget } from '@/utils/gameplay/electronicWarfare/ghostTargets';
import { createUnitRetreatedEvent } from '@/utils/gameplay/gameEvents';
import { lockAttack, lockHeldFire } from '@/utils/gameplay/gameSession';
import {
  getActivePhaseUnitId,
  isActivationComplete,
} from '@/utils/gameplay/gameSessionActivation';
import {
  canActInPhysicalAttack,
  lockPhysicalAttack,
  passPhaseActivation,
} from '@/utils/gameplay/gameSessionCore';
import { isSmallUnit } from '@/utils/gameplay/infantry/identity';
import { hasReachedEdge } from '@/utils/gameplay/mapEdge';
import { gridWithUnitOccupants } from '@/utils/gameplay/movement/occupancy';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import {
  physicalAttackDeclarationsForTurn,
  physicalAttacksSpent,
} from '@/utils/gameplay/physicalAttacks';
import { physicalAttackLimit } from '@/utils/gameplay/physicalTiming';
import { sessionFireChoice } from '@/utils/gameplay/sessionThroughFlight';
import { viewerKnownSessionUnits } from '@/utils/gameplay/viewerVisibility';
import { entryAt } from '@/utils/indexed';

import type { IAntiMekOrder } from './aiLegAttack';

import { withAbandonedUnits } from './aiAbandon';
import { withArtilleryOrder } from './aiArtillery';
import { declareAuthoritativeAIAttack } from './aiAttackDeclaration';
import { chooseAIBombing } from './aiBombing';
import { giveGearOrder } from './aiGearOrders';
import { holdsFireToLeave } from './aiHoldFire';
import { sparedBy } from './aiHonor';
import { visibleOpponents } from './aiMovementPlanning';
import { executeAuthoritativeAIMovement } from './aiMovementResolution';
import {
  chooseAIAntiMekOrder,
  declareAIAntiMekOrder,
  declareAIPhysicalAttack,
} from './aiPhysicalAttack';
import {
  chooseShelterFire,
  declareShelterFire,
  type IShelterFire,
} from './aiShelterFire';
import { toAIUnitState } from './GameEngine.helpers';
import { canUnitAct } from './GameEngine.phaseGuards';
import { withRetreats } from './GameEngine.retreat';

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

  // As in MegaMek, the computer makes no ghost targets.
  if (active && choosesGhostTarget(session, active)) {
    if (sortedEntries.some(([, , side]) => side === context.side))
      context.setSession(passPhaseActivation(session, active));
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
    context.setSession(next);
    // The commit may have added events of its own.
    session = context.getSession();
  };

  for (const [unitId, unit, unitSide] of sortedEntries) {
    if (
      unitSide !== context.side ||
      unit.destroyed ||
      swarmHostId(unit) !== undefined ||
      unit.layingCharges !== undefined ||
      isHeldByChainWhip(unit) ||
      isActivationComplete(unit)
    ) {
      continue;
    }

    const rawCap = context.movementByUnit.get(unitId) ?? {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
    };

    emitRetreatIfNeeded(context, unitId);
    session = context.getSession();
    const abandoned = withAbandonedUnits(session, context, [unitId]);
    if (abandoned !== session) {
      setSession(abandoned);
      continue;
    }
    const refreshedUnit = entryAt(session.currentState.units, unitId);
    const cap =
      resolveRuntimeMovementCapability(refreshedUnit, rawCap) ?? rawCap;
    // V211-01: plan and validate against live occupancy (every unit's
    // current position, including moves already declared/locked this turn)
    // so the bot respects stacking and pass-through rules. The
    // static context grid only carries terrain, never occupants.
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
        weaponsByUnit: context.weaponsByUnit,
        gunneryByUnit: context.gunneryByUnit,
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

/** The shot at a building the computer takes instead of `volley`, if any. */
export function chooseInteractiveShelterFire(
  context: AttackChoiceContext,
  unit: IUnitGameState,
  volley: IAttackEvent | null,
  options: { readonly canTwist?: boolean } = {},
): IShelterFire | undefined {
  if (unit.madeMovementAttackThisTurn) return undefined;
  return chooseShelterFire({
    ...shooterAndEnemies(context, unit, options),
    session: context.getSession(),
    grid: context.grid,
    unit,
    weapons: context.weaponsByUnit.get(unit.id) ?? [],
    botPlayer: context.botPlayer,
    attack: volley,
  });
}

/**
 * An AI proposal only. The caller still owns validation and commitment. A
 * battle that cannot take a torso twist with the attack passes `canTwist`.
 * The shots are chosen as if its shields were out of the way; the gear orders
 * then raise one only where it blocks none of them.
 */
export function chooseInteractiveWeaponAttack(
  context: AttackChoiceContext,
  unit: IUnitGameState,
  options: { readonly canTwist?: boolean } = {},
): IAttackEvent | null {
  // A charging unit has no weapon fire (`physicalAttacks/chargeAndFire.ts`).
  if (unit.madeMovementAttackThisTurn) return null;
  const { shooter, enemies } = shooterAndEnemies(context, unit, options);
  return context.botPlayer.playAttackPhase(
    shooter,
    enemies,
    undefined,
    context.grid,
  );
}

/** The computer's view of its unit and of the enemies it may shoot at. */
function shooterAndEnemies(
  context: AttackChoiceContext,
  unit: IUnitGameState,
  { canTwist = true }: { readonly canTwist?: boolean } = {},
): { readonly shooter: IAIUnitState; readonly enemies: IAIUnitState[] } {
  const { session, mayTarget } = sessionFireChoice(
    context.getSession(),
    unit.id,
  );
  const shown = session.currentState.units[unit.id] ?? unit;
  const aiUnit = {
    ...toAIUnitState(
      { ...unit, ...placeOf(shown), shieldModes: undefined },
      context.weaponsByUnit.get(unit.id) ?? [],
      context.gunneryByUnit.get(unit.id) ?? 4,
    ),
    ...(canTwist
      ? {}
      : { torsoTwistRange: undefined, frontTurretMayTurn: undefined }),
  };
  const spared = sparedBy(session, context.side);
  const enemies = buildEnemyAIUnits(
    { ...context, getSession: () => session },
    context.side,
  ).filter(({ unitId }) => !spared.has(unitId) && mayTarget(unitId));
  const shooter = withAttackSight(aiUnit, enemies, context.grid, {
    currentState: session.currentState,
    events: session.events,
    rosterUnits: session.units,
    environmentalConditions: session.config.environmentalConditions,
    optionalRules: session.config.optionalRules,
  });
  return { shooter, enemies };
}

/**
 * The gear the computer switches in the unit's weapon turn, once it has chosen
 * `attack`. The caller gives the orders, one after the other.
 */
export function chooseInteractiveGearOrders(
  context: Omit<AttackChoiceContext, 'botPlayer'>,
  unit: IUnitGameState,
  attack: IAttackEvent | null,
): readonly GearOrder[] {
  const session = context.getSession();
  const { grid, gunneryByUnit, side, weaponsByUnit } = context;
  const units = viewerKnownSessionUnits(session, grid, side);
  return chooseGearOrders({
    known: { ...session.currentState, units },
    unit,
    shooter: toAIUnitState(
      unit,
      weaponsByUnit.get(unit.id) ?? [],
      gunneryByUnit.get(unit.id) ?? 4,
    ),
    enemies: buildEnemyAIUnits(context, side),
    attack,
  });
}

/** The computer's leg, swarm or letting-go order in place of `volley`. */
export function chooseInteractiveAntiMekOrder(
  context: Omit<AttackChoiceContext, 'botPlayer'> & {
    readonly pilotingByUnit: ReadonlyMap<string, number>;
  },
  unit: IUnitGameState,
  volley: IAttackEvent | null,
): IAntiMekOrder | null {
  return chooseAIAntiMekOrder(...antiMekTurn(context, unit, volley));
}

function antiMekTurn(
  context: Parameters<typeof chooseInteractiveAntiMekOrder>[0],
  unit: IUnitGameState,
  volley: IAttackEvent | null,
): Parameters<typeof chooseAIAntiMekOrder> {
  const session = context.getSession();
  const known = isSmallUnit(unit)
    ? viewerKnownSessionUnits(session, context.grid, context.side)
    : {};
  const spared = sparedBy(session, context.side);
  return [
    { ...context, session, unit },
    Object.values(known).filter(
      ({ id, side }) => side !== context.side && !spared.has(id),
    ),
    volley,
  ];
}

function runInteractiveSessionWeaponAI(
  context: IInteractiveSessionAIContext,
  sortedEntries: readonly InteractiveSessionAIUnitEntry[],
): void {
  let session = context.getSession();
  const setSession = (next: IGameSession): void => {
    context.setSession(next);
    // The commit may have added events of its own.
    session = context.getSession();
  };

  for (const [unitId, unit, unitSide] of homingGunsLast(
    sortedEntries,
    ([, entry]) => entry,
  )) {
    if (
      unitSide !== context.side ||
      !canUnitAct(unit) ||
      isActivationComplete(unit)
    ) {
      continue;
    }
    if (unit.layingCharges) {
      setSession(lockAttack(session, unitId));
      continue;
    }
    // An attached squad hits its host without an order; it may let go.
    if (swarmHostId(unit) !== undefined) {
      const letGo = declareAIAntiMekOrder(...antiMekTurn(context, unit, null));
      setSession(lockAttack(letGo ?? session, unitId));
      continue;
    }

    const weapons = context.weaponsByUnit.get(unitId) ?? [];

    emitRetreatIfNeeded(context, unitId);
    session = context.getSession();
    const refreshedUnit = session.currentState.units[unitId];
    if (!refreshedUnit || !canUnitAct(refreshedUnit)) {
      continue;
    }
    if (holdsFireToLeave({ ...context, ...session }, unitId)) {
      setSession(lockHeldFire(session, unitId));
      continue;
    }
    const bombing = chooseAIBombing(session, unitId, context.grid);
    if (bombing) {
      setSession(declareBombing(session, bombing));
      continue;
    }
    const volley = chooseInteractiveWeaponAttack(context, refreshedUnit);
    const antiMek = declareAIAntiMekOrder(
      ...antiMekTurn(context, refreshedUnit, volley),
    );
    if (antiMek) {
      setSession(lockAttack(antiMek, unitId));
      continue;
    }
    const shelling = chooseInteractiveShelterFire(
      context,
      refreshedUnit,
      volley,
    );
    if (shelling) {
      setSession(declareShelterFire(session, shelling, weapons, context.grid));
      continue;
    }
    const atkEvt = volley;
    for (const order of chooseInteractiveGearOrders(
      context,
      refreshedUnit,
      atkEvt,
    )) {
      const ordered = giveGearOrder(session, unitId, order);
      if (ordered !== session) setSession(ordered);
    }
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
    const shelled = withArtilleryOrder({
      session,
      unitId,
      weapons,
      weaponsByUnit: context.weaponsByUnit,
      grid: context.grid,
      known: viewerKnownSessionUnits(session, context.grid, context.side),
    });
    const fires = atkEvt || shelled !== session;
    if (shelled !== session) setSession(shelled);
    setSession((fires ? lockAttack : lockHeldFire)(session, unitId));
  }
}

function runInteractiveSessionPhysicalAI(
  context: IInteractiveSessionAIContext,
  sortedEntries: readonly InteractiveSessionAIUnitEntry[],
): void {
  let session = context.getSession();
  const setSession = (next: IGameSession): void => {
    context.setSession(next);
    // The commit may have added events of its own.
    session = context.getSession();
  };

  for (const [unitId, unit, unitSide] of sortedEntries) {
    if (
      unitSide !== context.side ||
      unit.destroyed ||
      isActivationComplete(unit)
    ) {
      continue;
    }
    if (!canActInPhysicalAttack(session, unitId)) continue;
    emitRetreatIfNeeded(context, unitId);
    session = context.getSession();
    if (holdsFireToLeave({ ...context, ...session }, unitId)) {
      setSession(lockPhysicalAttack(session, unitId));
      continue;
    }

    const enemies = buildEnemyAIUnits(context, context.side);
    let declared = physicalAttackDeclarationsForTurn(
      session.events,
      session.currentState.turn,
      unitId,
    );
    const attackLimit = physicalAttackLimit(session.currentState, unit);
    while (!physicalAttacksSpent(declared, attackLimit)) {
      const next = declareAIPhysicalAttack({
        ...context,
        session,
        unit,
        enemies,
        // A second attack is always the other of a kick and a punch.
        ...(declared.length > 0
          ? {
              attackTypes: [
                declared.at(-1)?.attackType === 'punch' ? 'kick' : 'punch',
              ],
            }
          : {}),
      });
      const { length } = declared;
      declared = physicalAttackDeclarationsForTurn(
        next.events,
        session.currentState.turn,
        unitId,
      );
      if (next !== session) setSession(next);
      if (declared.length === length) break;
    }
    setSession(lockPhysicalAttack(session, unitId));
  }
}

function emitRetreatIfNeeded(
  {
    appendAndPersistEvent,
    botPlayer,
    getSession,
  }: IInteractiveSessionAIContext,
  unitId: string,
): void {
  const session = getSession();
  withRetreats(session, botPlayer, [unitId])
    .events.slice(session.events.length)
    .forEach(appendAndPersistEvent);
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
    // An aircraft leaves by its flight (gameSessionControlRolls.ts).
    isInFlight(postMoveUnit) ||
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
    'getSession' | 'weaponsByUnit' | 'gunneryByUnit' | 'grid'
  >,
  side: GameSide,
): IAIUnitState[] {
  return visibleOpponents(
    context.getSession(),
    context.grid,
    side,
    context.weaponsByUnit,
    context.gunneryByUnit,
  );
}
