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
  autocannonJamThreshold,
  getSelectedFiringMode,
  hasAmmoForValidShot,
  markWeaponFiredForHeat,
  markWeaponJammed,
  rateOfFireHits,
  resolveSpecialProjectileHit,
  shotsFiredThisAttack,
  singleShotWeapon,
} from './weaponAttackFiringModes';
import { bracketToPayloadRange } from './weaponAttackHelpers';
import { resolveWeaponHit } from './weaponAttackHitResolution';
import { consumeWeaponRounds } from './weaponAttackHitResolution.helpers';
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
    targetHex,
    targetId,
    targetPartialCover,
    weaponId,
    weaponsByUnit,
  } = options;
  const unitId = options.attackerId;
  let currentState = options.currentState;

  const attackerBefore = currentState.units[unitId];
  const targetBefore = currentState.units[targetId];

  if (!hasAmmoForValidShot(attackerBefore, baseWeapon, selectedMode)) {
    appendWeaponAttackInvalidEvent({
      events,
      gameId,
      turn: currentState.turn,
      attackerId: unitId,
      targetId,
      weaponId,
      reason: 'OutOfAmmo',
    });
    return currentState;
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

  // One attack roll covers every shot (UltraWeaponHandler.java:92-111).
  const attackRoll = d6Roller() + d6Roller();
  const shotWeapon = singleShotWeapon(baseWeapon, selectedMode);
  const shotsFired = shotsFiredThisAttack(
    attackerBefore,
    baseWeapon,
    selectedMode,
  );
  // The attack that jams the weapon still resolves: RACHandler.java:72-120
  // marks the jam and carries on with the hit.
  if (attackRoll <= autocannonJamThreshold(baseWeapon, shotsFired)) {
    currentState = markWeaponJammed(currentState, unitId, baseWeapon.id);
  }

  if (attackRoll < declaredAttack.toHitNumber) {
    return resolveWeaponAttackMiss({
      currentState,
      events,
      gameId,
      attackerId: unitId,
      targetId,
      weaponId,
      weapon: baseWeapon,
      shotHeat: shotWeapon.heat,
      shotsFired,
      ammoWeaponType,
      attackRoll,
      toHitNumber: declaredAttack.toHitNumber,
      firingArc,
    });
  }

  currentState = markWeaponFiredForHeat(
    currentState,
    unitId,
    baseWeapon.id,
    shotsFired,
  );
  const targetManifest =
    manifestsByUnit?.get(targetId) ?? targetBefore.criticalSlotManifest;
  const targetStateForAMS =
    targetManifest !== undefined &&
    targetManifest !== targetBefore.criticalSlotManifest
      ? { ...targetBefore, criticalSlotManifest: targetManifest }
      : targetBefore;
  const clusterContext = {
    ...missileShotContext(
      currentState,
      unitId,
      targetId,
      attackRoll,
      declaredAttack.toHitNumber,
    ),
    ammoBinId: findAvailableAmmoBin(
      attackerBefore.ammoState ?? {},
      ammoWeaponType,
    )?.binId,
    isIndirectFire:
      indirectFireResolution?.permitted === true &&
      indirectFireResolution.isIndirect,
    sandblasterSPA: hasSPA(attackerBefore.abilities ?? [], 'sandblaster'),
    designatedWeaponType: attackerBefore.designatedWeaponType,
    attackRange: distance,
    incomingAttackArc: firingArc,
    targetWeapons: weaponsByUnit?.get(targetId),
    targetAmmoState: targetBefore.ammoState,
    targetState: targetStateForAMS,
    unavailableAMSWeaponIds: targetBefore.weaponsFiredThisTurn,
    selectedAMSWeaponId,
    optionalRules,
  };
  const resolvedShot = resolveSpecialProjectileHit({
    baseWeapon,
    shotWeapon,
    selectedMode,
    d6Roller,
    clusterContext,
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

  const hits = rateOfFireHits({
    weapon: baseWeapon,
    shotsFired,
    d6Roller,
    clusterContext,
  });
  let landed = 0;
  // Each hit rolls its own location. Later hits stop once the target is gone.
  while (
    landed < hits &&
    !isInactiveWeaponPhaseUnit(currentState.units[unitId]) &&
    !isUnavailableWeaponAttackTarget(currentState.units[targetId])
  ) {
    currentState = resolveWeaponHit({
      currentState,
      events,
      gameId,
      unitId,
      targetId,
      weaponId,
      // The first hit reports the heat of the whole burst.
      weapon: {
        ...resolvedShot.weapon,
        heat: landed === 0 ? shotWeapon.heat * shotsFired : 0,
      },
      ammoWeaponType,
      projectileCount: shotsFired > 1 ? 1 : resolvedShot.projectileCount,
      attackRoll,
      toHitNumber: declaredAttack.toHitNumber,
      firingArc,
      partialCover: targetPartialCover,
      damageableCoverProvider: options.damageableCoverProvider,
      grid,
      hullDown: targetBefore.hullDown ?? false,
      d6Roller,
      optionalRules,
      getOrSeedManifest,
      manifestsByUnit,
      weaponsByUnit,
    });
    landed += 1;
  }

  // `resolveWeaponHit` spent one round per hit; spend the shots that missed.
  return consumeWeaponRounds(shotsFired - landed, {
    currentState,
    events,
    gameId,
    attackerId: unitId,
    weapon: baseWeapon,
    ammoWeaponType,
  });
}
