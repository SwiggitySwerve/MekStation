import type {
  IGameEvent,
  IGameState,
  IHexGrid,
  CombatLocation,
} from '@/types/gameplay';
import type { ILOSDamageableCoverProvider } from '@/utils/gameplay/lineOfSight';

import {
  designatorMarkerPayload,
  isINarcBeaconWeapon,
  isINarcExplosiveAmmoWeaponType,
  isNarcBeaconWeapon,
  isTagDesignatorWeapon,
  podAttachLocation,
} from '@/utils/gameplay/designatorMarkers';
import { applyDesignatorMarkerApplied } from '@/utils/gameplay/gameState/statusReplay';
import { isLegLocation } from '@/utils/gameplay/legLocations';
import { resolveLowProfileGlancingHit } from '@/utils/gameplay/quirkModifiers';
import { entryAt } from '@/utils/indexed';

import type { IWeapon } from '../../ai/types';

import { appendAttackResolvedEvent } from './utils';
import { applyDamageableCoverProviderHit } from './weaponAttackDamageableCover';
import { emitDesignatorMarkerApplied } from './weaponAttackDesignatorMarkers';
import {
  consumeWeaponAmmo,
  emitCoveredLegMiss,
} from './weaponAttackHitResolution.helpers';

type WeaponHitFiringArc = 'front' | 'left' | 'right' | 'rear';

interface IWeaponHitCommonOptions {
  currentState: IGameState;
  events: IGameEvent[];
  gameId: string;
  unitId: string;
  targetId: string;
  weaponId: string;
  weapon: IWeapon;
  ammoWeaponType?: string;
  ammoSpent?: boolean;
  projectileCount?: number;
  attackRoll: number;
  toHitNumber: number;
  firingArc: WeaponHitFiringArc;
}

interface IResolveWeaponHitEarlyOptions extends IWeaponHitCommonOptions {
  location: CombatLocation;
  partialCover: boolean;
  onlyLegs?: boolean;
  damageableCoverProvider?: ILOSDamageableCoverProvider;
  grid?: IHexGrid;
  d6Roller: () => number;
  optionalRules?: readonly string[];
}

interface WeaponHitEarlyResolution {
  readonly resolved: boolean;
  readonly currentState: IGameState;
  readonly isINarcExplosiveAmmo: boolean;
}

export function resolveZeroProjectileWeaponHit(
  options: IWeaponHitCommonOptions,
): IGameState {
  const {
    attackRoll,
    ammoWeaponType,
    currentState,
    events,
    firingArc,
    gameId,
    projectileCount,
    targetId,
    toHitNumber,
    unitId,
    weapon,
    weaponId,
  } = options;

  appendAttackResolvedEvent({
    events,
    gameId,
    turn: currentState.turn,
    payload: {
      attackerId: unitId,
      targetId,
      weaponId,
      roll: attackRoll,
      toHitNumber,
      hit: false,
      damage: 0,
      heat: weapon.heat,
      projectileCount,
      attackerArc: firingArc,
    },
    actorId: unitId,
  });

  return consumeWeaponAmmo({
    currentState,
    events,
    gameId,
    attackerId: unitId,
    weapon,
    ammoWeaponType,
  });
}

export function resolveWeaponHitEarlyReturn(
  options: IResolveWeaponHitEarlyOptions,
): WeaponHitEarlyResolution {
  const isINarcExplosiveAmmo = isINarcExplosiveAmmoWeaponType(
    options.ammoWeaponType,
  );

  const partialCoverResult = resolveCoveredHit(options);
  if (partialCoverResult !== undefined) {
    return {
      resolved: true,
      currentState: partialCoverResult,
      isINarcExplosiveAmmo,
    };
  }

  const markerResult = resolveDesignatorMarkerHit(
    options,
    isINarcExplosiveAmmo,
  );
  if (markerResult !== undefined) {
    return {
      resolved: true,
      currentState: markerResult,
      isINarcExplosiveAmmo,
    };
  }

  return {
    resolved: false,
    currentState: options.currentState,
    isINarcExplosiveAmmo,
  };
}

function resolveCoveredHit(
  options: IResolveWeaponHitEarlyOptions,
): IGameState | undefined {
  const target = entryAt(options.currentState.units, options.targetId);
  const legs = isLegLocation(options.location, target);
  const covered = options.onlyLegs ? !legs : options.partialCover && legs;
  if (!covered) return undefined;

  emitCoveredLegMiss({
    events: options.events,
    gameId: options.gameId,
    turn: options.currentState.turn,
    attackerId: options.unitId,
    targetId: options.targetId,
    weaponId: options.weaponId,
    weapon: options.weapon,
    projectileCount: options.projectileCount,
    attackRoll: options.attackRoll,
    toHitNumber: options.toHitNumber,
    firingArc: options.firingArc,
  });

  const coverHitState = applyDamageableCoverProviderHit({
    currentState: options.currentState,
    events: options.events,
    gameId: options.gameId,
    attackerId: options.unitId,
    // Water takes no damage.
    provider: options.onlyLegs ? undefined : options.damageableCoverProvider,
    grid: options.grid,
    d6Roller: options.d6Roller,
    damage: resolveLowProfileGlancingHit({
      targetQuirks: options.currentState.units[options.targetId]?.unitQuirks,
      attackRoll: options.attackRoll,
      toHitNumber: options.toHitNumber,
      damage: options.weapon.damage,
      projectileResolved: options.projectileCount !== undefined,
    }).damage,
  });

  return consumeWeaponAmmo({
    currentState: coverHitState,
    events: options.events,
    gameId: options.gameId,
    attackerId: options.unitId,
    weapon: options.weapon,
    ammoWeaponType: options.ammoWeaponType,
    ammoSpent: options.ammoSpent,
  });
}

/** A TAG, Narc or iNarc hit marks its target and does no damage. */
function resolveDesignatorMarkerHit(
  options: IResolveWeaponHitEarlyOptions,
  isINarcExplosiveAmmo: boolean,
): IGameState | undefined {
  const { weapon, targetId } = options;
  const beacon =
    (isINarcBeaconWeapon(weapon) && !isINarcExplosiveAmmo) ||
    isNarcBeaconWeapon(weapon) ||
    isTagDesignatorWeapon(weapon);
  if (!beacon) return undefined;
  const payload = designatorMarkerPayload({
    attackerId: options.unitId,
    targetId,
    weapon: { id: options.weaponId, name: weapon.name },
    ammo: options.ammoWeaponType,
    teamId: options.currentState.units[options.unitId]?.side,
    location: podAttachLocation(
      entryAt(options.currentState.units, targetId).destroyedLocations,
      options.location,
    ),
    turn: options.currentState.turn,
  });

  emitMarkerHit(options, options.currentState);
  if (!payload) return consumeHitAmmo(options, options.currentState);
  emitDesignatorMarkerApplied({
    events: options.events,
    gameId: options.gameId,
    payload,
  });
  return consumeHitAmmo(
    options,
    applyDesignatorMarkerApplied(options.currentState, payload),
  );
}

function emitMarkerHit(
  options: IResolveWeaponHitEarlyOptions,
  currentState: IGameState,
): void {
  appendAttackResolvedEvent({
    events: options.events,
    gameId: options.gameId,
    turn: currentState.turn,
    payload: {
      attackerId: options.unitId,
      targetId: options.targetId,
      weaponId: options.weaponId,
      roll: options.attackRoll,
      toHitNumber: options.toHitNumber,
      hit: true,
      location: options.location,
      damage: 0,
      heat: options.weapon.heat,
      ...(options.projectileCount !== undefined
        ? { projectileCount: options.projectileCount }
        : {}),
      attackerArc: options.firingArc,
    },
    actorId: options.unitId,
  });
}

function consumeHitAmmo(
  options: IResolveWeaponHitEarlyOptions,
  currentState: IGameState,
): IGameState {
  return consumeWeaponAmmo({
    currentState,
    events: options.events,
    gameId: options.gameId,
    attackerId: options.unitId,
    weapon: options.weapon,
    ammoWeaponType: options.ammoWeaponType,
    ammoSpent: options.ammoSpent,
  });
}
