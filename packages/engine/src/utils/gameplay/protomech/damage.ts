/**
 * ProtoMech Damage Rules
 *
 * Owns one step of the ProtoMech armor -> structure -> transfer chain at
 * pinned MegaMek (`goalPins.megamek` 48fcb2f64a1b3f2d575707ce5653dad64927b587),
 * `TWDamageManager.damageProtoMek` (`TWDamageManager.java:577-751`):
 *
 * - Armor absorbs first, then internal structure (`:589-597`).
 * - Any structure damage triggers one critical roll against that location
 *   (`mods.crits++`, `:601,615`; rolled by `dealSpecialCritEffects`, `:727`).
 * - Structure reaching 0 hurts the pilot by the location's remaining
 *   `POSSIBLE_PILOT_DAMAGE` (`:619-627`) and destroys the location (`:735`).
 * - Excess damage from Head, Arms, Legs and Main Gun transfers to the Torso;
 *   a destroyed Torso destroys the ProtoMech (`ProtoMek.java:745-757`,
 *   `TWDamageManager.java:646-668`). A destroyed Head does not.
 * - A location already destroyed has no structure, so a later hit there
 *   transfers whole to the Torso without a critical roll.
 */

import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

import { PROTO_POSSIBLE_PILOT_DAMAGE } from './criticalHits';

/** Live per-location values the step reads. */
export interface IProtoLocationDamageInput {
  readonly location: ProtoLocation;
  readonly damage: number;
  readonly armor: number;
  readonly structure: number;
  readonly destroyed: boolean;
  /** Pilot hits the location has already caused. */
  readonly pilotDamageTaken: number;
}

/** Result of applying damage to one ProtoMech location. */
export interface IProtoLocationDamageStep {
  readonly location: ProtoLocation;
  /** Damage this location absorbed (armor + structure). */
  readonly absorbed: number;
  readonly armorRemaining: number;
  readonly structureRemaining: number;
  /** True when this step reduced structure to 0. */
  readonly locationDestroyed: boolean;
  /** True when this step damaged structure (one critical roll). */
  readonly criticalRoll: boolean;
  /** Pilot hits caused by this location's destruction. */
  readonly pilotHits: number;
  readonly remaining: number;
  /** Where the remaining damage goes; `null` when none or nowhere. */
  readonly transferTo: ProtoLocation | null;
  /** True when the Torso was destroyed, which destroys the ProtoMech. */
  readonly unitDestroyed: boolean;
}

/** Transfer target of a ProtoMech location (`ProtoMek.java:745-757`). */
export function protoTransferLocation(
  location: ProtoLocation,
): ProtoLocation | null {
  return location === ProtoLocation.TORSO ? null : ProtoLocation.TORSO;
}

/** Apply damage to one ProtoMech location. */
export function applyProtoLocationDamage(
  input: IProtoLocationDamageInput,
): IProtoLocationDamageStep {
  const { location } = input;
  const transfer = protoTransferLocation(location);

  if (input.destroyed || input.structure <= 0) {
    return {
      location,
      absorbed: 0,
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: false,
      criticalRoll: false,
      pilotHits: 0,
      remaining: input.damage,
      transferTo: input.damage > 0 ? transfer : null,
      unitDestroyed: false,
    };
  }

  let remaining = input.damage;
  const armorDamage = Math.min(Math.max(input.armor, 0), remaining);
  remaining -= armorDamage;
  const armorRemaining = Math.max(input.armor, 0) - armorDamage;

  let structureRemaining = input.structure;
  let structureDamage = 0;
  let locationDestroyed = false;
  let pilotHits = 0;
  if (remaining > 0) {
    structureDamage = Math.min(input.structure, remaining);
    remaining -= structureDamage;
    structureRemaining = input.structure - structureDamage;
    if (structureRemaining <= 0) {
      locationDestroyed = true;
      pilotHits = Math.max(
        0,
        PROTO_POSSIBLE_PILOT_DAMAGE[location] - input.pilotDamageTaken,
      );
    }
  }

  const unitDestroyed = locationDestroyed && transfer === null;
  return {
    location,
    absorbed: armorDamage + structureDamage,
    armorRemaining: locationDestroyed ? 0 : armorRemaining,
    structureRemaining,
    locationDestroyed,
    criticalRoll: structureDamage > 0,
    pilotHits,
    remaining: unitDestroyed ? 0 : remaining,
    transferTo: !unitDestroyed && remaining > 0 ? transfer : null,
    unitDestroyed,
  };
}
