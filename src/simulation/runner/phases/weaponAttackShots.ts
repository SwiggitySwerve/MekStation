import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import {
  FiringArc,
  GameEventType,
  GamePhase,
  IGameEvent,
  IGameState,
  IHexGrid,
  RangeBracket,
} from '@/types/gameplay';
import { findAvailableAmmoBin } from '@/utils/gameplay/ammoTracking';
import { mergeHitGroupEvents } from '@/utils/gameplay/hitGroups';
import { missileShotContext } from '@/utils/gameplay/missileGuidance';
import { hasSPA } from '@/utils/gameplay/spaModifiers';

import type { IWeapon } from '../../ai/types';

import { createD6Roller, createGameEvent } from './utils';
import { applyAMSInterceptionResult } from './weaponAttackAMSResolution';
import {
  appendWeaponAttackInvalidEvent,
  isInactiveWeaponPhaseUnit,
  isUnavailableWeaponAttackTarget,
} from './weaponAttackContext';
import {
  getSelectedFiringMode,
  hasAmmoForValidShot,
  markWeaponFiredForHeat,
  markWeaponJammed,
  resolveSpecialProjectileHit,
  shouldJamOnNaturalTwo,
} from './weaponAttackFiringModes';
import { bracketToPayloadRange } from './weaponAttackHelpers';
import { resolveWeaponHit } from './weaponAttackHitResolution';
import { appendWeaponAttackIndirectFireEvents } from './weaponAttackIndirectFireEvents';
import { validateLineOfSightForAttack } from './weaponAttackLineOfSight';
import { resolveWeaponAttackMiss } from './weaponAttackMiss';
import { buildWeaponAttackModifierPayload } from './weaponAttackModifierPayload';

export function runWeaponAttackShots(options: {
  readonly currentState: IGameState;
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly attackerId: string;
  readonly targetId: string;
  readonly weaponId: string;
  readonly selectedShotWeapons: readonly IWeapon[];
  readonly baseWeapon: IWeapon;
  readonly selectedMode: ReturnType<typeof getSelectedFiringMode>;
  readonly d6Roller: ReturnType<typeof createD6Roller>;
  readonly indirectFireResolution: ReturnType<
    typeof validateLineOfSightForAttack
  >['indirectFireResolution'];
  readonly targetHex: IGameState['units'][string]['position'];
  readonly indirectFirePenalty: number;
  readonly ammoWeaponType: string;
  readonly declaredAttack: ReturnType<typeof buildWeaponAttackModifierPayload>;
  readonly declaredWeaponModes?: Record<string, string>;
  readonly declaredSelectedAMSWeaponIds?: Record<string, string>;
  readonly rangeBracket: RangeBracket;
  readonly firingArc: FiringArc;
  readonly targetPartialCover: boolean;
  readonly damageableCoverProvider: ReturnType<
    typeof validateLineOfSightForAttack
  >['losResult'] extends infer T
    ? T extends { damageableCoverProviders: readonly (infer P)[] }
      ? P | undefined
      : undefined
    : undefined;
  readonly grid: IHexGrid | undefined;
  readonly optionalRules: readonly string[] | undefined;
  readonly getOrSeedManifest: (id: string) => CriticalSlotManifest;
  readonly manifestsByUnit: Map<string, CriticalSlotManifest> | undefined;
  readonly weaponsByUnit: ReadonlyMap<string, readonly IWeapon[]> | undefined;
  readonly selectedAMSWeaponId: string | undefined;
  readonly distance: number;
}): IGameState {
  const {
    ammoWeaponType,
    baseWeapon,
    d6Roller,
    declaredAttack,
    declaredSelectedAMSWeaponIds,
    declaredWeaponModes,
    distance,
    events,
    firingArc,
    gameId,
    getOrSeedManifest,
    grid,
    indirectFirePenalty,
    indirectFireResolution,
    manifestsByUnit,
    optionalRules,
    rangeBracket,
    selectedAMSWeaponId,
    selectedMode,
    selectedShotWeapons,
    targetHex,
    targetId,
    targetPartialCover,
    weaponId,
    weaponsByUnit,
  } = options;
  const unitId = options.attackerId;
  let currentState = options.currentState;

  for (const shotWeapon of selectedShotWeapons) {
    const attackerBeforeShot = currentState.units[unitId];
    const targetBeforeShot = currentState.units[targetId];
    if (isInactiveWeaponPhaseUnit(attackerBeforeShot)) {
      break;
    }
    if (isUnavailableWeaponAttackTarget(targetBeforeShot)) {
      break;
    }

    if (!hasAmmoForValidShot(attackerBeforeShot, baseWeapon, selectedMode)) {
      appendWeaponAttackInvalidEvent({
        events,
        gameId,
        turn: currentState.turn,
        attackerId: unitId,
        targetId,
        weaponId,
        reason: 'OutOfAmmo',
      });
      break;
    }

    events.push(
      createGameEvent(
        gameId,
        events.length,
        GameEventType.AttackDeclared,
        currentState.turn,
        GamePhase.WeaponAttack,
        {
          attackerId: unitId,
          targetId,
          weapons: [weaponId],
          ...(declaredWeaponModes ? { weaponModes: declaredWeaponModes } : {}),
          ...(declaredSelectedAMSWeaponIds
            ? { selectedAMSWeaponIds: declaredSelectedAMSWeaponIds }
            : {}),
          toHitNumber: declaredAttack.toHitNumber,
          modifiers: declaredAttack.modifiers,
          range: bracketToPayloadRange(rangeBracket),
          firingArc,
        },
        unitId,
      ),
    );

    appendWeaponAttackIndirectFireEvents({
      events,
      gameId,
      turn: currentState.turn,
      attackerId: unitId,
      weaponId,
      targetHex,
      toHitPenalty: indirectFirePenalty,
      indirectFireResolution,
    });

    const attackRoll = d6Roller() + d6Roller();
    const jammedOnNaturalTwo =
      attackRoll === 2 && shouldJamOnNaturalTwo(baseWeapon, selectedMode);
    if (jammedOnNaturalTwo) {
      currentState = markWeaponJammed(currentState, unitId, baseWeapon.id);
    }
    const hit = !jammedOnNaturalTwo && attackRoll >= declaredAttack.toHitNumber;

    if (!hit) {
      currentState = resolveWeaponAttackMiss({
        currentState,
        events,
        gameId,
        attackerId: unitId,
        targetId,
        weaponId,
        weapon: baseWeapon,
        shotHeat: shotWeapon.heat,
        ammoWeaponType,
        attackRoll,
        toHitNumber: declaredAttack.toHitNumber,
        firingArc,
      });
      continue;
    }

    currentState = markWeaponFiredForHeat(currentState, unitId, baseWeapon.id);
    const targetManifest =
      manifestsByUnit?.get(targetId) ?? targetBeforeShot.criticalSlotManifest;
    const targetStateForAMS =
      targetManifest !== undefined &&
      targetManifest !== targetBeforeShot.criticalSlotManifest
        ? { ...targetBeforeShot, criticalSlotManifest: targetManifest }
        : targetBeforeShot;
    const resolvedShot = resolveSpecialProjectileHit({
      baseWeapon,
      shotWeapon,
      selectedMode,
      d6Roller,
      clusterContext: {
        ...missileShotContext(
          currentState,
          unitId,
          targetId,
          attackRoll,
          declaredAttack.toHitNumber,
        ),
        ammoBinId: findAvailableAmmoBin(
          attackerBeforeShot.ammoState ?? {},
          ammoWeaponType,
          baseWeapon.id,
        )?.binId,
        isIndirectFire:
          indirectFireResolution?.permitted === true &&
          indirectFireResolution.isIndirect,
        sandblasterSPA: hasSPA(
          attackerBeforeShot.abilities ?? [],
          'sandblaster',
        ),
        designatedWeaponType: attackerBeforeShot.designatedWeaponType,
        attackRange: distance,
        incomingAttackArc: firingArc,
        targetWeapons: weaponsByUnit?.get(targetId),
        targetAmmoState: targetBeforeShot.ammoState,
        targetState: targetStateForAMS,
        unavailableAMSWeaponIds: targetBeforeShot.weaponsFiredThisTurn,
        selectedAMSWeaponId,
        optionalRules,
      },
    });

    currentState = applyAMSInterceptionResult({
      currentState,
      events,
      gameId,
      attackerId: unitId,
      targetId,
      incomingWeaponId: weaponId,
      interception: resolvedShot.amsInterception,
      defenderManifest: targetManifest,
    });

    const { damageGroups = [resolvedShot.weapon.damage] } = resolvedShot;
    const firstEvent = events.length;
    for (const [index, damage] of damageGroups.entries()) {
      const isFirstGroup = index === 0;
      if (!isFirstGroup && currentState.units[targetId].destroyed) break;
      currentState = resolveWeaponHit({
        currentState,
        events,
        gameId,
        unitId,
        targetId,
        weaponId,
        weapon: {
          ...resolvedShot.weapon,
          damage,
          ...(isFirstGroup ? {} : { heat: 0 }),
        },
        ammoWeaponType,
        ammoSpent: !isFirstGroup,
        projectileCount: resolvedShot.projectileCount,
        attackRoll,
        toHitNumber: declaredAttack.toHitNumber,
        firingArc,
        partialCover: targetPartialCover,
        damageableCoverProvider: options.damageableCoverProvider,
        grid,
        hullDown: targetBeforeShot.hullDown ?? false,
        d6Roller,
        optionalRules,
        getOrSeedManifest,
        manifestsByUnit,
        weaponsByUnit,
      });
    }
    if (damageGroups.length > 1) {
      const shotEvents = mergeHitGroupEvents(events.splice(firstEvent));
      for (const { gameId: id, ...event } of shotEvents)
        events.push(createGameEvent({ gameId: id, ...event }));
    }
  }

  return currentState;
}
