/**
 * Shared pure live attack legality owner (A1, A2, A5, A6e).
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - Attacker operability: `ComputeToHitIsImpossible.java:267-269`,
 *   `Entity.java:2296-2303`, `Mounted.java:1449-1453`.
 * - Jammed / destroyed / location-destroyed / already-fired mounts:
 *   `ComputeToHitIsImpossible.java:1983-1992`,
 *   `Mounted.java:763-771,836-849,1438-1446`, `Entity.java:13871-13943`.
 * - Per-weapon indirect fire LOS gate: `ComputeToHit.java:169,412-477`,
 *   `ComputeToHitIsImpossible.java:532-535`.
 */

import type { IWeapon } from '@/simulation/ai/types';
import type { IWeaponAttack } from '@/types/gameplay/CombatInterfaces';
import type { CombatLocation } from '@/types/gameplay/CombatLocationTypes';
import type {
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
  IWeaponAttackData,
} from '@/types/gameplay/GameSessionAttackEvents';
import type { IHexAttackDeclaredPayload } from '@/types/gameplay/GameSessionHexAttackEvents';
import type {
  IGameSession,
  IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import type {
  IndirectFireBasis,
  WeaponFireMode,
} from '@/types/gameplay/IndirectFireInterfaces';

import { getFrontCombatLocation } from '@/types/gameplay/CombatLocationHelpers';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';

import { flightAttackBlockedReason } from './aerospace/flightAttack';
import { groundToAirIndirectWeaponBlockedReason } from './aerospace/groundToAir';
import { isStrafing } from './aerospace/strafing';
import { fireTargetsThisTurn, isSecondaryTarget } from './attackTargets';
import { microBombTargetBlockedReason } from './battlearmor/microBombs';
import { popUpMineTargetBlockedReason } from './battlearmor/popUpMines';
import { swarmHostId } from './battlearmor/swarm';
import {
  chainWhipArm,
  chainWhipPartnerId,
  chainWhipTargetBlockedReason,
} from './chainWhipHold';
import { primaryTargetLimit } from './crewSeats';
import {
  buildEffectiveRosterForWeapon,
  buildLegacyWeaponLegalityMatchSets,
  getManifestWeaponCriticalStatus,
  hasExactDestroyedEntry,
  resolveLiveWeaponLegalityRoster,
  type ILegacyWeaponLegalityMatchSets,
  type IWeaponIdentityCandidate,
} from './criticalWeaponIdentity';
import { demolitionBlockedReason } from './demolitionState';
import { tagTargetBlockedReason } from './designatorMarkers';
import { stealthSecondaryTargetBlockedReason } from './electronicWarfare/fromUnits';
import { coordToKey } from './hexMath';
import { normalizeWeaponMountLocation } from './hullDownRestrictions';
import {
  indirectWithDirectLosBlockedReason,
  isIndirectFireCapable,
  isMortar,
  needsIndirectAskedFor,
} from './indirectFire';
import { mineLayingBlockedReason } from './minefields/mineDispensers';
import { clearingTakesAttacks } from './movement/jamClearingMove';
import { nativeDamageTargetBlockedReason } from './nativeDamageTarget';
import { sensorsDestroyedReason } from './sensorDamage';
import { isRearMountedWeapon, raisedShieldsCovering } from './shields';
import { getUnitLifecycle, getUnitOperability } from './unitOperability';

type AttackerInoperableReason =
  | 'destroyed'
  | 'retreated'
  | 'ejected'
  | 'pilot_unconscious'
  | 'shutdown'
  | 'clearing_jam'
  | 'came_off_host'
  | 'laying_mines';

interface IAttackerOperabilityCheck {
  readonly canAttack: boolean;
  readonly inoperableReason?: AttackerInoperableReason;
  readonly details?: string;
}

interface ITargetOnFieldCheck {
  readonly onField: boolean;
  readonly details?: string;
}

export type LiveWeaponLegalityUnitState = Partial<
  Pick<
    IUnitGameState,
    | 'combatState'
    | 'componentDamage'
    | 'coreFlamers'
    | 'destroyedLocations'
    | 'destroyedEquipment'
    | 'jammedWeapons'
    | 'ppcCapacitors'
    | 'weaponLocationById'
    | 'criticalSlotManifest'
    | 'ammoState'
    | 'destroyedArtemisFcs'
    | 'shieldModes'
    | 'shutdown'
    | 'pilotConscious'
    | 'grappledUnitId'
    | 'grappleSide'
    | 'isChainWhipGrappled'
  >
>;

export interface ILiveWeaponLegalityOptions {
  /**
   * Sibling weapon roster on this unit, used to budget legacy name-only
   * `weaponsDestroyed` / `destroyedEquipment` entries without losing healthy
   * siblings. When omitted, falls back to any weapon IDs bound in
   * `unit.criticalSlotManifest`.
   */
  readonly roster?: readonly ILiveWeaponCandidate[];
}

export interface ILiveWeaponCandidate extends IWeaponIdentityCandidate {
  /** The guns a machine gun array fires (`linkMachineGunArrays`). */
  readonly linkedGunIds?: readonly string[];
  readonly destroyed?: boolean;
}

type LiveWeaponInoperableCause =
  | 'static_destroyed'
  | 'critical_destroyed'
  | 'equipment_destroyed'
  | 'location_destroyed'
  | 'jammed'
  | 'capacitor_charging'
  | 'shield_raised'
  | 'chain_whip_grapple'
  | 'no_working_guns'
  | 'linked_to_array';

export type LiveWeaponLegalityResult =
  | { readonly legal: true }
  | {
      readonly legal: false;
      readonly reason: Extract<
        IAttackInvalidPayload['reason'],
        'WeaponDestroyed' | 'WeaponJammed' | 'InvalidTarget'
      >;
      readonly cause: LiveWeaponInoperableCause;
      readonly weaponId: string;
      readonly location?: string;
      readonly details: string;
    };

interface IAttackLiveLegalityFailure {
  readonly reason: IAttackInvalidPayload['reason'];
  readonly details: string;
  readonly weaponId?: string;
}

const REAR_TORSO_SHORTHAND: Readonly<Record<string, string>> = {
  ctr: 'center_torso',
  ltr: 'left_torso',
  rtr: 'right_torso',
};

export function canonicalWeaponMountLocation(
  location: string | null | undefined,
): string | undefined {
  const normalized = normalizeWeaponMountLocation(location);
  if (!normalized) return undefined;
  const expanded = REAR_TORSO_SHORTHAND[normalized] ?? normalized;
  return getFrontCombatLocation(expanded as CombatLocation);
}

export function checkAttackerOperability(
  attackerId: string,
  attacker: IUnitGameState,
): IAttackerOperabilityCheck {
  if (getUnitOperability(attacker).canAct) {
    if (mineLayingBlockedReason(attacker))
      return {
        canAttack: false,
        inoperableReason: 'laying_mines',
        details: `Attacker '${attackerId}' laid mines this turn and cannot declare attacks`,
      };
    if (!clearingTakesAttacks(attacker)) return { canAttack: true };
    return {
      canAttack: false,
      inoperableReason: 'clearing_jam',
      details: `Attacker '${attackerId}' is clearing a jam and cannot declare attacks`,
    };
  }
  const lifecycle = getUnitLifecycle(attacker);
  const [inoperableReason, phrase]: readonly [
    AttackerInoperableReason,
    string,
  ] =
    lifecycle.standing.kind === 'exited'
      ? lifecycle.standing.reason === 'ejected'
        ? ['ejected', 'has ejected']
        : ['retreated', 'has retreated']
      : lifecycle.standing.kind === 'destroyed'
        ? ['destroyed', 'is destroyed']
        : !lifecycle.crewConscious
          ? ['pilot_unconscious', 'has an unconscious pilot']
          : lifecycle.shutdown
            ? ['shutdown', 'is shut down']
            : ['came_off_host', 'came off its host this turn'];
  return {
    canAttack: false,
    inoperableReason,
    details: `Attacker '${attackerId}' ${phrase} and cannot declare attacks`,
  };
}

export function checkTargetOnField(
  targetId: string,
  target: IUnitGameState | undefined,
): ITargetOnFieldCheck {
  if (target && getUnitOperability(target).onField) return { onField: true };
  const standing = target ? getUnitLifecycle(target).standing : undefined;
  const details =
    standing?.kind === 'exited'
      ? `Target ${targetId} has ${standing.reason}`
      : `Target ${targetId} is not a live unit`;
  return { onField: false, details };
}

export function isWeaponLocationDestroyed(
  weapon: ILiveWeaponCandidate,
  unit: LiveWeaponLegalityUnitState | undefined,
): string | undefined {
  const destroyedLocations = unit?.destroyedLocations;
  if (!destroyedLocations?.length) return undefined;
  const destroyedSet = new Set(
    destroyedLocations
      .map(canonicalWeaponMountLocation)
      .filter((loc): loc is string => loc !== undefined),
  );
  if (destroyedSet.size === 0) return undefined;
  const weaponId = weapon.weaponId ?? weapon.id;
  const manifestLocations =
    weaponId !== undefined
      ? getManifestWeaponCriticalStatus(
          weaponId,
          unit?.criticalSlotManifest,
          canonicalWeaponMountLocation,
        ).locations
      : [];
  for (const raw of [
    weapon.location,
    weapon.vehicleMountLocation,
    weaponId !== undefined ? unit?.weaponLocationById?.[weaponId] : undefined,
    ...manifestLocations,
  ]) {
    const canonical = canonicalWeaponMountLocation(raw);
    if (canonical && destroyedSet.has(canonical)) return canonical;
  }
  return undefined;
}

export function isLiveWeaponJammed(
  unit: LiveWeaponLegalityUnitState | undefined,
  weaponId: string,
): boolean {
  return unit?.jammedWeapons?.includes(weaponId) === true;
}

const FAILURE_REASONS: Partial<
  Record<
    LiveWeaponInoperableCause,
    Extract<LiveWeaponLegalityResult, { readonly legal: false }>['reason']
  >
> = {
  jammed: 'WeaponJammed',
  linked_to_array: 'InvalidTarget',
  capacitor_charging: 'InvalidTarget',
  shield_raised: 'InvalidTarget',
  chain_whip_grapple: 'InvalidTarget',
};

function weaponFailure(
  cause: LiveWeaponInoperableCause,
  weaponId: string,
  details: string,
  location?: string,
): Extract<LiveWeaponLegalityResult, { readonly legal: false }> {
  return {
    legal: false,
    reason: FAILURE_REASONS[cause] ?? 'WeaponDestroyed',
    cause,
    weaponId,
    ...(location !== undefined ? { location } : {}),
    details,
  };
}

function legacyMatchSetsForUnit(
  unit: LiveWeaponLegalityUnitState,
  roster: readonly ILiveWeaponCandidate[],
): ILegacyWeaponLegalityMatchSets {
  return buildLegacyWeaponLegalityMatchSets({
    weaponsDestroyed: unit.componentDamage?.weaponsDestroyed,
    destroyedEquipment: unit.destroyedEquipment,
    manifest: unit.criticalSlotManifest,
    destroyedLocations: unit.destroyedLocations,
    weaponLocationById: unit.weaponLocationById,
    roster,
    canonicalizeLocation: canonicalWeaponMountLocation,
  });
}

/** ComputeToHitIsImpossible.java:259-263. */
function behindRaisedShield(
  weapon: ILiveWeaponCandidate,
  unit: LiveWeaponLegalityUnitState,
  id: string,
): boolean {
  if (!unit.shieldModes) return false;
  const stored = weapon.location ?? unit.weaponLocationById?.[id];
  const location = canonicalWeaponMountLocation(stored);
  if (!location) return false;
  const rear = isRearMountedWeapon(unit, id);
  return raisedShieldsCovering(unit, location, rear).length > 0;
}

/**
 * In a chain whip grip no rear weapon fires, nor one in the gripped arm
 * (ComputeToHitIsImpossible.java:285-301).
 */
function behindChainWhip(
  weapon: ILiveWeaponCandidate,
  unit: LiveWeaponLegalityUnitState,
  id: string,
): boolean {
  if (chainWhipPartnerId(unit) === undefined) return false;
  if (isRearMountedWeapon(unit, id)) return true;
  const stored = weapon.location ?? unit.weaponLocationById?.[id];
  return canonicalWeaponMountLocation(stored) === `${chainWhipArm(unit)}_arm`;
}

function evaluateSingleWeaponLegality(
  weapon: ILiveWeaponCandidate,
  unit: LiveWeaponLegalityUnitState | undefined,
  legacyContext: ILegacyWeaponLegalityMatchSets | undefined,
): LiveWeaponLegalityResult {
  const id = weapon.weaponId ?? weapon.id ?? '';
  if (weapon.destroyed === true) {
    return weaponFailure('static_destroyed', id, `Weapon '${id}' is destroyed`);
  }
  if (!unit) return { legal: true };

  if (
    hasExactDestroyedEntry(unit.componentDamage?.weaponsDestroyed, id) ||
    getManifestWeaponCriticalStatus(id, unit.criticalSlotManifest).destroyed ||
    legacyContext?.criticalLegacyIds.has(id) === true
  ) {
    return weaponFailure(
      'critical_destroyed',
      id,
      `Weapon '${id}' is destroyed by critical damage`,
    );
  }
  if (
    hasExactDestroyedEntry(unit.destroyedEquipment, id) ||
    legacyContext?.equipmentLegacyIds.has(id) === true
  ) {
    return weaponFailure(
      'equipment_destroyed',
      id,
      `Weapon '${id}' is destroyed`,
    );
  }
  const destroyedLocation = isWeaponLocationDestroyed(weapon, unit);
  if (destroyedLocation !== undefined) {
    return weaponFailure(
      'location_destroyed',
      id,
      `Weapon '${id}' is mounted in destroyed location '${destroyedLocation}'`,
      destroyedLocation,
    );
  }
  if (isLiveWeaponJammed(unit, id)) {
    return weaponFailure(
      'jammed',
      id,
      `Weapon '${id}' is jammed and cannot fire`,
    );
  }
  // ComputeToHitIsImpossible.java:1842.
  if (unit.ppcCapacitors?.[id] === 'charging') {
    return weaponFailure(
      'capacitor_charging',
      id,
      `Weapon '${id}' is charging its capacitor and cannot fire`,
    );
  }
  if (behindRaisedShield(weapon, unit, id)) {
    return weaponFailure(
      'shield_raised',
      id,
      `Weapon '${id}' is behind a raised shield and cannot fire`,
    );
  }
  if (behindChainWhip(weapon, unit, id)) {
    return weaponFailure(
      'chain_whip_grapple',
      id,
      `Weapon '${id}' cannot fire in a chain whip grip`,
    );
  }
  return { legal: true };
}

/**
 * A weapon's own state, then its machine gun array: a linked gun cannot fire
 * alone while the array works, and an array needs a working gun (MegaMek
 * 48fcb2f64 ComputeToHitIsImpossible.java:1799-1818).
 */
function evaluateWeaponInRoster(
  weapon: ILiveWeaponCandidate,
  unit: LiveWeaponLegalityUnitState | undefined,
  legacyContext: ILegacyWeaponLegalityMatchSets | undefined,
  roster: readonly ILiveWeaponCandidate[],
): LiveWeaponLegalityResult {
  const own = evaluateSingleWeaponLegality(weapon, unit, legacyContext);
  if (!own.legal) return own;
  const id = weapon.weaponId ?? weapon.id ?? '';
  const works = (mount: ILiveWeaponCandidate) =>
    evaluateSingleWeaponLegality(mount, unit, legacyContext).legal;
  if (roster.some((mount) => mount.linkedGunIds?.includes(id) && works(mount)))
    return weaponFailure(
      'linked_to_array',
      id,
      `Weapon '${id}' fires with its machine gun array`,
    );
  const guns = roster.filter((mount) =>
    weapon.linkedGunIds?.includes(mount.weaponId ?? mount.id ?? ''),
  );
  return guns.length > 0 && !guns.some(works)
    ? weaponFailure(
        'no_working_guns',
        id,
        `Machine gun array '${id}' has no working machine guns`,
      )
    : { legal: true };
}

export function getLiveWeaponLegality(
  weapon: ILiveWeaponCandidate,
  unit?: LiveWeaponLegalityUnitState,
  options?: ILiveWeaponLegalityOptions,
): LiveWeaponLegalityResult {
  if (!unit)
    return evaluateWeaponInRoster(
      weapon,
      unit,
      undefined,
      options?.roster ?? [],
    );

  const roster = buildEffectiveRosterForWeapon(
    weapon,
    unit.criticalSlotManifest,
    options?.roster,
  );
  return evaluateWeaponInRoster(
    weapon,
    unit,
    legacyMatchSetsForUnit(unit, roster),
    options?.roster ?? [],
  );
}

function batchLegacyMatchSets(
  unit: LiveWeaponLegalityUnitState,
  candidates: readonly ILiveWeaponCandidate[],
  options?: ILiveWeaponLegalityOptions,
): ILegacyWeaponLegalityMatchSets {
  const roster = options?.roster?.length ? options.roster : candidates;
  return legacyMatchSetsForUnit(
    unit,
    resolveLiveWeaponLegalityRoster(roster, unit.criticalSlotManifest) ??
      candidates,
  );
}

export function applyLiveWeaponLegalityToWeapons(
  unit: LiveWeaponLegalityUnitState | undefined,
  weapons: readonly IWeapon[],
  options?: ILiveWeaponLegalityOptions,
): readonly IWeapon[] {
  if (!unit || weapons.length === 0) return weapons;
  const legacyContext = batchLegacyMatchSets(unit, weapons, options);
  let changed = false;
  const projected = weapons.map((weapon) => {
    if (
      weapon.destroyed ||
      evaluateWeaponInRoster(
        weapon,
        unit,
        legacyContext,
        options?.roster ?? weapons,
      ).legal
    ) {
      return weapon;
    }
    changed = true;
    return { ...weapon, destroyed: true };
  });
  return changed ? projected : weapons;
}

export function filterLiveLegalWeaponAttacks<T extends ILiveWeaponCandidate>(
  weaponAttacks: readonly T[],
  unit?: LiveWeaponLegalityUnitState,
  options?: ILiveWeaponLegalityOptions,
): T[] {
  if (!unit) return [...weaponAttacks];
  const legacyContext = batchLegacyMatchSets(unit, weaponAttacks, options);
  return weaponAttacks.filter(
    (w) => evaluateSingleWeaponLegality(w, unit, legacyContext).legal,
  );
}

export function findDuplicateWeaponIds(weaponIds: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const weaponId of weaponIds) {
    if (seen.has(weaponId)) duplicates.add(weaponId);
    else seen.add(weaponId);
  }
  return [...duplicates];
}

/**
 * What the unit has declared to shoot at this turn, in order. A hex counts as
 * a target like a unit; its coordinates stand for the target's id.
 */
export function* declaredAttacksForTurn(
  session: Pick<IGameSession, 'events' | 'currentState'>,
  attackerId: string,
): Generator<
  Pick<IAttackDeclaredPayload, 'targetId' | 'weapons' | 'weaponAttacks'>
> {
  const currentTurn = session.currentState.turn;
  for (const event of session.events) {
    if (event.turn !== currentTurn) continue;
    if (event.type === GameEventType.HexAttackDeclared) {
      const shots = event.payload as IHexAttackDeclaredPayload;
      if (shots.attackerId !== attackerId) continue;
      const { weaponAttacks } = shots;
      yield {
        targetId: coordToKey(shots.hex),
        weapons: weaponAttacks.map(({ weaponId }) => weaponId),
        weaponAttacks,
      };
      continue;
    }
    if (event.type !== GameEventType.AttackDeclared) continue;
    const payload = event.payload as IAttackDeclaredPayload;
    if (payload.attackerId !== attackerId) continue;
    yield payload;
  }
}

/** Artillery that lands on a later turn is fired apart from the turn's other fire. */
export function landsLater({
  weaponAttacks,
}: {
  readonly weaponAttacks?: readonly IWeaponAttackData[];
}): boolean {
  return !!weaponAttacks?.some(({ landsTurn }) => landsTurn !== undefined);
}

/** Every weapon the unit has declared this turn, in order. */
export function declaredWeaponIdsForTurn(
  session: Pick<IGameSession, 'events' | 'currentState'>,
  attackerId: string,
): readonly string[] {
  return [...declaredAttacksForTurn(session, attackerId)].flatMap(
    ({ weapons }) => weapons,
  );
}

export function findAlreadyDeclaredWeaponIdsForTurn(
  session: Pick<IGameSession, 'events' | 'currentState'>,
  attackerId: string,
  weaponIds: readonly string[],
): string[] {
  if (weaponIds.length === 0) return [];
  const declaredThisTurn = new Set(
    declaredWeaponIdsForTurn(session, attackerId),
  );
  if (declaredThisTurn.size === 0) return [];
  return [...new Set(weaponIds.filter((id) => declaredThisTurn.has(id)))];
}

function invalidTargetFailure(
  details: string,
  weaponId?: string,
): IAttackLiveLegalityFailure {
  return { reason: 'InvalidTarget', details, weaponId };
}

export function evaluateAttackDeclaration(input: {
  readonly volleyTargetIds?: readonly string[];
  readonly session: Pick<IGameSession, 'events' | 'currentState'>;
  readonly attackerId: string;
  readonly targetId: string;
  readonly weaponIds: readonly string[];
  readonly attackerUnit: IUnitGameState;
  readonly targetUnit?: IUnitGameState;
}): IAttackLiveLegalityFailure | undefined {
  const operability = checkAttackerOperability(
    input.attackerId,
    input.attackerUnit,
  );
  if (!operability.canAttack) {
    return invalidTargetFailure(operability.details!, input.weaponIds[0]);
  }
  if (swarmHostId(input.attackerUnit) !== undefined) {
    return invalidTargetFailure(
      'A swarming squad attacks only the unit it is swarming',
      input.weaponIds[0],
    );
  }
  const blind =
    demolitionBlockedReason(input.attackerUnit) ??
    sensorsDestroyedReason(input.attackerUnit);
  if (blind) return invalidTargetFailure(blind, input.weaponIds[0]);
  const targetOnField = checkTargetOnField(input.targetId, input.targetUnit);
  if (!targetOnField.onField) {
    return invalidTargetFailure(targetOnField.details!, input.weaponIds[0]);
  }
  // Every shot of a strafing run uses the same weapons and none is secondary.
  const strafes = isStrafing(input.attackerUnit);
  const unavailable =
    chainWhipTargetBlockedReason(input.attackerUnit, input.targetId) ??
    nativeDamageTargetBlockedReason(input.targetUnit) ??
    (input.targetUnit &&
      flightAttackBlockedReason(input.attackerUnit, input.targetUnit)) ??
    stealthSecondaryTargetBlockedReason(
      input.targetUnit,
      isSecondaryTarget(
        input.targetId,
        strafes
          ? []
          : fireTargetsThisTurn(
              input.session,
              input.attackerId,
              input.volleyTargetIds,
            ),
        primaryTargetLimit(input.attackerUnit),
      ),
    );
  if (unavailable) return invalidTargetFailure(unavailable, input.weaponIds[0]);
  const [duplicateId] = findDuplicateWeaponIds(input.weaponIds);
  if (duplicateId !== undefined) {
    return invalidTargetFailure(
      `Duplicate weapon instance '${duplicateId}' cannot be declared more than once in an attack`,
      duplicateId,
    );
  }
  const [reusedId] = strafes
    ? []
    : findAlreadyDeclaredWeaponIdsForTurn(
        input.session,
        input.attackerId,
        input.weaponIds,
      );
  if (reusedId !== undefined) {
    return invalidTargetFailure(
      `Weapon '${reusedId}' has already been declared this turn`,
      reusedId,
    );
  }
  return undefined;
}

export function evaluateInitialAttackLiveLegality(input: {
  readonly volleyTargetIds?: readonly string[];
  readonly session: Pick<IGameSession, 'events' | 'currentState'>;
  readonly attackerId: string;
  readonly targetId: string;
  readonly weaponIds: readonly string[];
  readonly unitWeapons: readonly IWeapon[];
  readonly weaponAttacks: readonly IWeaponAttack[];
  readonly attackerUnit: IUnitGameState;
  readonly targetUnit?: IUnitGameState;
}): IAttackLiveLegalityFailure | undefined {
  const declarationFailure = evaluateAttackDeclaration(input);
  if (declarationFailure) return declarationFailure;

  const mountsById = new Map(input.unitWeapons.map((w) => [w.id, w] as const));
  const candidates: readonly ILiveWeaponCandidate[] =
    input.weaponAttacks.length > 0
      ? input.weaponAttacks.map((attack) => {
          const mount = mountsById.get(attack.weaponId);
          return mount
            ? {
                ...mount,
                ...attack,
                location: attack.location ?? mount.location,
                vehicleMountLocation:
                  attack.vehicleMountLocation ?? mount.vehicleMountLocation,
              }
            : attack;
        })
      : input.weaponIds
          .map((id) => mountsById.get(id))
          .filter((mount): mount is IWeapon => mount !== undefined);

  const roster =
    resolveLiveWeaponLegalityRoster(
      input.unitWeapons,
      input.attackerUnit.criticalSlotManifest,
    ) ?? candidates;
  const legacyContext = legacyMatchSetsForUnit(input.attackerUnit, roster);
  let firstBlocked: IAttackLiveLegalityFailure | undefined;
  for (const candidate of candidates) {
    const legality = evaluateWeaponInRoster(
      candidate,
      input.attackerUnit,
      legacyContext,
      input.unitWeapons,
    );
    if (legality.legal) return undefined;
    firstBlocked ??= {
      reason: legality.reason,
      details: legality.details,
      weaponId: legality.weaponId,
    };
  }
  if (firstBlocked) return firstBlocked;
  return input.weaponAttacks.length === 0
    ? invalidTargetFailure(
        'No valid weapons selected for this attack',
        input.weaponIds[0],
      )
    : undefined;
}

/** Why TAG, pop-up mines or a bomb rack cannot be used on this target, if so. */
export function weaponTargetBlockedReason(
  target: IUnitGameState | undefined,
  weapon: Parameters<typeof tagTargetBlockedReason>[1],
): string | undefined {
  return (
    tagTargetBlockedReason(target, weapon) ??
    popUpMineTargetBlockedReason(target, weapon) ??
    microBombTargetBlockedReason(weapon)
  );
}

/** Apply the target restrictions of a weapon, then of an indirect trajectory. */
export function indirectTrajectoryBlockedReason(
  attacker: IUnitGameState | undefined,
  target: IUnitGameState | undefined,
  weapon: {
    readonly weaponId?: string;
    readonly id?: string;
    readonly weaponName?: string;
    readonly name?: string;
    readonly location?: string;
    readonly mode?: WeaponFireMode;
  },
  hasDirectLos: boolean | undefined,
): string | undefined {
  const targetBlocked = weaponTargetBlockedReason(target, weapon);
  if (targetBlocked) return targetBlocked;
  if (weapon.mode !== 'Indirect') return undefined;
  const airborne =
    attacker &&
    target &&
    groundToAirIndirectWeaponBlockedReason(attacker, target, weapon);
  if (airborne || !hasDirectLos) return airborne;
  return indirectWithDirectLosBlockedReason(
    weapon.weaponId ?? weapon.id ?? '',
    weapon.mode,
    attacker,
    weapon.location,
    weapon.weaponName ?? weapon.name,
  );
}

/**
 * Whether a shot in this mode may go without a direct line. An MML or an
 * improved ATM must be told to (`needsIndirectAskedFor`). Without a spotter or
 * a mark, basis 'blind', only a mortar may.
 */
export function canWeaponFireIndirectly(
  weaponId: string,
  requestedMode?: WeaponFireMode,
  weaponName?: string,
  basis?: IndirectFireBasis,
): boolean {
  return (
    isIndirectFireCapable(weaponId, weaponName) &&
    (basis !== 'blind' || isMortar(weaponId, weaponName)) &&
    requestedMode !== 'Direct' &&
    (requestedMode === 'Indirect' ||
      !needsIndirectAskedFor(weaponId, weaponName))
  );
}

export function firstBlockedDirectOnlyWeaponForIndirectShot<
  T extends Pick<IWeaponAttack, 'weaponId'> &
    Partial<Pick<IWeaponAttack, 'weaponName'>>,
>(
  weapons: readonly T[],
  weaponModesByWeaponId?: Readonly<Record<string, WeaponFireMode>>,
  basis?: IndirectFireBasis,
): T | undefined {
  return weapons.find(
    (weapon) =>
      !canWeaponFireIndirectly(
        weapon.weaponId,
        weaponModesByWeaponId?.[weapon.weaponId],
        weapon.weaponName,
        basis,
      ),
  );
}

export function evaluateIndirectLosWeaponGate(input: {
  readonly indirectAllowed: boolean;
  readonly basis?: IndirectFireBasis;
  readonly usableWeaponAttacks: readonly Pick<
    IWeaponAttack,
    'weaponId' | 'weaponName'
  >[];
  readonly weaponModesByWeaponId?: Readonly<Record<string, WeaponFireMode>>;
  readonly losDetails: string;
}):
  | { readonly permitted: true }
  | {
      readonly permitted: false;
      readonly blockedWeaponId?: string;
      readonly details?: string;
    } {
  if (!input.indirectAllowed) return { permitted: false };
  const blocked = firstBlockedDirectOnlyWeaponForIndirectShot(
    input.usableWeaponAttacks,
    input.weaponModesByWeaponId,
    input.basis,
  );
  return blocked
    ? {
        permitted: false,
        blockedWeaponId: blocked.weaponId,
        details: `Weapon '${blocked.weaponId}' cannot fire indirectly without direct line of sight; ${input.losDetails}`,
      }
    : { permitted: true };
}
