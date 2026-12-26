import type { IWeaponAttack } from '@/types/gameplay/CombatInterfaces';
import type { AimedLocation } from '@/types/gameplay/CombatLocationTypes';
import type { IAttackInvalidPayload } from '@/types/gameplay/GameSessionAttackEvents';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import { aimedLocationOf, askedAimOf } from '@/utils/gameplay/aimedShots';
import { platoonAttackAmmoRemaining } from '@/utils/gameplay/ammoTracking/weapons';
import { callableShots } from '@/utils/gameplay/calledShots';
import { projectCommittedAttack } from '@/utils/gameplay/combatProjection.committedAttack';
import { calculateFiringArc } from '@/utils/gameplay/firingArc';
import { declareAttack, lockAttack } from '@/utils/gameplay/gameSession';
import { isActivationComplete } from '@/utils/gameplay/gameSessionActivation';
import { isTagShot } from '@/utils/gameplay/gameSessionAttackResolution.designators';
import { appendAttackInvalid } from '@/utils/gameplay/gameSessionAttackResolutionValidation';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { isRepresentedVehicleAttacker } from '@/utils/gameplay/hullDownRestrictions';
import { isMortar } from '@/utils/gameplay/indirectFire';
import { recordedSessionGrid } from '@/utils/gameplay/sessionTerrain';
import { sessionThroughFlight } from '@/utils/gameplay/sessionThroughFlight';
import {
  getTargetCoverInfo,
  targetCoverOptionsForUnitState,
} from '@/utils/gameplay/terrainCover';
import { calculateTargetTerrainModifierFromHex } from '@/utils/gameplay/toHit';
import { reachesOnlyLegs } from '@/utils/gameplay/underwaterAttacks';
import { sessionCombatState } from '@/utils/gameplay/unitRosterTypes';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';
import {
  weaponAttackGeometry,
  zeroRangeAttackDetails,
} from '@/utils/gameplay/weaponAttackDistance';
import {
  attackerArcContextFromUnitState,
  resolveAttackerSummaryArc,
} from '@/utils/gameplay/weaponMountFiringArc';
import { itemAt } from '@/utils/indexed';

import type { IApplyAttackInput } from './InteractiveSession.actions.attackTypes';

import { buildSelectedAMSWeaponMounts } from './InteractiveSession.actions.attackAms';
import { withNemesisShots } from './InteractiveSession.actions.attackNemesis';
import {
  attackPreResolutionForInteractiveAttack,
  enrichAttackDeclaredEventFromProjection,
  indirectInterveningTerrainEffects,
} from './InteractiveSession.actions.attackProjection';
import { bestAttackRangeBracket } from './InteractiveSession.actions.attackRange';
import {
  classifyInteractiveAttackWeapons,
  initialAttackInvalidSession,
  noLineOfSightInvalidSession,
  rangeAndArcInvalidSession,
} from './InteractiveSession.actions.attackValidation';

export function applyInteractiveSessionAttack(
  input: IApplyAttackInput,
): IGameSession {
  const session = declareInteractiveSessionAttackGroup(input);
  // Invalid declarations return without locking (the player can adjust and
  // retry) — a declaration happened only if an AttackDeclared event landed.
  const declared = session.events
    .slice(input.session.events.length)
    .some((event) => event.type === GameEventType.AttackDeclared);
  return declared ? lockAttack(session, input.attackerId) : session;
}

export interface IDeclareAttackGroupOptions {
  /**
   * Complete-game AI compatibility flag: keep the compact `declareAttack`
   * payload when projection enrichment is redundant (Short/Direct, no C3 or
   * indirect fire, uniform per-weapon TN/modifiers matching the volley).
   * Human and live interactive declarations never set this flag.
   */
  readonly compactRedundantEnrichment?: boolean;
}

/**
 * Declare one target group WITHOUT locking the attacker — the volley path
 * declares one group per target, primary first, then locks once after the final
 * group so a multi-target volley commits atomically. The single-target
 * `applyInteractiveSessionAttack` wraps this with the lock, preserving its
 * legacy byte-for-byte behavior.
 */
export function declareInteractiveSessionAttackGroup(
  request: IApplyAttackInput,
  options?: IDeclareAttackGroupOptions,
): IGameSession {
  const { session, attackerId, targetId } = request;
  return sessionThroughFlight(session, attackerId, targetId, (shown) =>
    declareAttackGroup(
      shown === session
        ? request
        : { ...request, session: shown, targetHex: undefined },
      session,
      options,
    ),
  );
}

/** `real` is the battle with no aircraft shown where the two units pass. */
function declareAttackGroup(
  request: IApplyAttackInput,
  real: IGameSession,
  options?: IDeclareAttackGroupOptions,
): IGameSession {
  const input = request.grid
    ? request
    : { ...request, grid: recordedSessionGrid(request.session) };
  const { units } = sessionCombatState(input.session);
  const attackerUnit = units[input.attackerId];
  if (attackerUnit && isActivationComplete(attackerUnit)) return input.session;
  const unitWeapons = input.weaponsByUnit.get(input.attackerId) ?? [];
  const selectedAttacks: IWeaponAttack[] = buildWeaponAttacks(
    input.weaponIds,
    unitWeapons,
    input.attackerId,
    input.weaponModesByWeaponId,
    {
      attackerUnit,
      calledShots: input.calledShots,
      teammateCalledShots: input.teammateCalledShots,
    },
  );
  const targetUnit = units[input.targetId];
  const initialInvalidSession = initialAttackInvalidSession({
    input,
    real,
    weaponAttacks: selectedAttacks,
    attackerUnit,
    targetUnit,
  });
  if (initialInvalidSession) return initialInvalidSession;
  if (!attackerUnit || !targetUnit) return input.session;

  const weaponAttacks = selectedAttacks
    .filter((weapon) => platoonAttackAmmoRemaining(attackerUnit, weapon) !== 0)
    .map((weapon) => {
      const aimedLocation = aimedLocationOf(
        attackerUnit,
        targetUnit,
        { id: weapon.weaponId, name: weapon.weaponName, mode: weapon.mode },
        askedAimOf(input, weapon.weaponId),
      );
      return aimedLocation ? { ...weapon, aimedLocation } : weapon;
    });
  const [firstSelected] = selectedAttacks;
  if (firstSelected && !weaponAttacks.length) {
    return appendAttackInvalid(
      input.session,
      input.attackerId,
      input.targetId,
      'OutOfAmmo',
      'No selected weapons have ammunition remaining',
      firstSelected.weaponId,
    );
  }

  const attackerIsRepresentedVehicle = isRepresentedVehicleAttacker({
    unitType: attackerUnit.unitType,
    combatStateKind: attackerUnit.combatState?.kind,
  });

  const resolvedTargetHex = input.targetHex ?? targetUnit.position;
  const { distance: attackRange, targetFootprint } = weaponAttackGeometry(
    attackerUnit,
    targetUnit,
    resolvedTargetHex,
  );
  const arcContext = attackerArcContextFromUnitState(
    input.attackerId,
    attackerUnit,
  );
  const targetArc = resolveAttackerSummaryArc(
    arcContext,
    weaponAttacks,
    resolvedTargetHex,
    attackRange,
  );
  if (targetArc === null) {
    return appendAttackInvalid(
      input.session,
      input.attackerId,
      input.targetId,
      'SameHex',
      zeroRangeAttackDetails(attackerUnit.position, resolvedTargetHex),
      input.weaponIds[0],
    );
  }

  const {
    directLos,
    weaponsInRange,
    rangeBlockedReason,
    weaponsInArc,
    usableWeaponAttacks,
    waterAttackInvalidState,
    invalidTrajectory,
    hullDownLegWeaponInvalidWeapon,
    hullDownVehicleFrontWeaponInvalidWeapon,
  } = classifyInteractiveAttackWeapons({
    input,
    weaponAttacks,
    attackRange,
    targetFootprint,
    arcContext,
    attackerUnit,
    targetUnit,
    attackerIsRepresentedVehicle,
    resolvedTargetHex,
  });
  const committedAttackProjection = projectCommittedAttack({
    input,
    weaponAttacks: usableWeaponAttacks,
    targetHex: resolvedTargetHex,
  });
  const indirectFireResolution = attackPreResolutionForInteractiveAttack({
    input,
    committedAttackProjection,
    usableWeaponAttacks,
  });
  if (weaponsInRange.length === 0) {
    return appendAttackInvalid(
      input.session,
      input.attackerId,
      input.targetId,
      'OutOfRange',
      rangeBlockedReason ??
        `Target at ${attackRange} hexes is outside the selected weapons' range`,
      input.weaponIds[0],
    );
  }
  if (weaponsInArc.length === 0 || usableWeaponAttacks.length === 0) {
    return rangeAndArcInvalidSession({
      input,
      targetArc,
      waterAttackInvalidState,
      hullDownLegWeaponInvalidWeapon,
      hullDownVehicleFrontWeaponInvalidWeapon,
      invalidTrajectory,
      attackerUnit,
      attackerIsRepresentedVehicle,
    });
  }

  const attackRangeBracket = bestAttackRangeBracket(
    attackRange,
    usableWeaponAttacks,
  );

  const losInvalid = noLineOfSightInvalidSession({
    input,
    directLos,
    usableWeaponAttacks,
    indirectFireResolution,
  });
  if (losInvalid) return losInvalid;

  const targetPartialCover =
    input.grid && resolvedTargetHex
      ? getTargetCoverInfo(
          input.grid,
          attackerUnit.position,
          resolvedTargetHex,
          targetCoverOptionsForUnitState(targetUnit),
          directLos,
        ).partialCover
      : false;
  const targetTerrainModifier =
    input.grid && resolvedTargetHex
      ? calculateTargetTerrainModifierFromHex(
          input.grid.hexes.get(coordToKey(resolvedTargetHex)),
          targetUnit,
        )
      : null;
  const callable = callableShots(
    input.session.config.optionalRules,
    targetUnit,
    targetPartialCover,
  );
  const badCall = usableWeaponAttacks.find(
    ({ calledShotDirection, aimedLocation }) =>
      calledShotDirection &&
      (aimedLocation || !callable.includes(calledShotDirection)),
  );
  if (badCall) {
    return appendAttackInvalid(
      input.session,
      input.attackerId,
      input.targetId,
      'InvalidTarget',
      'This shot cannot be called there, or it is aimed already',
      badCall.weaponId,
    );
  }
  const selectedAMSValidation = buildSelectedAMSWeaponMounts({
    events: input.session.events,
    turn: input.session.currentState.turn,
    selectedAMSWeaponIds: input.selectedAMSWeaponIds,
    incomingWeapons: usableWeaponAttacks,
    targetWeapons: input.weaponsByUnit.get(input.targetId) ?? [],
    targetState: targetUnit,
    attackerPosition: attackerUnit.position,
    incomingAttackArc: calculateFiringArc(
      attackerUnit.position,
      targetUnit.position,
      targetUnit.facing,
    ),
    optionalRules: input.session.config.optionalRules,
  });
  if (selectedAMSValidation.invalid) {
    return appendAttackInvalid(
      input.session,
      input.attackerId,
      input.targetId,
      'InvalidTarget',
      selectedAMSValidation.invalid.details,
      selectedAMSValidation.invalid.incomingWeaponId,
    );
  }
  const selectedAMSWeaponMounts = selectedAMSValidation.mounts;

  // An automatic shot that elected a spotter must keep the same trajectory
  // on the companion events, damage calculation and recovered declaration.
  const declaredWeapons = withNemesisShots(
    input,
    indirectFireResolution?.isIndirect
      ? usableWeaponAttacks.map((weapon) => ({
          ...weapon,
          mode: 'Indirect' as const,
        }))
      : usableWeaponAttacks,
  ).map((weapon) =>
    input.grid && reachesOnlyLegs(input.grid, weapon, attackerUnit, targetUnit)
      ? { ...weapon, onlyLegs: true as const }
      : weapon,
  );
  const firstShot = itemAt(declaredWeapons, 0);
  let session = declareAttack(
    input.session,
    input.attackerId,
    input.targetId,
    declaredWeapons,
    attackRange,
    attackRangeBracket,
    indirectFireResolution,
    resolvedTargetHex,
    targetPartialCover,
    directLos?.hasLOS
      ? directLos.interveningTerrainEffects
      : input.grid && !isMortar(firstShot.weaponId, firstShot.weaponName)
        ? indirectInterveningTerrainEffects({
            targetId: input.targetId,
            session: input.session,
            grid: input.grid,
            targetHex: resolvedTargetHex,
            indirectFireResolution,
          })
        : [],
    targetTerrainModifier,
    input.selectedAMSWeaponIds,
    selectedAMSWeaponMounts,
    unitWeapons,
    input.grid,
    input.volleyTargetIds,
  );
  session = enrichAttackDeclaredEventFromProjection({
    session,
    appendedFromIndex: input.session.events.length,
    before: input.session,
    attackerId: input.attackerId,
    targetId: input.targetId,
    projection: committedAttackProjection,
    weaponAttacks: declaredWeapons,
    compactRedundantFields: options?.compactRedundantEnrichment === true,
  });
  return session;
}

/** One target group of a composed volley (compile-down shape). */
export interface IVolleyGroup {
  readonly targetId: string;
  readonly weaponIds: readonly string[];
  readonly modesByWeaponId: Readonly<Record<string, WeaponFireMode>>;
  readonly aimedLocation?: AimedLocation;
  readonly aimedLocationsByWeaponId?: Readonly<Record<string, AimedLocation>>;
  readonly calledShots?: IApplyAttackInput['calledShots'];
}

type VolleyBase = Omit<
  IApplyAttackInput,
  | 'targetId'
  | 'weaponIds'
  | 'weaponModesByWeaponId'
  | 'aimedLocation'
  | 'aimedLocationsByWeaponId'
  | 'targetHex'
  | 'volleyTargetIds'
>;

/**
 * Stage target groups on immutable sessions. Only the completed fold can be
 * committed. On failure, emit the rejection at the original next sequence so
 * retries cannot see abandoned shots, spotters or reservations.
 */
export function stageAttackGroups(
  base: VolleyBase,
  groups: readonly IVolleyGroup[],
  options?: IDeclareAttackGroupOptions,
): { readonly ok: boolean; readonly session: IGameSession } {
  let session = base.session;
  const roster = base.weaponsByUnit.get(base.attackerId) ?? [];
  const tags = (id: string) =>
    isTagShot(id, roster.find((weapon) => weapon.id === id)?.name);
  // TAG fires in a phase of its own.
  const volleyTargetIds = groups
    .filter(({ weaponIds }) => !weaponIds.every(tags))
    .map(({ targetId }) => targetId);
  for (const group of groups) {
    const before = session.events.length;
    const next = declareInteractiveSessionAttackGroup(
      {
        ...base,
        session,
        volleyTargetIds,
        targetId: group.targetId,
        weaponIds: group.weaponIds,
        weaponModesByWeaponId: group.modesByWeaponId,
        aimedLocation: group.aimedLocation,
        aimedLocationsByWeaponId: group.aimedLocationsByWeaponId,
        calledShots: group.calledShots ?? base.calledShots,
        targetHex: session.currentState.units[group.targetId]?.position,
      },
      options,
    );
    const appended = next.events.slice(before);
    if (
      !appended.some((event) => event.type === GameEventType.AttackDeclared)
    ) {
      const failure = appended.find(
        (event) => event.type === GameEventType.AttackInvalid,
      )?.payload as IAttackInvalidPayload | undefined;
      const rejected =
        !failure || session === base.session
          ? next
          : appendAttackInvalid(
              base.session,
              base.attackerId,
              group.targetId,
              failure.reason,
              failure.details ?? 'Invalid attack',
              failure.weaponId,
            );
      return { ok: false, session: failure ? rejected : base.session };
    }
    session = next;
  }
  return { ok: true, session };
}

/** The human composer supplies the primary target first. No groups means Hold Fire. */
export function applyInteractiveSessionVolley(
  base: VolleyBase,
  groups: readonly IVolleyGroup[],
): IGameSession {
  const attacker = base.session.currentState.units[base.attackerId];
  if (!attacker || isActivationComplete(attacker)) return base.session;
  const result = stageAttackGroups(base, groups);
  return result.ok
    ? lockAttack(result.session, base.attackerId)
    : result.session;
}
