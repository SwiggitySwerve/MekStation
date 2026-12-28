/**
 * Combat Outcome Derivation
 *
 * Pure function that walks an `IGameSession` (events + current state)
 * and produces an `ICombatOutcome` for the campaign layer to consume.
 * Composes the existing `derivePostBattleReport` rather than
 * duplicating its event-walk logic, then layers per-unit deltas
 * (armor/internals/heat/ammo/pilot) on top.
 *
 * Determinism rule: identical session input MUST yield deeply-equal
 * outputs (modulo `capturedAt`, which is the explicit "when derived"
 * field). Callers needing byte-equal repeats should override
 * `capturedAt` via the helper signature or freeze the clock at the
 * test boundary.
 */

import type { CarriedCriticalHit } from '@/types/gameplay/CampaignCondition';
import type { IBombLoad } from '@/types/gameplay/GameSessionHexAttackEvents';
import type { AerospaceCritCategory } from '@/utils/gameplay/aerospace/criticalHits';

import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
  PilotFinalStatus,
  UnitFinalStatus,
  type ICombatOutcome,
  type IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';
import { MOTIVE_SYSTEM } from '@/types/gameplay/CampaignCondition';
import {
  structureForConstruction,
  sumLocationValues,
} from '@/types/gameplay/CombatLocationHelpers';
import {
  GameEventType,
  type ICriticalHitResolvedPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IMotiveDamagedPayload,
  type IMovementDeclaredPayload,
  type IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import { isAerospaceHitArc } from '@/types/unit/AerospaceArcTypes';
import {
  allBombs,
  bombCount,
  bombLoad,
  bombsOf,
  loadAboard,
} from '@/utils/gameplay/aerospace/bombs';
import { AerospaceEventType } from '@/utils/gameplay/aerospace/events';
import { isPodRound } from '@/utils/gameplay/aerospace/podWeapons';
import { arcArmorKey } from '@/utils/gameplay/aerospace/state';
import {
  usableAmmo,
  usableBins,
} from '@/utils/gameplay/ammoTracking/usableBins';
import { pilotHits } from '@/utils/gameplay/crewSeats';
import { isUnitCrippled } from '@/utils/gameplay/crippledUnit';
import { PILOT_DEATH_WOUND_THRESHOLD } from '@/utils/gameplay/damage/constants';
import { battleUnit } from '@/utils/gameplay/gameState/reinforcementState';
import { hitsTakenBack } from '@/utils/gameplay/gmEquipmentCorrection';
import { canonicalWeaponMountLocation } from '@/utils/gameplay/hullDownRestrictions';
import { isSmallUnitRecord } from '@/utils/gameplay/infantry/smallUnitLocations';
import { derivePostBattleReport } from '@/utils/gameplay/postBattleReport';
import { lostLocationsByName } from '@/utils/gameplay/torsoLoss';
import { getUnitExitReason } from '@/utils/gameplay/unitOperability';

import { blownOffLimbs, type IBlownOffLimb } from './blownOffLimbs';

/** Options consumed by `deriveCombatOutcome`. */
export interface IDeriveCombatOutcomeOptions {
  /**
   * Campaign contract this match resolved.
   */
  readonly contractId?: string;
  /**
   * Scenario instance this match represents.
   */
  readonly scenarioId?: string;
  /**
   * Override the captured-at timestamp. Tests that need deterministic
   * deep-equal outputs (Requirement: Deterministic Outcome Derivation)
   * pass a fixed string here; production code omits it.
   */
  readonly capturedAt?: string;
}

/**
 * Map the `IPostBattleReport.reason` string union onto the
 * `CombatEndReason` enum. The report does not carry `withdrawal`, so
 * this path never produces it — it stays available for direct outcome
 * construction by code paths that resolve withdrawal explicitly.
 */
function toCombatEndReason(
  reason: 'destruction' | 'concede' | 'turn_limit' | 'objective' | 'aborted',
): CombatEndReason {
  switch (reason) {
    case 'destruction':
      return CombatEndReason.Destruction;
    case 'concede':
      return CombatEndReason.Concede;
    case 'turn_limit':
      return CombatEndReason.TurnLimit;
    case 'objective':
      return CombatEndReason.ObjectiveMet;
    case 'aborted':
      return CombatEndReason.Aborted;
    default: {
      // Exhaustiveness guard: fails to compile if the union grows.
      const _exhaustive: never = reason;
      return _exhaustive;
    }
  }
}

/**
 * How badly the battle hurt a unit, against the armor and structure it entered
 * with (`opening`). A lost location other than the center torso, or more than
 * half the structure, is CRIPPLED; any other loss is DAMAGED. A battle that did
 * not record the opening shows lost locations only. EJECTED is never produced
 * here: see `exitReason`.
 */
function computeUnitFinalStatus(
  state: IUnitGameState,
  opening: Pick<IGameUnit, 'armorByLocation' | 'structureByLocation'>,
): UnitFinalStatus {
  if (state.destroyed) return UnitFinalStatus.Destroyed;

  // Troopers are counted against the full strength, so one dead trooper of a
  // squad is damage and not a crippled unit.
  const { combatState } = state;
  if (combatState?.kind === 'platoon' || combatState?.kind === 'squad') {
    if (isUnitCrippled(state)) return UnitFinalStatus.Crippled;
    const missing =
      combatState.kind === 'platoon'
        ? combatState.state.survivingTroopers <
          combatState.state.startingTroopers
        : combatState.state.troopers.some(({ alive }) => !alive);
    return missing ? UnitFinalStatus.Damaged : UnitFinalStatus.Intact;
  }

  const locationLost =
    state.destroyedLocations.some(
      (loc) => loc !== 'CT' && loc !== 'CENTER_TORSO',
    ) || Object.values(state.structure).some((left) => left <= 0);
  const { armorByLocation = {}, structureByLocation = {} } = opening;
  const fullStructure = sumLocationValues(structureByLocation);
  const structure = sumLocationValues(
    structureForConstruction(state.structure, structureByLocation),
  );
  if (locationLost || structure < fullStructure / 2)
    return UnitFinalStatus.Crippled;
  return structure < fullStructure ||
    sumLocationValues(state.armor) < sumLocationValues(armorByLocation)
    ? UnitFinalStatus.Damaged
    : UnitFinalStatus.Intact;
}

/**
 * A pilot is dead at 6 hits, as in MekHQ (`PersonStatus.setHits`/`isDead`,
 * ResolveScenarioTracker.java:2615-2645). MegaMek sets the hits to 6 when
 * the crew is killed or doomed (Crew.java:1201-1215, 1252-1258), as a
 * destroyed head does (TWGameManager.java:23879-23880) and a critical hit that
 * kills a vehicle's crew, which its own state keeps. What happens to a unit
 * its crew has left is no harm to them, but a bad ejection can kill
 * (TWGameManager.java:30158-30163). A knocked-out pilot in a destroyed unit is
 * not dead.
 */
function isPilotKilled(state: IUnitGameState): boolean {
  if (state.pilotWounds >= PILOT_DEATH_WOUND_THRESHOLD) return true;
  return (
    state.hasEjected !== true &&
    (state.destructionCause === 'pilot_death' ||
      state.destructionCause === 'head_destroyed' ||
      (state.combatState?.kind === 'vehicle' &&
        state.combatState.state.destructionCause === 'crew_killed'))
  );
}

/**
 * Pilot status from the per-unit state: KIA per `isPilotKilled`, then
 * UNCONSCIOUS, WOUNDED for any wounds, otherwise ACTIVE. CAPTURED / MIA
 * need battlefield control, which the outcome does not record yet.
 */
function computePilotFinalStatus(state: IUnitGameState): PilotFinalStatus {
  if (isPilotKilled(state)) return PilotFinalStatus.KIA;
  if (!state.pilotConscious) return PilotFinalStatus.Unconscious;
  if (pilotHits(state) > 0) return PilotFinalStatus.Wounded;
  return PilotFinalStatus.Active;
}

/** Vehicle results that stun the crew, jam a weapon or cost only cargo. */
const PASSING_EFFECTS: ReadonlySet<string> = new Set([
  'cargo_hit',
  'crew_killed',
  'crew_stunned',
  'weapon_jammed',
]);

/** A wounded crew position keeps its penalty until it is made good. */
const CREW_EFFECTS: ReadonlySet<string> = new Set([
  'commander_hit',
  'copilot_hit',
  'driver_hit',
  'pilot_hit',
]);

/** Aircraft systems that stay damaged. Lost fuel and a stun do not. */
const AIRCRAFT_SYSTEMS: Partial<Record<AerospaceCritCategory, string>> = {
  avionics: 'Avionics',
  controlSurfaces: 'Control Surfaces',
  engine: 'Engine',
  sensor: 'Sensors',
  fcs: 'Fire Control',
};

/** The systems one hit damaged on an aircraft. */
function aircraftSystemHits({
  aerospaceEvents = [],
  location,
}: IDamageAppliedPayload): CarriedCriticalHit[] {
  if (!isAerospaceHitArc(location)) return [];
  return aerospaceEvents.flatMap((event) => {
    if (event.type !== AerospaceEventType.COMPONENT_DESTROYED) return [];
    // A control hit that only called for a roll left nothing to repair.
    if (event.noLastingDamage) return [];
    const componentName = AIRCRAFT_SYSTEMS[event.component];
    return componentName
      ? [
          {
            componentName,
            location: arcArmorKey(location),
            slotIndex: 0,
            componentType: event.component,
            effect: event.component,
            destroyed: false,
          },
        ]
      : [];
  });
}

/**
 * Each unit's critical hits that outlast the battle, in recorded order, without
 * those in `spared`.
 */
function lastingCriticalHits(
  events: readonly IGameEvent[],
  spared: ReadonlySet<number>,
): ReadonlyMap<string, CarriedCriticalHit[]> {
  const byUnit = new Map<string, CarriedCriticalHit[]>();
  const keep = (unitId: string, hits: readonly CarriedCriticalHit[]): void => {
    if (hits.length > 0)
      byUnit.set(unitId, [...(byUnit.get(unitId) ?? []), ...hits]);
  };
  const lastStruck = new Map<string, string>();
  const jammedTurrets = new Set<string>();
  const taken = hitsTakenBack(events);
  for (const { type, payload, sequence } of events) {
    if (type === GameEventType.DamageApplied) {
      const damage = payload as IDamageAppliedPayload;
      lastStruck.set(damage.unitId, damage.location);
      keep(damage.unitId, aircraftSystemHits(damage));
      continue;
    }
    if (type === GameEventType.MotiveDamaged) {
      const { unitId, severity, mpPenalty } = payload as IMotiveDamagedPayload;
      // The hit that did it is always recorded just before.
      const location = lastStruck.get(unitId);
      if (severity !== 'none' && location !== undefined)
        keep(unitId, [
          {
            location,
            slotIndex: 0,
            componentType: MOTIVE_SYSTEM,
            componentName: 'Motive System',
            effect: severity,
            destroyed: false,
            ...(mpPenalty > 0 && { mpPenalty }),
          },
        ]);
      continue;
    }
    if (
      type !== GameEventType.CriticalHitResolved ||
      taken.has(sequence) ||
      spared.has(sequence)
    )
      continue;
    const hit = payload as ICriticalHitResolvedPayload;
    if (PASSING_EFFECTS.has(hit.effect)) continue;
    // A turret's first jam ends with the battle (Tank.java:1974); a second one
    // locks it. A jam without the flag was recorded as a lock.
    const turret = `${hit.unitId}:${hit.location}`;
    if (hit.clearableTurretJam && !jammedTurrets.has(turret)) {
      jammedTurrets.add(turret);
      continue;
    }
    // A mount missing or breached in the design was not lost in this battle.
    if (!hit.destroyed && (hit.missing || hit.breached)) continue;
    keep(hit.unitId, [
      {
        location: hit.location,
        slotIndex: hit.slotIndex,
        componentType: hit.componentType,
        componentName: CREW_EFFECTS.has(hit.effect)
          ? `Wounded ${hit.componentName}`
          : hit.componentName,
        effect: hit.effect,
        destroyed: hit.destroyed,
        ...(hit.weaponId && { weaponId: hit.weaponId }),
        ...(hit.ammoBinId && { ammoBinId: hit.ammoBinId }),
        ...(hit.linkedCriticalWeaponId && {
          linkedCriticalWeaponId: hit.linkedCriticalWeaponId,
        }),
        ...(hit.linkedCriticalWeaponName && {
          linkedCriticalWeaponName: hit.linkedCriticalWeaponName,
        }),
        ...(hit.breached && { breached: true }),
      },
    ]);
  }
  return byUnit;
}

/** What each unit took aboard out of a campaign's stores. */
function bombsLoaded({
  events,
  units,
}: IGameSession): ReadonlyMap<string, IBombLoad> {
  const counted = new Set(
    units.flatMap(({ id, campaignCondition }) =>
      campaignCondition?.bombs ? [id] : [],
    ),
  );
  return new Map(
    events.flatMap(({ type, payload }) => {
      if (type !== GameEventType.MovementDeclared) return [];
      const { unitId, flight } = payload as IMovementDeclaredPayload;
      const bombs = allBombs(flight ?? {});
      return bombs && counted.has(unitId) ? [[unitId, bombs] as const] : [];
    }),
  );
}

/** Bombs and pods taken aboard that are not back; a lost aircraft brings none. */
function bombsUsed(
  loaded: IBombLoad | undefined,
  state: IUnitGameState | undefined,
): IBombLoad | undefined {
  if (!loaded) return undefined;
  const lost = state?.destroyed === true || state?.hasEjected === true;
  const back = lost ? undefined : loadAboard(state);
  const used = bombLoad((type) => bombsOf(loaded, type) - bombsOf(back, type));
  return bombCount(used) > 0 ? used : undefined;
}

/** Build the per-unit delta from the session's derived state. */
function unitToDelta(
  unit: IGameUnit,
  state: IUnitGameState | undefined,
  criticalHits: readonly CarriedCriticalHit[] | undefined,
  loaded: IBombLoad | undefined,
  limbs: ReadonlyMap<string, IBlownOffLimb>,
  sparedNames: ReadonlySet<string>,
  neverArrived: boolean,
): IUnitCombatDelta {
  const used = bombsUsed(loaded, state);
  // Defensive default when a unit is in `IGameSession.units` but has no
  // entry in `currentState.units` yet (shouldn't happen for completed
  // sessions but keeps the function total).
  const armor = { ...state?.armor };
  const structure = { ...state?.structure };
  for (const [limb, left] of limbs) {
    armor[limb] = left.armor;
    structure[limb] = left.structure;
  }
  // Nobody is left of a lost platoon or squad (MekHQ e7adc2c6f
  // ResolveScenarioTracker.java:931-934), also when it was lost as a whole, as
  // in the wreck of the vehicle around it, and no trooper was hit.
  if (state?.destroyed && isSmallUnitRecord(structure))
    for (const values of [armor, structure])
      for (const location of Object.keys(values)) values[location] = 0;
  const ammoState = { ...usableAmmo(state) };
  // The rounds in a limb that came off whole are still in it, except in a bin
  // that was already lost.
  const inLimbs = Object.fromEntries(
    Object.entries(state?.ammoState ?? {}).filter(([, { location }]) =>
      limbs.has(canonicalWeaponMountLocation(location) ?? ''),
    ),
  );
  Object.assign(
    ammoState,
    usableBins(inLimbs, {
      componentDamage: state?.componentDamage,
      destroyedEquipment: criticalHits?.flatMap(
        ({ ammoBinId }) => ammoBinId ?? [],
      ),
    }),
  );
  const exitReason = state ? getUnitExitReason(state) : null;
  const ammoRemaining: Record<string, number> = {};
  // A pod goes back to the stores (`bombsUsed`), not to the unit's own bins.
  for (const [binId, slot] of Object.entries(ammoState)) {
    if (!isPodRound(slot)) ammoRemaining[binId] = slot.remainingRounds;
  }

  const opening = unit.structureByLocation ?? {};
  const lostStructure =
    sumLocationValues(structureForConstruction(structure, opening)) <
    sumLocationValues(opening);

  return {
    unitId: unit.id,
    unitRef: unit.unitRef,
    // A recorded custom construction establishes custom origin, but does
    // not carry a historical library version. Never infer either fact
    // from the absence of that construction on older sessions.
    ...(unit.customUnitDefinition !== undefined
      ? { unitSource: 'custom' as const }
      : {}),
    // Populate the pilot
    // linkage from the unit already in hand at derivation time —
    // `IGameUnit.pilotRef` carries the vault pilot id through the launch
    // path (`preBattleSessionBuilder.ts`'s `buildGameUnits`) all the way
    // to here; it was simply dropped before this field existed. Post-battle
    // application (`postBattleProcessor.ts`) prefers this over `unitId`
    // when resolving roster/vault pilots, falling back to `unitId` when
    // absent so linkage-free (pre-D9) outcomes keep resolving exactly as
    // before.
    pilotRef: unit.pilotRef,
    side: unit.side,
    ...(state?.combatState?.kind === 'vehicle' && { isVehicle: true as const }),
    destroyed: state?.destroyed ?? false,
    // Omitted for a unit that stayed so outcomes without exits keep
    // their persisted bytes.
    ...(exitReason !== null ? { exitReason } : {}),
    ...(neverArrived && { neverArrived }),
    finalStatus: state
      ? computeUnitFinalStatus(state, unit)
      : UnitFinalStatus.Intact,
    // A half-spent point of hardened armor is still a point (MegaMek 48fcb2f64
    // TWDamageManager.java:3646). A location without a recorded armor value
    // stays without one.
    armorRemaining: Object.fromEntries(
      Object.entries(armor).map(([location, points]) => [
        location,
        points % 1 ? Math.ceil(points) : points,
      ]),
    ),
    internalsRemaining: structure,
    ...(lostStructure && { openingStructure: opening }),
    destroyedLocations: lostLocationsByName(state?.destroyedLocations ?? []),
    destroyedComponents: (state?.destroyedEquipment ?? []).filter(
      (name) =>
        !sparedNames.has(name) ||
        criticalHits?.some((hit) => hit.componentName === name),
    ),
    ...(unit.campaignCondition && {
      openingCondition: unit.campaignCondition,
    }),
    ...(unit.playedBy && { playedBy: unit.playedBy }),
    ...(criticalHits && { criticalHits }),
    ...(used && { bombsUsed: used }),
    heatEnd: state?.heat ?? 0,
    ammoRemaining,
    pilotState: {
      conscious: state?.pilotConscious ?? true,
      wounds: state ? pilotHits(state) : 0,
      killed: state ? isPilotKilled(state) : false,
      finalStatus: state
        ? computePilotFinalStatus(state)
        : PilotFinalStatus.Active,
      ...(state?.crewSeats && { crewSeats: state.crewSeats }),
    },
  };
}

/** Unit condition at the current head, including before a battle ends. */
export function deriveUnitCombatDeltas(
  session: IGameSession,
): IUnitCombatDelta[] {
  const limbs = blownOffLimbs(session);
  const spared = new Set(
    [...limbs.values()].flatMap((off) =>
      [...off.values()].flatMap(({ slotHits }) => slotHits),
    ),
  );
  const criticalHits = lastingCriticalHits(session.events, spared);
  const sparedNames = (unitId: string): ReadonlySet<string> =>
    new Set(
      session.events.flatMap(({ payload, sequence }) => {
        if (!spared.has(sequence)) return [];
        const hit = payload as ICriticalHitResolvedPayload;
        return hit.unitId === unitId ? [hit.componentName] : [];
      }),
    );
  const loaded = bombsLoaded(session);
  return session.units.map((unit) =>
    unitToDelta(
      unit,
      battleUnit(session.currentState, unit.id),
      criticalHits.get(unit.id),
      loaded.get(unit.id),
      limbs.get(unit.id) ?? new Map(),
      sparedNames(unit.id),
      unit.id in (session.currentState.reinforcements ?? {}),
    ),
  );
}

export function deriveCombatOutcome(
  session: IGameSession,
  options: IDeriveCombatOutcomeOptions = {},
): ICombatOutcome {
  const report = derivePostBattleReport(session);

  // Derive end reason: prefer the GameEnded payload via the report; if the
  // session never ended (status !== Completed) we still emit `destruction`
  // as a placeholder to keep the function total. Callers that care should
  // gate on session status before calling.
  const endReason = toCombatEndReason(report.reason);

  const unitDeltas = deriveUnitCombatDeltas(session);

  return {
    version: COMBAT_OUTCOME_VERSION,
    matchId: session.id,
    contractId: options.contractId ?? null,
    scenarioId: options.scenarioId ?? null,
    endReason,
    report,
    unitDeltas,
    capturedAt: options.capturedAt ?? new Date().toISOString(),
  };
}
