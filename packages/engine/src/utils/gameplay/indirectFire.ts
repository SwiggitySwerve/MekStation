/**
 * Indirect Fire System Module
 *
 * Implements BattleTech indirect fire mechanics:
 * - LRM indirect fire mode: fire without LOS, requires spotter
 * - Spotter mechanics: friendly unit with LOS to target
 * - Indirect fire to-hit penalties: +1 base, plus represented spotter movement
 * - Semi-guided LRM with TAG designation
 * - Indirect fire LOS validation (spotter→target, not attacker→target)
 */

import type {
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay/HexGridInterfaces';

import {
  MovementType,
  type IndirectFireBasis,
  type IToHitModifierDetail,
  type IUnitGameState,
  type WeaponFireMode,
} from '@/types/gameplay';

import { resolveDropshipIsSpheroid } from './aerospace/groundedDropshipHit';
import { artilleryWeapon } from './artillery/artilleryWeapons';
import { INFANTRY_PROTECTED } from './attackRefusal';
import { isImprovedATM } from './clusterWeapons/streak';
import { hexDistance } from './hexMath';
import {
  resolveSemiGuidedLRM,
  type ISemiGuidedContext,
} from './indirectFireSemiGuided';
import {
  calculateLOS,
  type ILOSCalculationOptions,
  type ILOSResult,
  createOffMapBlockedLosResult,
} from './lineOfSight';
import { isMultiMissileLauncher } from './mmlRounds';
import { getObliqueAttackerBonus, hasSPA } from './spaModifiers';
import { groundedDropShipOccupant } from './unitFootprint';
import { weaponTypeText } from './weaponTypeText';

/** A unit on the battlefield that could act as a spotter */
export interface ISpotterCandidate {
  /** Unit entity ID */
  readonly entityId: string;
  /** Team/player the unit belongs to */
  readonly teamId: string;
  /** Current hex position */
  readonly position: IHexCoordinate;
  /** Movement type this turn */
  readonly movementType: MovementType;
  /** A failed skid roll this turn. */
  readonly skiddedThisTurn?: boolean;
  /** Explicit TacOps Sprint state. */
  readonly sprintedThisTurn?: boolean;
  /** Charging or jumping onto a target: it has no firing turn to spot in. */
  readonly madeMovementAttackThisTurn?: boolean;
  /** Explicit TacOps Evade state. Evading units cannot spot in MegaMek. */
  readonly isEvading?: boolean;
  /** Infantry and battle armor ignore spotter movement penalties in MegaMek. */
  readonly isInfantry?: boolean;
  /** Whether the unit is operational (not destroyed/shutdown) */
  readonly isOperational: boolean;
  /**
   * MegaMek `Entity.canSpot()` (`Entity.java:11289`) and `LosEffects.calculateLOS`
   * (`LosEffects.java:687`) reject off-board units from spotting or tracing LOS.
   */
  readonly isOffMap?: boolean;
  /**
   * MegaMek `Aero.canSpot()` (`Aero.java:2698-2709`) rejects airborne aerospace
   * spotters unless represented recon/imager equipment is working. Grounded
   * aerospace units and non-aero units leave this false/undefined.
   */
  readonly isAirborneAerospace?: boolean;
  /**
   * Source-equipment projection for the MegaMek airborne aerospace spotting
   * exceptions. `highResolutionImagerDaylight` already folds in the current
   * planetary light gate from `Aero.canSpot()`.
   */
  readonly airborneAeroSpottingEquipment?: IAirborneAeroSpottingEquipment;
  /**
   * Canonical SPA IDs owned by the pilot of this spotter unit. Optional for
   * backward compatibility — existing call sites that do not supply pilot data
   * leave this undefined and receive no SPA-driven modifier cancellations.
   * When present, the `FORWARD_OBSERVER` id cancels the +1 spotter-walked
   * penalty; it leaves the run and jump penalties in place.
   */
  readonly pilotSpas?: readonly string[];
  /**
   * Whether this unit has attacked (declared/resolved weapon fire) this turn.
   * Mirrors MegaMek `Entity.isAttackingThisTurn()` (Entity.java L10445-10453),
   * which scans the turn's declared attack actions. MekStation's sequential
   * resolution maps this to the per-turn `weaponsFiredThisTurn` unit state.
   * Optional for backward compatibility — absent means "has not attacked".
   *
   * Per MegaMek ComputeToHit.java L1540-1544 an attacking LOS spotter adds +1
   * to the indirect-fire to-hit (audit C-5). The command-console and
   * target-tagged exemptions on that line are not represented here: command
   * consoles are not modeled, and the semi-guided TAG composition skips the
   * spotter branch entirely (see resolveIndirectFireWithSemiGuided).
   */
  readonly attackedThisTurn?: boolean;
}

export interface IAirborneAeroSpottingEquipment {
  readonly reconCamera?: boolean;
  readonly infraredImager?: boolean;
  readonly hyperspectralImager?: boolean;
  readonly highResolutionImagerDaylight?: boolean;
}

/** The firing unit's indirect fire context */
export interface IIndirectFireRequest {
  /** Attacker entity ID */
  readonly attackerEntityId: string;
  /** Attacker team ID */
  readonly attackerTeamId: string;
  /** Target position */
  readonly targetPosition: IHexCoordinate;
  /** Weapon ID (used to check if LRM) */
  readonly weaponId: string;
  readonly weaponName?: string;
  /** Whether the attacker has direct LOS to target */
  readonly attackerHasLOS: boolean;
  /** Whether the attacker is currently off-map (`Entity.isOffBoard()`). */
  readonly attackerOffMap?: boolean;
  /** Whether the target is currently off-map (`Targetable.isOffBoard()`). */
  readonly targetOffMap?: boolean;
  /** Whether the attacker is represented as airborne for indirect-fire gates. */
  readonly attackerAirborne?: boolean;
  /** Whether the target is represented as airborne aerospace. */
  readonly targetAirborne?: boolean;
  /**
   * Canonical SPA IDs owned by the firing pilot. Optional for backward
   * compatibility. Oblique Attacker reduces the indirect-fire penalty by 1.
   */
  readonly attackerPilotSpas?: readonly string[];
  /** All friendly units that could spot */
  readonly spotterCandidates: readonly ISpotterCandidate[];
  /** The hex grid (for LOS checks) */
  readonly grid: IHexGrid;
  /** Optional LOS rule switches threaded from combat/session optional rules. */
  readonly losOptions?: ILOSCalculationOptions;
  /**
   * Whether the target has been NARC-marked by the attacker's team.
   * Optional for backward compatibility — existing call sites without NARC
   * data leave this undefined and receive no NARC override.
   */
  readonly targetNarcMarkedByTeam?: boolean;
  /** A TAG marks the target, so a spotter's attacks cost nothing. */
  readonly targetTagDesignated?: boolean;
  /**
   * Whether the target has been iNarc-marked by the attacker's team.
   * Optional for backward compatibility — existing call sites without iNarc
   * data leave this undefined and receive no iNarc override.
   */
  readonly targetINarcMarkedByTeam?: boolean;
  /**
   * A building protects the target from the attacker, so only a spotter inside
   * it or a beacon on the target serves.
   */
  readonly targetProtected?: boolean;
}

/** Result of indirect fire eligibility check */
export interface IIndirectFireResult {
  /** Whether indirect fire is permitted */
  readonly permitted: boolean;
  /** Reason if not permitted */
  readonly reason?: string;
  /** Whether this is actually an indirect fire attack (LOS blocked) */
  readonly isIndirect: boolean;
  /** Selected spotter (if indirect fire via LOS spotter) */
  readonly spotter?: ISpotterCandidate;
  /** Whether the spotter walked this turn */
  readonly spotterWalked: boolean;
  /** Total indirect fire to-hit penalty (+1 base plus represented movement) */
  readonly toHitPenalty: number;
  /**
   * Elected LOS spotter attacked this turn, adding +1 to the penalty
   * (MegaMek ComputeToHit.java L1540-1544 — audit C-5).
   */
  readonly spotterAttackedThisTurn?: boolean;
  /** Forward Observer SPA cancelled the represented walked-spotter add. */
  readonly forwardObserverApplied?: boolean;
  /** Oblique Attacker SPA reduced the final indirect-fire penalty. */
  readonly obliqueAttackerApplied?: boolean;
  /** Comm Implant or Boosted Comm Implant reduced the LOS spotter penalty. */
  readonly commImplantApplied?: boolean;
  /** Penalty points cancelled by Forward Observer, when represented. */
  readonly spotterMovementPenaltyCancelled?: number;
  /** Penalty points cancelled by Comm Implant / Boosted Comm Implant. */
  readonly commImplantPenaltyRelief?: number;
  /** LOS result from spotter to target */
  readonly spotterLOS?: ILOSResult;
  /**
   * How the indirect resolution was established.
   * - `'los'`             — a friendly LOS spotter was elected
   * - `'narc'`            — NARC beacon on target by attacker's team
   * - `'inarc'`           — iNarc beacon on target by attacker's team
   * - `'semi-guided-tag'` — semi-guided LRM with active TAG on target
   * - `'blind'`           — a mortar that nobody spots for
   * Absent when isIndirect=false or permitted=false.
   */
  readonly basis?: IndirectFireBasis;
}

// Spotter Validation

function hasAirborneAeroSpottingEquipment(
  candidate: ISpotterCandidate,
): boolean {
  const equipment = candidate.airborneAeroSpottingEquipment;
  return (
    equipment?.reconCamera === true ||
    equipment?.infraredImager === true ||
    equipment?.hyperspectralImager === true ||
    equipment?.highResolutionImagerDaylight === true
  );
}

/**
 * Check if a unit is eligible to act as a spotter for indirect fire.
 *
 * A valid spotter must:
 * - Be operational (not destroyed/shutdown)
 * - Be on the same team as the attacker
 * - NOT have sprinted or evaded. A unit that walked, ran or jumped may spot;
 *   `calculateSpotterMovementPenalty` prices its movement
 *   (MegaMek 48fcb2f64 Entity.java:11287-11293).
 * - NOT be the attacker itself
 * - Have line of sight to the target
 */
export function isEligibleSpotter(
  candidate: ISpotterCandidate,
  attackerEntityId: string,
  attackerTeamId: string,
): boolean {
  // Must be operational
  if (!candidate.isOperational) return false;

  // Off-board units cannot spot (MegaMek Entity.java:11289,12389-12391).
  if (candidate.isOffMap === true) return false;

  // Must be on the same team
  if (candidate.teamId !== attackerTeamId) return false;

  // Cannot be the attacker itself
  if (candidate.entityId === attackerEntityId) return false;

  // MegaMek airborne aerospace spotters need represented recon/imager gear.
  if (
    candidate.isAirborneAerospace === true &&
    !hasAirborneAeroSpottingEquipment(candidate)
  ) {
    return false;
  }

  if (
    candidate.movementType === MovementType.Sprint ||
    candidate.movementType === MovementType.Evade ||
    candidate.sprintedThisTurn === true ||
    candidate.madeMovementAttackThisTurn === true ||
    candidate.isEvading === true
  ) {
    return false;
  }

  return true;
}

/** MegaMek 48fcb2f64 Compute.getSpotterMovementModifier, Compute.java:2851-2875. */
export function calculateSpotterMovementPenalty(
  candidate: ISpotterCandidate,
): number {
  if (candidate.isInfantry === true) return 0;
  // A skid counts as a run (Compute.java:2863-2866).
  if (candidate.skiddedThisTurn === true) return 2;

  switch (candidate.movementType) {
    case MovementType.Walk:
      return 1;
    case MovementType.Run:
      return 2;
    case MovementType.Jump:
      return 3;
    case MovementType.Stationary:
    default:
      return 0;
  }
}

/**
 * 1 for a spotter that attacked this turn, and nothing against a tagged target
 * (ComputeToHit.java:1694-1699, 48fcb2f64).
 */
function spotterAttackPenalty(
  candidate: ISpotterCandidate,
  targetTagDesignated: boolean | undefined,
): number {
  return candidate.attackedThisTurn === true && targetTagDesignated !== true
    ? 1
    : 0;
}

function hasCommImplantSpotterRelief(candidate: ISpotterCandidate): boolean {
  const pilotSpas = candidate.pilotSpas ?? [];
  return (
    hasSPA(pilotSpas, 'comm_implant') || hasSPA(pilotSpas, 'boost_comm_implant')
  );
}

/**
 * Check if a spotter has line of sight to the target.
 */
export function spotterHasLOS(
  spotter: ISpotterCandidate,
  targetPosition: IHexCoordinate,
  grid: IHexGrid,
  losOptions?: ILOSCalculationOptions,
): ILOSResult {
  if (spotter.isOffMap === true) return createOffMapBlockedLosResult();
  return calculateLOS(
    spotter.position,
    targetPosition,
    grid,
    undefined,
    undefined,
    { ...losOptions, attackerId: spotter.entityId },
  );
}

/**
 * Find the best available spotter for an indirect fire attack.
 *
 * Prefers the lowest movement penalty plus the +1 for having attacked
 * (MegaMek 48fcb2f64 Compute.java:1143-1169 counts both before comparing).
 * Among equals, prefers lower intervening LOS modifiers,
 * then the shorter spotter-target range, then stable unit id ordering.
 */
export function findBestSpotter(
  candidates: readonly ISpotterCandidate[],
  attackerEntityId: string,
  attackerTeamId: string,
  targetPosition: IHexCoordinate,
  grid: IHexGrid,
  losOptions?: ILOSCalculationOptions,
  targetTagDesignated?: boolean,
): { spotter: ISpotterCandidate; losResult: ILOSResult } | null {
  // Filter to eligible spotters
  const eligible = candidates.filter((c) =>
    isEligibleSpotter(c, attackerEntityId, attackerTeamId),
  );

  if (eligible.length === 0) return null;

  let best: {
    spotter: ISpotterCandidate;
    losResult: ILOSResult;
    unitPenalty: number;
    losModifier: number;
    distance: number;
  } | null = null;

  for (const candidate of eligible) {
    const losResult = spotterHasLOS(
      candidate,
      targetPosition,
      grid,
      losOptions,
    );
    if (!losResult.hasLOS) continue;

    const contender = {
      spotter: candidate,
      losResult,
      unitPenalty:
        calculateSpotterMovementPenalty(candidate) +
        spotterAttackPenalty(candidate, targetTagDesignated),
      losModifier: losResult.interveningTerrainEffects.reduce(
        (sum, effect) => sum + effect.modifier,
        0,
      ),
      distance: hexDistance(candidate.position, targetPosition),
    };

    if (
      best === null ||
      contender.unitPenalty < best.unitPenalty ||
      (contender.unitPenalty === best.unitPenalty &&
        contender.losModifier < best.losModifier) ||
      (contender.unitPenalty === best.unitPenalty &&
        contender.losModifier === best.losModifier &&
        contender.distance < best.distance) ||
      (contender.unitPenalty === best.unitPenalty &&
        contender.losModifier === best.losModifier &&
        contender.distance === best.distance &&
        contender.spotter.entityId.localeCompare(best.spotter.entityId) < 0)
    ) {
      best = contender;
    }
  }

  return best;
}

// Indirect Fire Validation

/**
 * Launchers with an indirect shot only when switched to it: an MML, which
 * unasked has short-range missiles loaded (mmlRounds.ts), and an improved
 * ATM, which unasked locks on (Compute.java:1319).
 */
export function needsIndirectAskedFor(
  weaponId: string,
  weaponName?: string,
): boolean {
  return (
    isMultiMissileLauncher(weaponId, weaponName) ||
    isImprovedATM(weaponId, weaponName)
  );
}

/**
 * What kind of weapon can fire indirectly, if this one can.
 *
 * Uses substring matching against the weapon's own type as a pragmatic bridge
 * until the per-weapon `family` field lands in the catalog. Streak variants are
 * explicitly excluded (lock-on requires LOS).
 */
function indirectWeaponKind(
  weaponId: string,
  weaponName: string | undefined,
): 'launcher' | 'mortar' | 'cannon' | undefined {
  const type = weaponTypeText(weaponId, weaponName).toLowerCase();
  if (type.includes('streak')) return undefined;
  // ThunderboltWeapon.java and CLIATMWeapon.java:75 set F_INDIRECT_FIRE.
  // The LRT sets it too and the SRT does not (LRTWeapon.java:62).
  if (
    type.includes('lrm') ||
    /lrt[\s-]?\d/.test(type) ||
    type.includes('thunderbolt') ||
    needsIndirectAskedFor(weaponId, weaponName)
  ) {
    return 'launcher';
  }
  // Mek Mortar — 'mortar' or 'mek-mortar'.
  if (type.includes('mortar')) return 'mortar';
  // ArtilleryCannonWeapon.java:64. Larger artillery has rules of its own.
  if (artilleryWeapon(weaponId, weaponName)?.kind === 'cannon') return 'cannon';
  return undefined;
}

export function isMortar(weaponId: string, weaponName?: string): boolean {
  return indirectWeaponKind(weaponId, weaponName) === 'mortar';
}

/** What a mortar pays that nobody spots for (ComputeToHit.java:1713-1717). */
const UNSPOTTED_PENALTY = 2;

/**
 * The +3 of a mortar, of any size, that fires straight at its target
 * (ComputeToHit.java:1711-1722).
 */
export function directMortarModifiers(
  weapon: { readonly id: string; readonly name?: string } | undefined,
  isIndirect: boolean,
): readonly IToHitModifierDetail[] {
  return weapon && !isIndirect && isMortar(weapon.id, weapon.name)
    ? [{ name: 'Direct Mortar Shot', value: 3, source: 'other' }]
    : [];
}

export function isIndirectFireCapable(
  weaponId: string,
  weaponName?: string,
): boolean {
  return indirectWeaponKind(weaponId, weaponName) !== undefined;
}

/**
 * A requested launcher trajectory cannot silently turn into a direct shot.
 * Automatic selection still uses the direct line. Mortars and a grounded
 * spheroid's nose mount are exceptions to this specific restriction.
 * MegaMek 48fcb2f64a1b, Compute.java:1562-1568,7863-7878,
 * GameOptions.java:89,244 and common/messages.properties:567.
 */
export function indirectWithDirectLosBlockedReason(
  weaponId: string,
  mode: WeaponFireMode | undefined,
  attacker: IUnitGameState | undefined,
  location: string | undefined,
  weaponName?: string,
): string | undefined {
  if (
    mode !== 'Indirect' ||
    indirectWeaponKind(weaponId, weaponName) !== 'launcher'
  )
    return undefined;
  if (
    attacker &&
    location?.toLowerCase() === 'nose' &&
    groundedDropShipOccupant(attacker) &&
    resolveDropshipIsSpheroid(attacker.motionType)
  )
    return undefined;
  return 'Indirect fire impossible with direct LOS.';
}

/**
 * Validate and resolve an indirect fire attack.
 *
 * This is the main entry point for the indirect fire system.
 * It determines:
 * 1. Whether the attack needs indirect fire (LOS blocked)
 * 2. Whether indirect fire is possible (valid spotter or NARC/iNarc override)
 * 3. The to-hit penalty (+1 base, + spotter movement modifier, +1 if the
 *    spotter attacked this turn; NARC/iNarc = base only) — per MegaMek
 *    ComputeToHit.java L1512-1545 (audit C-5)
 *
 * Resolution priority when attacker has no LOS:
 *   a. LOS spotter elected → basis='los', unless b or c costs less
 *   b. NARC mark by attacker's team → basis='narc', spotterId=null
 *   c. iNarc mark by attacker's team → basis='inarc', spotterId=null
 *   d. A mortar → basis='blind', spotterId=null
 *   e. None of the above → rejected
 *
 * When both NARC and iNarc are true, NARC takes precedence (basis='narc').
 */
export function rejectedIndirectResult(reason: string): IIndirectFireResult {
  return {
    permitted: false,
    reason,
    isIndirect: false,
    spotterWalked: false,
    toHitPenalty: 0,
  };
}

/**
 * Whether the missiles home on a Narc beacon. Mortar, Thunderbolt and improved
 * ATM ammunition is never Narc-capable, so a pod does not spot for it
 * (ComputeToHit.java:363-372, AmmoType.java createCLIATM3Ammo).
 */
export function homesOnBeacon(weaponId: string, weaponName?: string): boolean {
  return (
    !isMortar(weaponId, weaponName) &&
    !isImprovedATM(weaponId, weaponName) &&
    !weaponTypeText(weaponId, weaponName).toLowerCase().includes('thunderbolt')
  );
}

export function resolveIndirectFire(
  request: IIndirectFireRequest,
): IIndirectFireResult {
  const obliqueAttackerModifier = getObliqueAttackerBonus(
    request.attackerPilotSpas ?? [],
  );
  const obliqueAttackerApplied = obliqueAttackerModifier < 0;

  // Off-board attackers and targets have no LOS and cannot engage
  // (MegaMek 48fcb2f64 LosEffects.java:686-695).
  if (request.attackerOffMap === true) {
    return rejectedIndirectResult('Off-map units cannot fire');
  }

  if (request.targetOffMap === true) {
    return rejectedIndirectResult('Off-map targets cannot be engaged');
  }

  // If attacker has direct LOS, no indirect fire needed
  if (request.attackerHasLOS) {
    return {
      permitted: true,
      isIndirect: false,
      spotterWalked: false,
      toHitPenalty: 0,
    };
  }

  // Attacker has no LOS — indirect fire is needed
  // Check if weapon can fire indirectly
  if (request.attackerAirborne === true) {
    return rejectedIndirectResult('Airborne units cannot use indirect fire');
  }

  if (request.targetAirborne === true) {
    return rejectedIndirectResult(
      'Indirect-fire weapons cannot engage airborne targets',
    );
  }

  if (!isIndirectFireCapable(request.weaponId, request.weaponName)) {
    return rejectedIndirectResult(
      `Weapon '${request.weaponId}' is not capable of indirect fire`,
    );
  }

  const mortar = isMortar(request.weaponId, request.weaponName);
  // MegaMek gives this pilot an empty line of sight, which is never one inside
  // the building (ComputeToHit.java:412-414, ComputeToHitIsImpossible.java:521).
  if (request.targetProtected && obliqueAttackerApplied)
    return rejectedIndirectResult(INFANTRY_PROTECTED);

  const beaconBasis = !homesOnBeacon(request.weaponId, request.weaponName)
    ? undefined
    : request.targetNarcMarkedByTeam
      ? 'narc'
      : request.targetINarcMarkedByTeam
        ? 'inarc'
        : undefined;
  // Fired unspotted, a mortar is held to the attacker's own line, which the
  // building stops (ComputeToHit.java:405, ComputeToHitIsImpossible.java:521).
  const blind = mortar && !request.targetProtected;
  const beaconPenalty = Math.max(0, 1 + obliqueAttackerModifier);

  const blindPenalty = Math.max(
    0,
    1 + UNSPOTTED_PENALTY + obliqueAttackerModifier,
  );

  const spotterResult = findBestSpotter(
    request.spotterCandidates,
    request.attackerEntityId,
    request.attackerTeamId,
    request.targetPosition,
    request.grid,
    request.losOptions,
    request.targetTagDesignated,
  );

  if (spotterResult) {
    // LOS spotter found — basis='los'. FO SPA cancels the spotter-walked +1.
    const { spotter, losResult } = spotterResult;
    const spotterWalked =
      spotter.movementType === MovementType.Walk &&
      spotter.skiddedThisTurn !== true;
    // Forward Observer SPA cancels the +1 spotter-walked add. The base +1
    // indirect-fire penalty still applies, and run/jump spotter penalties are
    // left intact until those SPA interactions are represented explicitly.
    const hasFoSpa = hasSPA(spotter.pilotSpas ?? [], 'forward_observer');
    const forwardObserverApplied = spotterWalked && hasFoSpa;
    const movementPenalty = forwardObserverApplied
      ? 0
      : calculateSpotterMovementPenalty(spotter);

    // LRM indirect fire has no spotter gunnery term (that one is artillery only,
    // ArtilleryWeaponIndirectFireHandler.java). The to-hit composition is
    // MegaMek ComputeToHit.java L1512-1545: +1 base, spotter movement
    // modifier (Compute.getSpotterMovementModifier, Compute.java L2702-2726),
    // and +1 when the spotter is attacking this turn (L1540-1544).
    // None of it against a tagged target (ComputeToHit.java:1694-1699).
    const attackPenalty = spotterAttackPenalty(
      spotter,
      request.targetTagDesignated,
    );
    const spotterAttackedThisTurn = attackPenalty > 0;
    const commImplantApplied = hasCommImplantSpotterRelief(spotter);
    const commImplantPenaltyRelief = commImplantApplied ? 1 : 0;

    // Base +1 indirect-fire penalty + movement penalty + spotter-attacked +1,
    // minus the source-backed Comm Implant / Boosted Comm Implant relief.
    const toHitPenalty = Math.max(
      0,
      1 +
        movementPenalty +
        attackPenalty -
        commImplantPenaltyRelief +
        obliqueAttackerModifier,
    );

    // A beacon shot never pays for a spotter's movement or attacks, so a marked
    // target uses the beacon when that is cheaper
    // (MegaMek 48fcb2f64 ComputeToHit.java:366-372,1690).
    // Nor does a mortar need the spotter that costs more than none.
    if (
      (!beaconBasis || toHitPenalty <= beaconPenalty) &&
      (!blind || toHitPenalty <= blindPenalty)
    ) {
      return {
        permitted: true,
        isIndirect: true,
        basis: 'los',
        spotter,
        spotterWalked,
        toHitPenalty,
        spotterAttackedThisTurn,
        forwardObserverApplied,
        obliqueAttackerApplied,
        commImplantApplied,
        spotterMovementPenaltyCancelled: forwardObserverApplied ? 1 : 0,
        commImplantPenaltyRelief,
        // What lies between does not hinder a mortar (ComputeToHit.java:472).
        spotterLOS: mortar
          ? { ...losResult, interveningTerrainEffects: [] }
          : losResult,
      };
    }
  }

  if (beaconBasis) {
    return {
      permitted: true,
      isIndirect: true,
      basis: beaconBasis,
      spotterWalked: false,
      toHitPenalty: beaconPenalty,
      obliqueAttackerApplied,
    };
  }

  if (blind) {
    return {
      permitted: true,
      isIndirect: true,
      basis: 'blind',
      spotterWalked: false,
      toHitPenalty: blindPenalty,
      obliqueAttackerApplied,
    };
  }

  // No spotter and no NARC/iNarc override — reject.

  return rejectedIndirectResult(
    request.targetProtected
      ? INFANTRY_PROTECTED
      : 'No friendly unit with line of sight to target is available as spotter',
  );
}

// Combined Indirect Fire Resolution

/**
 * Full indirect fire resolution including semi-guided LRM handling.
 *
 * Combines spotter validation with semi-guided LRM TAG mechanics.
 * When a semi-guided LRM fires at a TAG-designated target, the
 * indirect fire penalty is removed (standard to-hit applies).
 */
export function resolveIndirectFireWithSemiGuided(
  request: IIndirectFireRequest,
  semiGuidedContext?: ISemiGuidedContext,
): IIndirectFireResult {
  // First resolve basic indirect fire
  const baseResult = resolveIndirectFire(request);
  const tagActive =
    semiGuidedContext !== undefined && resolveSemiGuidedLRM(semiGuidedContext);

  if (
    tagActive &&
    !request.attackerHasLOS &&
    request.attackerOffMap !== true &&
    request.targetOffMap !== true &&
    request.attackerAirborne !== true &&
    request.targetAirborne !== true &&
    request.targetProtected !== true &&
    isIndirectFireCapable(request.weaponId, request.weaponName) &&
    !baseResult.permitted
  ) {
    return {
      permitted: true,
      isIndirect: true,
      basis: 'semi-guided-tag',
      spotterWalked: false,
      toHitPenalty: 0,
    };
  }

  // If not indirect or not permitted, return as-is
  if (!baseResult.isIndirect || !baseResult.permitted) {
    return baseResult;
  }

  if (tagActive) {
    // Audit C-6: MegaMek ComputeToHit.java L1524-1535 — semi-guided ammo at a
    // TAG-designated target takes -1 (cancelling the +1 indirect base) AND
    // the spotter movement/attacked branch is the else-if (L1536), skipped
    // entirely. Net indirect penalty contribution is therefore 0 regardless
    // of spotter state — NOT the composed total minus 1.
    return {
      ...baseResult,
      basis: 'semi-guided-tag',
      toHitPenalty: 0,
      spotterAttackedThisTurn: false,
    };
  }

  return baseResult;
}
