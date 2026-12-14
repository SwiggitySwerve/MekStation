import {
  GameEventType,
  GamePhase,
  IAttackDeclaredPayload,
  IGameEvent,
  IGameSession,
  type IHexGrid,
} from '@/types/gameplay';
import { logger } from '@/utils/logger';

import type { ILiveWeaponCandidate } from './attackLegality';

import { consumeAmmo, isEnergyWeapon } from './ammoTracking';
import { platoonAmmunition } from './ammoTracking/weapons';
import {
  findBoundIndirectSpotter,
  getDeclaredAttackLifecycle,
  isExplicitIndirectWeapon,
} from './attackResolutionLifecycle';
import { type D6Roller, type DiceRoller } from './diceTypes';
import { calculateFiringArc } from './firingArc';
import {
  createAmmoConsumedEvent,
  createAttackInvalidEvent,
  createAttackResolvedEvent,
  createIndirectFireSpotterLostEvent,
} from './gameEvents';
import { resolveWeaponHit } from './gameSessionAttackResolution.hit';
import {
  buildWeaponAttackDataMap,
  firingArcToString,
} from './gameSessionAttackResolutionHelpers';
import {
  appendAttackInvalid,
  invalidateSameHexAttack,
} from './gameSessionAttackResolutionValidation';
import { appendEvent } from './gameSessionCore';
import { roll2d6 as rollDice } from './hitLocation';
import { nativeDamageTargetBlockedReason } from './nativeDamageTarget';
import { sessionCombatState } from './unitRosterTypes';

/** Optional live installation identities for old games without a complete manifest. */
export type WeaponRostersByUnit = ReadonlyMap<
  string,
  readonly ILiveWeaponCandidate[]
>;

export function resolveAttack(
  session: IGameSession,
  attackEvent: IGameEvent,
  diceRoller: DiceRoller = rollDice,
  criticalD6Roller?: D6Roller,
  weaponRosters?: WeaponRostersByUnit,
  grid?: IHexGrid,
): IGameSession {
  if (attackEvent.type !== GameEventType.AttackDeclared) {
    return session;
  }

  const declarationLifecycle = getDeclaredAttackLifecycle(
    session.events,
    attackEvent,
  );
  if (!declarationLifecycle || declarationLifecycle.wholeAttackRejected) {
    return session;
  }

  const pendingSlots = declarationLifecycle.slots.filter(
    (slot) => slot.status === 'pending',
  );
  if (pendingSlots.length === 0) {
    return session;
  }

  const payload = attackEvent.payload as IAttackDeclaredPayload;
  const { attackerId, targetId, weaponAttacks, toHitNumber } = payload;

  const weaponDataMap = buildWeaponAttackDataMap(weaponAttacks);

  let currentSession = session;

  const missingDamageInput = nativeDamageTargetBlockedReason(
    sessionCombatState(currentSession).units[targetId],
  );
  if (missingDamageInput) {
    return pendingSlots.reduce(
      (next, { weaponId }) =>
        appendAttackInvalid(
          next,
          attackerId,
          targetId,
          'InvalidTarget',
          missingDamageInput,
          weaponId,
        ),
      currentSession,
    );
  }
  const invalidSameHexSession = invalidateSameHexAttack(
    currentSession,
    attackerId,
    targetId,
    pendingSlots.map(
      ({ weaponId }) => weaponDataMap.get(weaponId) ?? { weaponId },
    ),
    weaponRosters?.get(attackerId),
  );
  if (invalidSameHexSession) {
    return invalidSameHexSession;
  }

  for (const slot of pendingSlots) {
    const weaponId = slot.weaponId;
    const weaponData = weaponDataMap.get(weaponId);
    if (!weaponData) {
      logger.warn(
        `[resolveAttack] weaponAttacks payload missing entry for weapon "${weaponId}" on attacker "${attackerId}" — skipping. This indicates a malformed AttackDeclared event.`,
      );
      continue;
    }
    const weaponName = weaponData.weaponName;

    let ammoBinIdForResolved: string | null = null;
    const attackerStateForAmmo = currentSession.currentState.units[attackerId];
    const ammoState = attackerStateForAmmo?.ammoState ?? {};
    const personal = platoonAmmunition(attackerStateForAmmo, {
      id: weaponId,
      name: weaponName,
      location:
        weaponRosters
          ?.get(attackerId)
          ?.find((w) => (w.id ?? w.weaponId) === weaponId)?.location ??
        attackerStateForAmmo.weaponLocationById?.[weaponId],
    });
    if (personal !== 'personal' && (personal || !isEnergyWeapon(weaponName))) {
      const ammoResult = consumeAmmo(
        ammoState,
        attackerId,
        personal?.family ?? weaponName,
      );
      if (!ammoResult) {
        const invalidSequence = currentSession.events.length;
        const { turn: invalidTurn } = currentSession.currentState;
        currentSession = appendEvent(
          currentSession,
          createAttackInvalidEvent(
            currentSession.id,
            invalidSequence,
            invalidTurn,
            attackerId,
            targetId,
            'OutOfAmmo',
            weaponId,
            `No matching non-empty ammo bin for "${weaponName}"`,
          ),
        );
        continue;
      }
      const ammoSequence = currentSession.events.length;
      const ammoTurn = currentSession.currentState.turn;
      currentSession = appendEvent(
        currentSession,
        createAmmoConsumedEvent(
          currentSession.id,
          ammoSequence,
          ammoTurn,
          GamePhase.WeaponAttack,
          attackerId,
          ammoResult.event.binId,
          ammoResult.event.weaponType,
          ammoResult.event.roundsConsumed,
          ammoResult.event.roundsRemaining,
        ),
      );
      ammoBinIdForResolved = ammoResult.event.binId;
    }

    const weaponToHitNumber = weaponData.toHitNumber ?? toHitNumber;
    const attackRoll = diceRoller();
    let hit = attackRoll.total >= weaponToHitNumber;

    // Spotter-liveness mid-resolution re-check bound to this specific
    // AttackDeclared event, turn, attacker, and weapon (prevents stale
    // cross-turn or cross-declaration spotter events from affecting Direct fire).
    const boundSpotter = findBoundIndirectSpotter(
      currentSession.events,
      attackEvent,
      weaponId,
      isExplicitIndirectWeapon(payload, weaponData, weaponId),
    );
    if (boundSpotter) {
      const spotterUnit =
        currentSession.currentState.units[boundSpotter.spotterId];
      if (spotterUnit?.destroyed) {
        const lostSequence = currentSession.events.length;
        const lostTurn = currentSession.currentState.turn;
        currentSession = appendEvent(
          currentSession,
          createIndirectFireSpotterLostEvent(
            currentSession.id,
            lostSequence,
            lostTurn,
            attackerId,
            boundSpotter.spotterId,
            weaponId,
            boundSpotter.targetHex,
            boundSpotter.basis,
            'Spotter destroyed before resolution',
            ammoBinIdForResolved ?? undefined,
          ),
        );
        hit = false;
      }
    }

    const { turn } = currentSession.currentState;

    const { units } = sessionCombatState(currentSession);
    const attackerState = units[attackerId];
    const targetState = units[targetId];
    const firingArc = calculateFiringArc(
      attackerState.position,
      targetState.position,
      targetState.facing,
    );
    const arcString = firingArcToString(firingArc);

    if (hit) {
      currentSession = resolveWeaponHit({
        session: currentSession,
        grid,
        payload,
        attackerId,
        targetId,
        weaponId,
        weaponName,
        weaponData,
        attackRollTotal: attackRoll.total,
        weaponToHitNumber,
        firingArc,
        arcString,
        ammoBinIdForResolved,
        targetState,
        targetRoster: weaponRosters?.get(targetId),
        turn,
        diceRoller,
        criticalD6Roller,
      });
    } else {
      // Miss — attacker still generates firing heat per canonical rules
      // (TechManual p.68: heat is charged at weapon-firing time, not on
      // hit). Pass weaponData.heat so the heat phase accumulates correctly,
      // arcString so UI consumers see where the attack was fired from, and
      // ammoBinIdForResolved so replay / UI can still trace which bin the
      // shot drew from even on a miss.
      const resolvedEvent = createAttackResolvedEvent(
        currentSession.id,
        currentSession.events.length,
        turn,
        attackerId,
        targetId,
        weaponId,
        attackRoll.total,
        weaponToHitNumber,
        false,
        undefined,
        undefined,
        weaponData.heat,
        arcString,
        ammoBinIdForResolved,
      );
      currentSession = appendEvent(currentSession, resolvedEvent);
    }
  }

  return currentSession;
}

export function resolveAllAttacks(
  session: IGameSession,
  diceRoller: DiceRoller = rollDice,
  weaponRosters?: WeaponRostersByUnit,
  grid?: IHexGrid,
): IGameSession {
  let currentSession = session;
  for (const event of session.events) {
    if (event.type !== GameEventType.AttackDeclared) continue;
    if (event.turn !== session.currentState.turn) continue;
    currentSession = resolveAttack(
      currentSession,
      event,
      diceRoller,
      undefined,
      weaponRosters,
      grid,
    );
  }
  return currentSession;
}
