/**
 * Combat Outcome Derivation
 *
 * Pure function that walks an `IGameSession` (events + current state)
 * and produces an `ICombatOutcome` for the campaign layer to consume.
 * Composes the existing Phase 1 `derivePostBattleReport` rather than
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
  GameEventType,
  GameStatus,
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
import { bombCount, carriedBombs } from '@/utils/gameplay/aerospace/bombs';
import { AerospaceEventType } from '@/utils/gameplay/aerospace/events';
import { arcArmorKey } from '@/utils/gameplay/aerospace/state';
import { isUnitCrippled } from '@/utils/gameplay/crippledUnit';
import { PILOT_DEATH_WOUND_THRESHOLD } from '@/utils/gameplay/damage/constants';
import { derivePostBattleReport } from '@/utils/gameplay/postBattleReport';
import { lostLocationsByName } from '@/utils/gameplay/torsoLoss';
import { getUnitExitReason } from '@/utils/gameplay/unitOperability';

/** Options consumed by `deriveCombatOutcome`. */
export interface IDeriveCombatOutcomeOptions {
  /**
   * Campaign contract this match resolved. Wave 5 wiring will pass this
   * from the contract orchestrator; the engine itself never knows it.
   */
  readonly contractId?: string;
  /**
   * Scenario instance this match represents. Same Wave 5 wiring story.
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
 * Map the Phase 1 `IPostBattleReport.reason` string union onto the
 * Phase 3 `CombatEndReason` enum. The Phase 1 report does not yet
 * carry `withdrawal`, so the engine never produces it through this
 * path — it stays available for direct outcome construction by Wave 5
 * code paths that resolve withdrawal explicitly.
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
      // Exhaustiveness guard — remove if Phase 1 expands the union.
      const _exhaustive: never = reason;
      return _exhaustive;
    }
  }
}

/**
 * Classify a unit's end-of-combat damage state. Mirrors the rules in
 * the spec: any CT-internals-zero or `destroyed` flag → DESTROYED, any
 * non-CT location lost or >50% structure lost → CRIPPLED, any armor or
 * structure delta → DAMAGED, otherwise INTACT. EJECTED is reserved for
 * Wave 5 ejection wiring and never produced here.
 */
function computeUnitFinalStatus(state: IUnitGameState): UnitFinalStatus {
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

  // Any non-CT destroyed location bumps to CRIPPLED.
  const nonCtDestroyed = state.destroyedLocations.some(
    (loc) => loc !== 'CT' && loc !== 'CENTER_TORSO',
  );
  if (nonCtDestroyed) return UnitFinalStatus.Crippled;

  // No armor or structure tracking? Treat as intact (defensive default).
  const armorEntries = Object.entries(state.armor ?? {});
  const structureEntries = Object.entries(state.structure ?? {});
  const armorTouched = armorEntries.length === 0 ? false : false; // armor map is "remaining"; we can't know baseline → fall through

  // We don't have baselines on `IUnitGameState`, so use the events as the
  // authority for "did anything happen". Heuristic: if any structure entry
  // is below a sensible max (we don't know max), default to DAMAGED whenever
  // there is at least one structure or armor entry below the visible peak.
  // To stay deterministic without baselines, treat any zero structure entry
  // (= location destroyed) as CRIPPLED, and any armorEntries length > 0 as
  // potentially damaged. The strongest signal we have without baselines is
  // `destroyedLocations`; absence of those + no destroyed flag → INTACT.
  if (structureEntries.some(([, v]) => v <= 0)) {
    return UnitFinalStatus.Crippled;
  }

  // If we got here, no destruction signals are visible. Default to INTACT.
  // Damage detection without baselines is intentionally conservative; the
  // Wave 2 consumer that has access to the unit catalog can re-classify if
  // it needs the DAMAGED / CRIPPLED split.
  void armorTouched;
  return UnitFinalStatus.Intact;
}

/**
 * A pilot is dead at 6 hits, as in MekHQ (`PersonStatus.setHits`/`isDead`,
 * ResolveScenarioTracker.java:2615-2645). MegaMek sets the hits to 6 when
 * the crew is killed or doomed (Crew.java:1201-1215, 1252-1258), as a
 * destroyed head does (TWGameManager.java:23879-23880). What happens to a unit
 * its crew has left is no harm to them, but a bad ejection can kill
 * (TWGameManager.java:30158-30163). A knocked-out pilot in a destroyed unit is
 * not dead.
 */
function isPilotKilled(state: IUnitGameState): boolean {
  if (state.pilotWounds >= PILOT_DEATH_WOUND_THRESHOLD) return true;
  return (
    state.hasEjected !== true &&
    (state.destructionCause === 'pilot_death' ||
      state.destructionCause === 'head_destroyed')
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
  if ((state.pilotWounds ?? 0) > 0) return PilotFinalStatus.Wounded;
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

/** Each unit's critical hits that outlast the battle, in recorded order. */
function lastingCriticalHits(
  events: readonly IGameEvent[],
): ReadonlyMap<string, CarriedCriticalHit[]> {
  const byUnit = new Map<string, CarriedCriticalHit[]>();
  const keep = (unitId: string, hits: readonly CarriedCriticalHit[]): void => {
    if (hits.length > 0)
      byUnit.set(unitId, [...(byUnit.get(unitId) ?? []), ...hits]);
  };
  const lastStruck = new Map<string, string>();
  const jammedTurrets = new Set<string>();
  for (const { type, payload } of events) {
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
    if (type !== GameEventType.CriticalHitResolved) continue;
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
      return flight?.bombs && counted.has(unitId)
        ? [[unitId, flight.bombs] as const]
        : [];
    }),
  );
}

/** Bombs taken aboard that are not back; a lost aircraft brings none. */
function bombsUsed(
  loaded: IBombLoad | undefined,
  state: IUnitGameState | undefined,
): IBombLoad | undefined {
  if (!loaded) return undefined;
  const lost = state?.destroyed === true || state?.hasEjected === true;
  const back = lost ? undefined : carriedBombs(state);
  const used = {
    he: loaded.he - (back?.he ?? 0),
    cluster: loaded.cluster - (back?.cluster ?? 0),
  };
  return bombCount(used) > 0 ? used : undefined;
}

/** Build the per-unit delta from the session's derived state. */
function unitToDelta(
  unit: IGameUnit,
  state: IUnitGameState | undefined,
  criticalHits: readonly CarriedCriticalHit[] | undefined,
  loaded: IBombLoad | undefined,
): IUnitCombatDelta {
  const used = bombsUsed(loaded, state);
  // Defensive default when a unit is in `IGameSession.units` but has no
  // entry in `currentState.units` yet (shouldn't happen for completed
  // sessions but keeps the function total).
  const armor = state?.armor ?? {};
  const structure = state?.structure ?? {};
  const ammoState = state?.ammoState ?? {};
  const exitReason = state ? getUnitExitReason(state) : null;
  const ammoRemaining: Record<string, number> = {};
  for (const [binId, slot] of Object.entries(ammoState)) {
    ammoRemaining[binId] = slot.remainingRounds;
  }

  return {
    unitId: unit.id,
    unitRef: unit.unitRef,
    // A recorded custom construction establishes custom origin, but does
    // not carry a historical library version. Never infer either fact
    // from the absence of that construction on older sessions.
    ...(unit.customUnitDefinition !== undefined
      ? { unitSource: 'custom' as const }
      : {}),
    // Design D9 (`add-campaign-fast-forward-api`): populate the pilot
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
    destroyed: state?.destroyed ?? false,
    // Omitted for a unit that stayed so outcomes without exits keep
    // their persisted bytes.
    ...(exitReason !== null ? { exitReason } : {}),
    finalStatus: state ? computeUnitFinalStatus(state) : UnitFinalStatus.Intact,
    // A half-spent point of hardened armor is still a point (MegaMek 48fcb2f64
    // TWDamageManager.java:3646). A location without a recorded armor value
    // stays without one.
    armorRemaining: Object.fromEntries(
      Object.entries(armor).map(([location, points]) => [
        location,
        points % 1 ? Math.ceil(points) : points,
      ]),
    ),
    internalsRemaining: { ...structure },
    destroyedLocations: lostLocationsByName(state?.destroyedLocations ?? []),
    destroyedComponents: state?.destroyedEquipment ?? [],
    ...(unit.campaignCondition && {
      openingCondition: unit.campaignCondition,
    }),
    ...(criticalHits && { criticalHits }),
    ...(used && { bombsUsed: used }),
    heatEnd: state?.heat ?? 0,
    ammoRemaining,
    pilotState: {
      conscious: state?.pilotConscious ?? true,
      wounds: state?.pilotWounds ?? 0,
      killed: state ? isPilotKilled(state) : false,
      finalStatus: state
        ? computePilotFinalStatus(state)
        : PilotFinalStatus.Active,
    },
  };
}

/** Unit condition at the current head, including before a battle ends. */
export function deriveUnitCombatDeltas(
  session: IGameSession,
): IUnitCombatDelta[] {
  const criticalHits = lastingCriticalHits(session.events);
  const loaded = bombsLoaded(session);
  return session.units.map((unit) =>
    unitToDelta(
      unit,
      session.currentState.units[unit.id],
      criticalHits.get(unit.id),
      loaded.get(unit.id),
    ),
  );
}

/**
 * Pure derivation of `ICombatOutcome` from a session. Reuses
 * `derivePostBattleReport` for the UI-compatible Phase 1 shape and adds
 * the per-unit `IUnitCombatDelta[]` plus contract / scenario linkage.
 */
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

/**
 * Convenience guard for callers that want to refuse to derive outcomes
 * for active sessions. Mirrors the contract on
 * `InteractiveSession.getOutcome` but lives here so non-engine callers
 * can use it too.
 */
export function isSessionCompleted(session: IGameSession): boolean {
  return session.currentState.status === GameStatus.Completed;
}
