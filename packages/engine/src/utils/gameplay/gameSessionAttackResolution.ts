import {
  GameEventType,
  GamePhase,
  type IAttackDeclaredPayload,
  type IGameEvent,
  type IGameSession,
  type IHexGrid,
  type IUnitGameState,
} from '@/types/gameplay';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { entryAt } from '@/utils/indexed';
import { logger } from '@/utils/logger';

import type { ILiveWeaponCandidate } from './attackLegality';

import { consumeShotAmmo, firesWithoutAmmo } from './ammoTracking';
import { platoonAmmunition } from './ammoTracking/weapons';
import { INFANTRY_PROTECTED } from './attackRefusal';
import {
  findBoundIndirectSpotter,
  getDeclaredAttackLifecycle,
  isExplicitIndirectWeapon,
} from './attackResolutionLifecycle';
import { ammoFeedFault, explodeOnTwo } from './attackRollExplosion';
import {
  jamOnAttackRoll,
  jamSpoilsShot,
  recordWeaponJam,
  rollRotaryJams,
} from './autocannonJam';
import { lbxAmmunition, shotsOfMode } from './autocannonModes';
import { dislodgeFromDownedFlyers } from './battlearmor/swarmDislodge';
import { isProtectedInfantry } from './buildingShelter';
import { struckArc } from './calledShots';
import { missSpendsAmmoAndHeat, roundsPerShot } from './clusterWeapons';
import { shotMode } from './damage/targetHeat';
import { iNarcAmmunition } from './designatorMarkers';
import { d6RollerFromDice, type D6Roller, type DiceRoller } from './diceTypes';
import { loseChargedPpcOnTwo } from './equipmentSwitch';
import { firingArcToString } from './firingArc';
import {
  createAmmoConsumedEvent,
  createAttackResolvedEvent,
  createIndirectFireSpotterLostEvent,
} from './gameEvents';
import { assignPhaseAMS } from './gameSessionAttackResolution.ams';
import {
  indirectShotReachesInside,
  isTagShot,
  markedToHitNumber,
  rollNemesisShots,
} from './gameSessionAttackResolution.designators';
import {
  applyWeaponHit,
  prepareWeaponHit,
  resolveWeaponHit,
  type IResolveWeaponHitInput,
} from './gameSessionAttackResolution.hit';
import { buildWeaponAttackDataMap } from './gameSessionAttackResolutionHelpers';
import {
  appendAttackInvalid,
  appendInvalidForEach,
  invalidateSameHexAttack,
} from './gameSessionAttackResolutionValidation';
import { appendEvent, canAdvancePhase } from './gameSessionCore';
import { queueHeavyGaussRecoil } from './heavyGaussRecoil';
import { resolveHexAttacks, resolveLandedShells } from './hexAttackResolution';
import { roll2d6 as rollDice } from './hitLocation';
import { mmlAmmunition } from './mmlRounds';
import { nativeDamageTargetBlockedReason } from './nativeDamageTarget';
import { hasGunneryAptitude, rollSkillCheck } from './naturalAptitude';
import { effectiveSessionGrid } from './sessionTerrain';
import { sessionThroughFlight } from './sessionThroughFlight';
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
  // A sequenced battle never resolves a single declaration in isolation.
  if (session.currentState.sequencedTurns) return session;
  return processDeclaration(
    session,
    attackEvent,
    diceRoller,
    criticalD6Roller,
    weaponRosters,
    grid,
  );
}

type CommitShot = (session: IGameSession) => IGameSession;

/** Resolve one declaration, an aircraft in it shown where it passes. */
function processDeclaration(
  session: IGameSession,
  attackEvent: IGameEvent,
  diceRoller: DiceRoller,
  criticalD6Roller?: D6Roller,
  weaponRosters?: WeaponRostersByUnit,
  grid?: IHexGrid,
  volley?: CommitShot[],
  attackRolls?: ReadonlyMap<string, ReturnType<DiceRoller>>,
  tagsOnly?: boolean,
): IGameSession {
  const { attackerId, targetId } =
    attackEvent.payload as IAttackDeclaredPayload;
  const through = (board: IGameSession, act: CommitShot) =>
    sessionThroughFlight(board, attackerId, targetId, act);
  const shots: CommitShot[] | undefined = volley && [];
  const next = through(session, (shown) =>
    resolveDeclaration(
      shown,
      attackEvent,
      diceRoller,
      criticalD6Roller,
      weaponRosters,
      grid,
      shots,
      attackRolls,
      tagsOnly,
    ),
  );
  volley?.push(
    ...(shots ?? []).map(
      (shot): CommitShot =>
        (board) =>
          through(board, shot),
    ),
  );
  return next;
}

function resolveDeclaration(
  session: IGameSession,
  attackEvent: IGameEvent,
  diceRoller: DiceRoller,
  criticalD6Roller?: D6Roller,
  weaponRosters?: WeaponRostersByUnit,
  grid?: IHexGrid,
  volley?: CommitShot[],
  attackRolls?: ReadonlyMap<string, ReturnType<DiceRoller>>,
  tagsOnly?: boolean,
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

  const payload = attackEvent.payload as IAttackDeclaredPayload;
  const { attackerId, targetId, weaponAttacks, toHitNumber } = payload;
  const weaponDataMap = buildWeaponAttackDataMap(weaponAttacks);
  const tags = (slot: { readonly weaponId: string }) =>
    isTagShot(slot.weaponId, weaponDataMap.get(slot.weaponId)?.weaponName);
  // TAG first: see gameSessionAttackResolution.designators.ts.
  const pendingSlots = declarationLifecycle.slots
    .filter((slot) => slot.status === 'pending' && (!tagsOnly || tags(slot)))
    .sort((a, b) => Number(tags(b)) - Number(tags(a)));
  if (pendingSlots.length === 0) {
    return session;
  }

  let currentSession = session;

  const missingDamageInput = nativeDamageTargetBlockedReason(
    sessionCombatState(currentSession).units[targetId],
  );
  if (missingDamageInput) {
    return appendInvalidForEach(
      currentSession,
      attackerId,
      targetId,
      pendingSlots.map(({ weaponId }) => weaponId),
      'InvalidTarget',
      missingDamageInput,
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

  // A shot declared before this rule may still wait in a saved battle.
  const { phase, turn, units } = currentSession.currentState;
  const board = effectiveSessionGrid(currentSession, grid);
  const attacker = units[attackerId];
  const target = units[targetId];
  const scene = { events: currentSession.events, turn, phase, board };
  const isProtectedFrom = (unit: IUnitGameState | undefined): boolean =>
    !!board && !!unit && !!target && isProtectedInfantry(scene, unit, target);
  const isProtected = isProtectedFrom(attacker);

  for (const slot of pendingSlots) {
    const weaponId = slot.weaponId;
    const weaponData = weaponDataMap.get(weaponId);
    if (!weaponData) {
      logger.warn(
        `[resolveAttack] weaponAttacks payload missing entry for weapon "${weaponId}" on attacker "${attackerId}" — skipping. This indicates a malformed AttackDeclared event.`,
      );
      continue;
    }
    const isIndirect = isExplicitIndirectWeapon(payload, weaponData, weaponId);
    if (
      isProtected &&
      !(
        isIndirect &&
        indirectShotReachesInside(
          currentSession,
          attackEvent,
          weaponData,
          isProtectedFrom,
        )
      )
    ) {
      currentSession = appendAttackInvalid(
        currentSession,
        attackerId,
        targetId,
        'NoLineOfSight',
        INFANTRY_PROTECTED,
        weaponId,
      );
      continue;
    }
    const weaponName = weaponData.weaponName;
    const marked = markedToHitNumber(
      currentSession,
      attackEvent,
      weaponId,
      isIndirect,
    );

    let ammoBinIdForResolved: string | null = null;
    let spendRound: (() => void) | undefined;
    // The bin the shot draws on, for a weapon fed with rounds.
    let fedFrom: { binId: string; roundsLeft: number } | undefined;
    // Shots of the mode, cut to the rounds left (UltraWeaponHandler.java:78-84).
    let shotsFired = shotsOfMode(weaponData.mode);
    const attackerStateForAmmo = entryAt(
      currentSession.currentState.units,
      attackerId,
    );
    const ammoState = usableAmmo(attackerStateForAmmo) ?? {};
    const personal = platoonAmmunition(attackerStateForAmmo, {
      id: weaponId,
      name: weaponName,
      location:
        weaponRosters
          ?.get(attackerId)
          ?.find((w) => (w.id ?? w.weaponId) === weaponId)?.location ??
        attackerStateForAmmo.weaponLocationById?.[weaponId],
    });
    if (
      personal !== 'personal' &&
      (personal || !firesWithoutAmmo(ammoState, weaponName, weaponId))
    ) {
      const drawn = consumeShotAmmo(
        ammoState,
        attackerId,
        personal?.family ??
          mmlAmmunition(weaponId, weaponName, weaponData.mode, ammoState) ??
          lbxAmmunition(weaponId, weaponName, weaponData.mode) ??
          iNarcAmmunition(
            { id: weaponId, name: weaponName },
            weaponData.mode,
          ) ??
          weaponName,
        roundsPerShot(weaponId, weaponName) * shotsFired,
        weaponId,
      );
      const [firstDrawn] = drawn;
      if (!firstDrawn) {
        currentSession = appendAttackInvalid(
          currentSession,
          attackerId,
          targetId,
          'OutOfAmmo',
          `No matching non-empty ammo bin for "${weaponName}"`,
          weaponId,
        );
        continue;
      }
      if (shotsFired > 1)
        shotsFired = drawn.reduce(
          (rounds, { event }) => rounds + event.roundsConsumed,
          0,
        );
      spendRound = () => {
        for (const { event } of drawn) {
          currentSession = appendEvent(
            currentSession,
            createAmmoConsumedEvent(
              currentSession.id,
              currentSession.events.length,
              currentSession.currentState.turn,
              GamePhase.WeaponAttack,
              attackerId,
              event.binId,
              event.weaponType,
              event.roundsConsumed,
              event.roundsRemaining,
            ),
          );
        }
        ammoBinIdForResolved = firstDrawn.event.binId;
      };
      fedFrom = {
        binId: firstDrawn.event.binId,
        roundsLeft: firstDrawn.event.roundsRemaining,
      };
    }
    const firesOnMiss = missSpendsAmmoAndHeat(
      weaponId,
      weaponName,
      weaponData.mode,
    );
    if (firesOnMiss) spendRound?.();

    const skillRoll = () =>
      rollSkillCheck(
        diceRoller,
        hasGunneryAptitude(
          currentSession.currentState.units[attackerId]?.abilities,
        ),
      );
    // A Nemesis pod may take the missiles before they reach their target.
    const nemesis = rollNemesisShots(
      currentSession,
      attackerId,
      weaponData,
      ammoBinIdForResolved,
      skillRoll,
    );
    currentSession = nemesis.session;
    const shotTargetId = nemesis.taken?.targetId ?? targetId;
    const weaponToHitNumber =
      nemesis.taken?.toHitNumber ??
      marked ??
      weaponData.toHitNumber ??
      toHitNumber;
    const attackRoll =
      nemesis.taken?.roll ?? attackRolls?.get(weaponId) ?? skillRoll();
    let hit = attackRoll.total >= weaponToHitNumber;
    // The attack that jams the gun still resolves (RACHandler.java:72-120).
    const jam = jamOnAttackRoll(
      { id: weaponId, name: weaponName },
      shotsFired,
      attackRoll.total,
      entryAt(currentSession.currentState.units, attackerId),
      d6RollerFromDice(diceRoller),
    );
    currentSession = recordWeaponJam(currentSession, attackerId, jam);
    currentSession = queueHeavyGaussRecoil(
      currentSession,
      attackerId,
      weaponName,
    );
    currentSession = loseChargedPpcOnTwo(
      currentSession,
      attackerId,
      weaponId,
      attackRoll.total,
    );
    const intact = currentSession;
    currentSession = explodeOnTwo(
      currentSession,
      {
        unitId: attackerId,
        weaponId,
        weaponName,
        mode: weaponData.mode,
        attackRoll: attackRoll.total,
        jam,
      },
      d6RollerFromDice(diceRoller),
    );
    // A pulse module's laser still fires; an autocannon that blows up does not,
    // nor does a prototype Ultra lost as it jams.
    if (
      jamSpoilsShot(jam) ||
      (currentSession !== intact && weaponData.mode !== 'Pulse')
    )
      hit = false;
    if (fedFrom) {
      const fed = currentSession;
      currentSession = ammoFeedFault(
        currentSession,
        {
          unitId: attackerId,
          weaponId,
          weaponName,
          attackRoll: attackRoll.total,
          ...fedFrom,
        },
        d6RollerFromDice(diceRoller),
      );
      if (currentSession !== fed) hit = false;
    }

    // Spotter-liveness mid-resolution re-check bound to this specific
    // AttackDeclared event, turn, attacker, and weapon (prevents stale
    // cross-turn or cross-declaration spotter events from affecting Direct fire).
    const boundSpotter = findBoundIndirectSpotter(
      currentSession.events,
      attackEvent,
      weaponId,
      isIndirect,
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
    if (!firesOnMiss && hit) spendRound?.();

    const { turn } = currentSession.currentState;

    const { units } = sessionCombatState(currentSession);
    const attackerState = entryAt(units, attackerId);
    const targetState = entryAt(units, shotTargetId);
    // A redirected Nemesis shot is no longer the called one
    // (ComputeToHit.java:1343-1346 resets a shot that changes target).
    const firingArc = struckArc(
      attackerState.position,
      targetState,
      nemesis.taken ? undefined : weaponData.calledShotDirection,
    );
    const arcString = firingArcToString(firingArc);

    if (hit) {
      const mode = shotMode(
        { id: weaponId, name: weaponName },
        weaponData.mode,
        ammoState[ammoBinIdForResolved ?? ''],
      );
      const shot: Omit<IResolveWeaponHitInput, 'session'> = {
        grid,
        // Cover and the defender's AMS belong to the declared target.
        payload: nemesis.taken
          ? {
              ...payload,
              targetId: shotTargetId,
              selectedAMSWeaponIds: undefined,
            }
          : payload,
        attackerId,
        targetId: shotTargetId,
        weaponId,
        weaponName,
        // A redirected shot has its own cover, not the declared target's.
        weaponData: {
          ...weaponData,
          mode,
          ...(nemesis.taken
            ? {
                modifiers: nemesis.taken.modifiers,
                calledShotDirection: undefined,
                onlyLegs: undefined,
              }
            : {}),
        },
        attackRollTotal: attackRoll.total,
        weaponToHitNumber,
        shotsFired,
        clusterRound: weaponData.mode === 'Cluster',
        firingArc,
        arcString,
        ammoBinIdForResolved,
        targetState,
        targetRoster: weaponRosters?.get(shotTargetId),
        turn,
        diceRoller,
        criticalD6Roller,
      };
      const input = { ...shot, session: currentSession };
      // A mark does no damage, so it need not wait for the volley's impacts.
      if (volley && !isTagShot(weaponId, weaponName)) {
        // Reserve the shot, its spotter and interception from the undamaged
        // board. Only the target's damage ledger advances between impacts.
        const { session: reserved, prepared } = prepareWeaponHit(input);
        currentSession = reserved;
        volley.push((board) =>
          applyWeaponHit(
            {
              ...shot,
              session: board,
              targetState: entryAt(
                sessionCombatState(board).units,
                shotTargetId,
              ),
            },
            prepared,
          ),
        );
      } else {
        currentSession = resolveWeaponHit(input);
      }
    } else {
      // A miss still makes its firing heat (TechManual p.68: heat is charged
      // when the weapon fires, not on a hit) unless the weapon held its fire.
      // Pass arcString so UI consumers see where the attack was fired from,
      // and ammoBinIdForResolved so replay / UI can trace the bin it drew from.
      const miss: CommitShot = (board) =>
        appendEvent(
          board,
          createAttackResolvedEvent(
            board.id,
            board.events.length,
            turn,
            attackerId,
            shotTargetId,
            weaponId,
            attackRoll.total,
            weaponToHitNumber,
            false,
            undefined,
            undefined,
            firesOnMiss ? weaponData.heat : 0,
            arcString,
            ammoBinIdForResolved,
          ),
        );
      // A TAG that waited would still be pending for the other shots' pass.
      if (volley && !isTagShot(weaponId, weaponName)) volley.push(miss);
      else currentSession = miss(currentSession);
    }
  }

  return currentSession;
}

/** Crews that clear a jam roll before any shot (TWGameManager.java:11311). */
function clearRotaryJams(session: IGameSession, d6: D6Roller): IGameSession {
  const rolled = new Set(
    session.events
      .filter(
        ({ type, turn }) =>
          type === GameEventType.WeaponJamChanged &&
          turn === session.currentState.turn,
      )
      .map(({ actorId }) => actorId),
  );
  return Object.values(session.currentState.units)
    .filter(({ id }) => !rolled.has(id))
    .reduce(
      (board, unit) =>
        rollRotaryJams(unit, d6).reduce(
          (next, jam) => recordWeaponJam(next, unit.id, jam),
          board,
        ),
      session,
    );
}

export function resolveAllAttacks(
  session: IGameSession,
  diceRoller: DiceRoller = rollDice,
  weaponRosters?: WeaponRostersByUnit,
  grid?: IHexGrid,
): IGameSession {
  const live = session.currentState.sequencedTurns;
  if (
    live &&
    (session.currentState.phase !== GamePhase.WeaponAttack ||
      !canAdvancePhase(session))
  )
    return session;
  const volley: CommitShot[] | undefined = live ? [] : undefined;
  let currentSession = clearRotaryJams(session, d6RollerFromDice(diceRoller));
  for (const tagsOnly of [true, false]) {
    // Systems choose once TAG has marked: a mark changes which attacks hit.
    const engaged = tagsOnly
      ? undefined
      : assignPhaseAMS(currentSession, diceRoller, weaponRosters);
    for (const event of session.events) {
      if (event.type !== GameEventType.AttackDeclared) continue;
      if (event.turn !== session.currentState.turn) continue;
      currentSession = processDeclaration(
        currentSession,
        engaged?.get(event.id)?.event ?? event,
        diceRoller,
        undefined,
        weaponRosters,
        grid,
        volley,
        engaged?.get(event.id)?.attackRolls,
        tagsOnly,
      );
    }
  }
  // Before the reserved impacts, so ammunition is drawn from the same board.
  const shells = currentSession.events.length;
  currentSession = resolveHexAttacks(currentSession, diceRoller, grid);
  const resolved = volley
    ? volley.reduce((board, commit) => commit(board), currentSession)
    : currentSession;
  return dislodgeFromDownedFlyers(
    session,
    resolveLandedShells(resolved, shells, diceRoller, grid),
    d6RollerFromDice(diceRoller),
  );
}
