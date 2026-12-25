/**
 * Session-level physical attack wiring.
 *
 * Bridges the standalone `physicalAttacks/` module (to-hit, damage,
 * restrictions) into the event-sourced session: declarations emit
 * `PhysicalAttackDeclared`; resolution emits `PhysicalAttackResolved`,
 * `DamageApplied` (via `resolveDamagePipeline`), and `PSRTriggered` for
 * post-attack PSR triggers (target on hit; attacker on charge / kick /
 * DFA miss).
 */

import {
  GameEventType,
  GamePhase,
  type IGameSession,
  type IHexGrid,
  type IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import type {
  IPhysicalAttackContext,
  IPhysicalAttackOrderContext,
} from './gameSessionPhysicalHelpers';

import { dislodgeFromDownedFlyers } from './battlearmor/swarmDislodge';
import { collapseBuildings } from './buildingCollapse';
import { resolveBuildingStrikes } from './buildingStrike';
import { d6RollerFromDice, type DiceRoller } from './diceTypes';
import {
  createPhysicalAttackDeclaredEvent,
  createPhysicalAttackResolvedEvent,
} from './gameEvents';
import { isActivationComplete } from './gameSessionActivation';
import {
  appendEvent,
  canActInPhysicalAttack,
  canAdvancePhase,
} from './gameSessionCore';
import { buildRestrictionEventReason } from './gameSessionPhysicalHelpers';
import { buildPhysicalAttackInput } from './gameSessionPhysicalInput';
import {
  appendChainWhipHoldChecks,
  physicalAttackDeclarationsForCurrentTurn,
  resolvePhysicalAttackDeclaration,
} from './gameSessionPhysicalResolution';
import {
  selectedINarcPodForBrushOff,
  weaponPhase,
} from './gameSessionPhysicalSupport';
import { roll2d6 as rollDice } from './hitLocation';
import {
  calculatePhysicalToHit,
  canCharge,
  canBrushOffPhysical,
  canBreakGrapplePhysical,
  canDFA,
  canGrapplePhysical,
  canJumpJetAttackPhysical,
  canKick,
  canFrenzy,
  canLegAttack,
  canMeleeWeapon,
  canPunch,
  canPush,
  canStopSwarm,
  canSwarmAttack,
  canThrashPhysical,
  canTripPhysical,
  type IPhysicalAttackInput,
  type IPhysicalAttackRestriction,
  isSupportedPhysicalAttackType,
  physicalAttackDeclarationsForTurn,
  physicalAttackLimbForDeclaration,
  selectPhysicalHitTable,
  type PhysicalAttackLimb,
  type PhysicalAttackType,
} from './physicalAttacks';
import { physicalAttacksSpent } from './physicalAttacks/actionCount';
import { limbsOfOrder } from './physicalAttacks/bothArms';
import { isPhysicalWeaponAttack } from './physicalAttacks/carriedWeapons';
import { canClub, canFindClub } from './physicalAttacks/clubs';
import { canGasAttack } from './physicalAttacks/gasAttack';
import {
  physicalTypeAllowed,
  physicalAttackLimit,
  isAdjacentEnemy,
  physicalResolutionStarted,
  isEarlyPhysical,
} from './physicalTiming';
import { applyChangedSessionTerrain } from './sessionTerrain';
import { appendImplantReactions } from './suicideImplants';

type PhysicalAttackRestrictionResolver = (
  input: IPhysicalAttackInput,
) => IPhysicalAttackRestriction;

const STANDARD_PHYSICAL_RESTRICTION_RESOLVERS: Partial<
  Record<PhysicalAttackType, PhysicalAttackRestrictionResolver>
> = {
  punch: canPunch,
  kick: canKick,
  charge: canCharge,
  dfa: canDFA,
  push: canPush,
  trip: canTripPhysical,
  thrash: canThrashPhysical,
  'jump-jet-attack': canJumpJetAttackPhysical,
  'brush-off': canBrushOffPhysical,
  grapple: canGrapplePhysical,
  'break-grapple': canBreakGrapplePhysical,
  'leg-attack': canLegAttack,
  'toxin-gas': canGasAttack,
  'pheromone-gas': canGasAttack,
  swarm: canSwarmAttack,
  frenzy: canFrenzy,
  'stop-swarm': canStopSwarm,
  'find-club': canFindClub,
  club: canClub,
};

function restrictionForPhysicalAttack(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction {
  const resolver = STANDARD_PHYSICAL_RESTRICTION_RESOLVERS[input.attackType];
  if (resolver) {
    return resolver(input);
  }
  if (isPhysicalWeaponAttack(input.attackType)) {
    return canMeleeWeapon(input);
  }
  return { allowed: true };
}

/**
 * Per `implement-physical-attack-phase` task 2: declare a physical
 * attack. Validates restrictions; on rejection emits `AttackInvalid`
 * with the restriction reason. On accept emits
 * `PhysicalAttackDeclared`.
 */
export type {
  IPhysicalAttackContext,
  IPhysicalAttackOrderContext,
} from './gameSessionPhysicalHelpers';

export function declarePhysicalAttack(
  session: IGameSession,
  attackerId: string,
  orderedTargetId: string,
  attackType: PhysicalAttackType | string,
  { limb: orderedLimb, ...orderContext }: IPhysicalAttackOrderContext,
): IGameSession {
  const [limb, secondArm] = limbsOfOrder(orderedLimb);
  // Both arms punch, and nothing else is done with them.
  if (secondArm && attackType !== 'punch') return session;
  const context: IPhysicalAttackContext = secondArm
    ? { ...orderContext, limb, arm: undefined, twoHandedZweihander: false }
    : { ...orderContext, limb };
  // Picking a club up is aimed at no one: the order names the unit itself.
  const picksUpClub = attackType === 'find-club';
  const targetId = picksUpClub ? attackerId : orderedTargetId;
  const attackerState = session.currentState.units[attackerId];
  if (!attackerState || attackerState.destroyed) {
    return session;
  }
  if (isActivationComplete(attackerState)) return session;
  const targetState = session.currentState.units[targetId];
  if (!isSupportedPhysicalAttackType(attackType)) {
    return session;
  }

  if (
    session.currentState.sequencedTurns &&
    (!canActInPhysicalAttack(session, attackerId, attackType) ||
      (!picksUpClub && !isAdjacentEnemy(attackerState, targetState)))
  )
    return session;
  if (!physicalTypeAllowed(session.currentState, attackerState, attackType)) {
    return session;
  }
  const declaredLimb = physicalAttackLimbForDeclaration(attackType, {
    limb: context.limb,
    arm: context.arm,
    manifest: attackerState.criticalSlotManifest,
  });
  const priorPhysicalDeclarations = physicalAttackDeclarationsForTurn(
    session.events,
    session.currentState.turn,
    attackerId,
  );
  const allowedPhysicalAttacks = physicalAttackLimit(
    session.currentState,
    attackerState,
    context.pilotAbilities ?? attackerState.abilities,
  );
  // A club is picked up only as the whole melee, never after another attack.
  if (
    physicalAttacksSpent(priorPhysicalDeclarations, allowedPhysicalAttacks) ||
    (picksUpClub && priorPhysicalDeclarations.length > 0)
  ) {
    if (session.currentState.sequencedTurns) return session;
    return appendEvent(
      session,
      createPhysicalAttackResolvedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        attackerId,
        targetId,
        attackType,
        0,
        Infinity,
        false,
        undefined,
        'PhysicalAttackLimitReached',
      ),
    );
  }

  const blow = { attackerId, targetId, attackType, context };
  const first = declareBlow(session, { ...blow, limb: declaredLimb });
  if (!secondArm || !holdsNewDeclaration(session, first)) return first;
  // The order stands only with both arms: a refused one refuses the other.
  const second = { ...blow, context: { ...context, limb: secondArm } };
  const both = declareBlow(first, { ...second, limb: secondArm });
  return holdsNewDeclaration(first, both)
    ? both
    : declareBlow(session, { ...second, limb: secondArm });
}

function holdsNewDeclaration(
  before: IGameSession,
  after: IGameSession,
): boolean {
  return after.events
    .slice(before.events.length)
    .some(({ type }) => type === GameEventType.PhysicalAttackDeclared);
}

/** Records one blow, or why the rules refuse it; the unit may still attack. */
function declareBlow(
  session: IGameSession,
  blow: {
    readonly attackerId: string;
    readonly targetId: string;
    readonly attackType: PhysicalAttackType;
    readonly context: IPhysicalAttackContext;
    readonly limb: PhysicalAttackLimb | undefined;
  },
): IGameSession {
  const { attackerId, attackType, context, limb, targetId } = blow;
  const attackerState = entryAt(session.currentState.units, attackerId);
  const targetState = session.currentState.units[targetId];
  const input = buildPhysicalAttackInput({
    session,
    attackerId,
    targetId,
    attackType,
    context,
    attackerState,
    targetState,
    limb,
    deriveLimbsUsedFromEvents: true,
  });

  // Per task 3.1 / 3.2 / 3.3 / 3.4 / 3.5 / 3.6 / 3.7: restrictions run
  // per attack type. Charge / DFA / melee gate on the same helpers used
  // by the to-hit layer.
  const restriction = restrictionForPhysicalAttack(input);

  if (!restriction.allowed) {
    if (session.currentState.sequencedTurns) return session;
    // Per spec task 3.8: rejections surface as a
    // `PhysicalAttackResolved { hit:false, roll:0, toHitNumber:Infinity }`
    // event whose `location` field carries the reason code so replay +
    // UI can distinguish rejections from rolled misses. A future change
    // can promote this to a dedicated `PhysicalAttackInvalid` event.
    const sequence = session.events.length;
    const { turn } = session.currentState;
    return appendEvent(
      session,
      createPhysicalAttackResolvedEvent(
        session.id,
        sequence,
        turn,
        attackerId,
        targetId,
        attackType,
        0,
        Infinity,
        false,
        undefined,
        buildRestrictionEventReason(restriction),
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        weaponPhase(session),
      ),
    );
  }

  const sequence = session.events.length;
  const { turn } = session.currentState;
  // Pre-declaration to-hit calc — the resolver re-rolls, but the
  // declared event carries the calculated TN so UI can show the
  // forecast modal before resolution.
  const declaredTN = calculatePhysicalToHit(input).finalToHit;
  const hitTable = selectPhysicalHitTable(input);

  return appendEvent(
    session,
    createPhysicalAttackDeclaredEvent(
      session.id,
      sequence,
      turn,
      attackerId,
      targetId,
      attackType,
      declaredTN,
      limb,
      // Ordinary hits need no special-table override in the recorded declaration.
      hitTable === 'normal' ? undefined : hitTable,
      context.twoHandedZweihander,
      selectedINarcPodForBrushOff(attackType, context, targetState),
      context.blockerStepOutDecision,
      weaponPhase(session),
    ),
  );
}

/**
 * Resolve the leg attacks, or the swarm orders, declared in the weapon phase.
 * The caller resolves legs before the volleys, so a squad strikes with the
 * troopers it declared with, and swarms after them, so that fire aimed at a
 * squad still finds it on the ground.
 */
export function resolveAntiMekOrders(
  session: IGameSession,
  orders: 'legs' | 'swarms',
  contextByAttacker: Map<string, IPhysicalAttackContext>,
  diceRoller: DiceRoller,
  grid?: IHexGrid,
): IGameSession {
  const { turn, phase } = session.currentState;
  if (phase !== GamePhase.WeaponAttack) return session;
  return physicalAttackDeclarationsForCurrentTurn(session)
    .filter(
      ({ payload }) =>
        ((payload as IPhysicalAttackDeclaredPayload).attackType ===
          'leg-attack') ===
        (orders === 'legs'),
    )
    .reduce(
      (current, declaration) =>
        resolvePhysicalAttackDeclaration({
          session: current,
          declaration,
          contextByAttacker,
          diceRoller,
          grid,
          turn,
        }),
      session,
    );
}

/**
 * Resolve all PhysicalAttackDeclared events for the current turn.
 * Each declaration runs through `resolvePhysicalAttack` (to-hit, hit
 * location, damage). On hit emits `PhysicalAttackResolved` +
 * `DamageApplied` chain via the same `resolveDamagePipeline` used by
 * weapon attacks; queues `PhysicalAttackTarget` PSR for the target.
 * On miss for kick / charge / DFA queues an attacker PSR
 * (`KickMiss` / `MissedCharge` / `MissedDFA`).
 *
 * `contextByAttacker` carries the per-unit static data (tonnage,
 * piloting skill, etc.) — callers (InteractiveSession, GameEngine)
 * supply it from catalog data.
 */
export function resolveAllPhysicalAttacks(
  session: IGameSession,
  contextByAttacker: Map<string, IPhysicalAttackContext>,
  diceRoller: DiceRoller = rollDice,
  grid?: IHexGrid,
): IGameSession {
  const { turn, phase, sequencedTurns } = session.currentState;
  if (
    sequencedTurns &&
    (phase !== GamePhase.PhysicalAttack ||
      physicalResolutionStarted(session) ||
      !canAdvancePhase(session))
  )
    return session;
  const declarations = physicalAttackDeclarationsForCurrentTurn(session);

  // Ordered with the unit's fire, so before what was declared in this phase.
  let currentSession = resolveBuildingStrikes(
    session,
    contextByAttacker,
    diceRoller,
    grid,
  );
  for (const declaration of declarations) {
    currentSession = resolvePhysicalAttackDeclaration({
      session: currentSession,
      declaration,
      contextByAttacker,
      diceRoller,
      grid,
      turn,
    });
  }

  const resolved = isEarlyPhysical(currentSession.currentState)
    ? currentSession
    : appendChainWhipHoldChecks(
        currentSession,
        contextByAttacker,
        diceRoller,
        grid,
      );
  const settled = dislodgeFromDownedFlyers(
    session,
    resolved,
    d6RollerFromDice(diceRoller),
  );
  // A strike, or what a building took for its occupants, may bring it down.
  const collapsed = collapseBuildings(
    settled,
    session.events.length,
    d6RollerFromDice(diceRoller),
    grid,
  );
  applyChangedSessionTerrain(grid, session, collapsed);
  return appendImplantReactions(
    collapsed,
    collapsed.events.slice(session.events.length),
    { d6Roller: d6RollerFromDice(diceRoller), grid },
  );
}
