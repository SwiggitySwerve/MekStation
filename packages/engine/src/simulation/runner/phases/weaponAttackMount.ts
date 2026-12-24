import type {
  IEnvironmentalConditions,
  IGameEvent,
  IGameState,
  IHexGrid,
} from '@/types/gameplay';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import { workingMachineGunArray } from '@/utils/gameplay/machineGunArrays';
import { loadedWeapon } from '@/utils/gameplay/mmlRounds';
import { requestedWeaponFireMode } from '@/utils/gameplay/weaponAttackBuilder';
import { entryAt } from '@/utils/indexed';

import type { IAttackEvent } from '../../ai/AIPlayerEvents';
import type { IWeapon } from '../../ai/types';
import type { WeaponAttackManifestResolver } from './weaponAttackManifest';

import { withFireModes } from '../../ai/AIWeaponFireModes';
import { createMinimalWeapon } from '../SimulationRunnerSupport';
import {
  appendWeaponAttackInvalidEvent,
  declaredAttackPayloadMaps,
  isUnavailableWeaponAttackTarget,
} from './weaponAttackContext';
import { findINarcNemesisRedirectTarget } from './weaponAttackDesignatorMarkers';
import {
  getSelectedFiringMode,
  selectedAmmoWeaponType,
} from './weaponAttackFiringModes';
import {
  evaluateRunnerMountPreShotLegality,
  resolveRunnerWeaponRoster,
} from './weaponAttackMountLegality';
import { buildWeaponAttackShotContext } from './weaponAttackShotContext';
import {
  declareWeaponAttackShot,
  type IDeclaredWeaponShot,
} from './weaponAttackShots';
import { validateDeclaredAttackTarget } from './weaponAttackTargetValidation';

/** Declares one weapon's fire; undefined when it may not fire. */
export function declareWeaponAttackMount(options: {
  readonly currentState: IGameState;
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly unitId: string;
  readonly weaponId: string;
  readonly attackEvent: IAttackEvent;
  readonly primaryTargetId?: string;
  readonly hydratedWeapons?: readonly IWeapon[];
  readonly weaponLookup: ReadonlyMap<string, IWeapon>;
  readonly seenDeclaredWeaponIds?: ReadonlySet<string>;
  readonly d6Roller: () => number;
  readonly grid?: IHexGrid;
  readonly optionalRules?: readonly string[];
  readonly manifestsByUnit?: Map<string, CriticalSlotManifest>;
  readonly getOrSeedManifest: WeaponAttackManifestResolver;
  readonly weaponsByUnit?: ReadonlyMap<string, readonly IWeapon[]>;
  readonly environmentalConditions?: IEnvironmentalConditions;
}): IDeclaredWeaponShot | undefined {
  let targetId = attackTargetIdForWeapon(options.attackEvent, options.weaponId);
  const targetValidation = validateDeclaredAttackTarget({
    currentState: options.currentState,
    events: options.events,
    gameId: options.gameId,
    unitId: options.unitId,
    targetId,
    primaryTargetId: options.primaryTargetId,
    declaredWeaponIds: [options.weaponId],
  });
  if (!targetValidation.permitted) {
    return undefined;
  }

  const hydratedWeapon = options.weaponLookup.get(options.weaponId);
  if (!hydratedWeapon && options.hydratedWeapons) {
    appendWeaponAttackInvalidEvent({
      events: options.events,
      gameId: options.gameId,
      turn: options.currentState.turn,
      attackerId: options.unitId,
      targetId,
      weaponId: options.weaponId,
      reason: 'UnknownWeapon',
      details:
        'Declared weapon id was not present in the hydrated catalog weapon map',
    });
    return undefined;
  }

  const fireMode = requestedWeaponFireMode(
    options.weaponId,
    options.attackEvent.payload,
  );
  const loaded = loadedWeapon(
    workingMachineGunArray(
      hydratedWeapon ?? createMinimalWeapon(options.weaponId),
      Array.from(options.weaponLookup.values()),
      options.currentState.units[options.unitId],
    ),
    fireMode,
    options.currentState.units[options.unitId]?.ammoState,
  );
  // A pulse module's mode is the unit's, not the catalog weapon's.
  const baseWeapon = withFireModes(
    loaded,
    entryAt(options.currentState.units, options.unitId),
  );
  const selectedModeId =
    options.attackEvent.payload.weaponModes?.[options.weaponId];
  const selectedMode = getSelectedFiringMode(baseWeapon, selectedModeId);
  const ammoWeaponType = selectedAmmoWeaponType(baseWeapon, selectedMode);
  const selectedAMSWeaponId =
    options.attackEvent.payload.selectedAMSWeaponIds?.[options.weaponId];
  const { declaredSelectedAMSWeaponIds, declaredWeaponModes } =
    declaredAttackPayloadMaps({
      weaponId: options.weaponId,
      selectedModeId,
      selectedMode,
      selectedAMSWeaponId,
    });
  const nemesisRedirectTargetId = findINarcNemesisRedirectTarget({
    currentState: options.currentState,
    attackerId: options.unitId,
    targetId,
    weapon: baseWeapon,
    selectedMode,
    ammoWeaponType,
  });
  if (nemesisRedirectTargetId !== undefined) {
    targetId = nemesisRedirectTargetId;
  }

  const attackerNow = entryAt(options.currentState.units, options.unitId);
  const targetNow = options.currentState.units[targetId];
  if (!targetNow || isUnavailableWeaponAttackTarget(targetNow))
    return undefined;

  const weaponRoster = resolveRunnerWeaponRoster(
    options.hydratedWeapons && options.hydratedWeapons.length > 0
      ? options.hydratedWeapons
      : options.weaponsByUnit?.get(options.unitId),
    options.weaponLookup,
  );
  const preShotLegality = evaluateRunnerMountPreShotLegality({
    currentState: options.currentState,
    manifestsByUnit: options.manifestsByUnit,
    events: options.events,
    unitId: options.unitId,
    weaponId: options.weaponId,
    attackerNow,
    targetNow,
    baseWeapon,
    weaponRoster,
    fireMode,
    seenDeclaredWeaponIds: options.seenDeclaredWeaponIds,
    grid: options.grid,
    optionalRules: options.optionalRules,
  });
  if (!preShotLegality.legal) {
    appendWeaponAttackInvalidEvent({
      events: options.events,
      gameId: options.gameId,
      turn: options.currentState.turn,
      attackerId: options.unitId,
      targetId,
      weaponId: options.weaponId,
      reason: preShotLegality.reason,
      ...(preShotLegality.details !== undefined
        ? { details: preShotLegality.details }
        : {}),
    });
    return undefined;
  }

  const shotContext = buildWeaponAttackShotContext({
    ...options,
    attackerNow,
    targetNow,
    targetId,
    baseWeapon,
    selectedMode,
    ammoWeaponType,
  });
  if (shotContext === undefined) {
    return undefined;
  }
  if (preShotLegality.deferredWaterInvalid !== undefined) {
    appendWeaponAttackInvalidEvent({
      events: options.events,
      gameId: options.gameId,
      turn: options.currentState.turn,
      attackerId: options.unitId,
      targetId,
      weaponId: options.weaponId,
      reason: preShotLegality.deferredWaterInvalid.reason,
      details: preShotLegality.deferredWaterInvalid.details,
    });
    return undefined;
  }

  const shot: IDeclaredWeaponShot = {
    events: options.events,
    gameId: options.gameId,
    attackerId: options.unitId,
    targetId,
    weaponId: options.weaponId,
    baseWeapon,
    selectedMode,
    d6Roller: options.d6Roller,
    indirectFireResolution: shotContext.indirectFireResolution,
    targetHex: targetNow.position,
    indirectFirePenalty: shotContext.indirectFirePenalty,
    ammoWeaponType,
    declaredAttack: shotContext.declaredAttack,
    declaredWeaponModes,
    declaredSelectedAMSWeaponIds,
    rangeBracket: shotContext.rangeBracket,
    firingArc: shotContext.firingArc,
    targetPartialCover: shotContext.targetPartialCover,
    aimedLocation: shotContext.aimedLocation,
    damageableCoverProvider: shotContext.damageableCoverProvider,
    grid: options.grid,
    optionalRules: options.optionalRules,
    getOrSeedManifest: options.getOrSeedManifest,
    manifestsByUnit: options.manifestsByUnit,
    weaponsByUnit: options.weaponsByUnit,
    selectedAMSWeaponId,
    distance: shotContext.distance,
  };
  return declareWeaponAttackShot(options.currentState, shot) ? shot : undefined;
}

function attackTargetIdForWeapon(
  attackEvent: IAttackEvent,
  weaponId: string,
): string {
  return (
    attackEvent.payload.weaponTargets?.[weaponId] ??
    attackEvent.payload.targetId
  );
}
