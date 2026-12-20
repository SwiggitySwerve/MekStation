// @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
import { FiringArc } from '@/types/gameplay';
import { calculateFiringArc } from '@/utils/gameplay/firingArc';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/gameState/initialization';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { calculatePhysicalDamage } from '@/utils/gameplay/physicalAttacks/physicalDamage';
import { splitPhysicalDamageIntoClusters } from '@/utils/gameplay/physicalAttacks/physicalHitTable';
import {
  chargeAttackerHitArc,
  determinePhysicalHitLocation,
} from '@/utils/gameplay/physicalAttacks/resolution';
import { type PhysicalHitTable } from '@/utils/gameplay/physicalAttacks/types';
import {
  movementAttack,
  canFightEarly,
  allowedInPhysicalWindow,
} from '@/utils/gameplay/physicalTiming';

import type { DemoLocation } from './scenario.cast';
import type { IDemoUnitState } from './scenario.units';
import type { IDemoDamage, IDemoMelee, IDemoMove } from './types';

import { damageByLocation } from './scenario.damage';

/** Live melee eligibility for one window: an operational unit beside a
 * surviving enemy, with a movement attack or Street Fighter for the early
 * window, or no attack spent this turn for the regular one. */
export function meleeEligible(
  window: IDemoMelee['window'],
  actor: IDemoUnitState,
  units: readonly IDemoUnitState[],
  move: IDemoMove | undefined,
  spent: boolean,
): boolean {
  if (actor.destroyed || spent) return false;
  if (
    !units.some(
      (u) =>
        !u.destroyed &&
        u.profile.side !== actor.profile.side &&
        hexDistance(u.position, actor.position) === 1,
    )
  )
    return false;
  if (window === 'regular') return true;
  const movementOption = move
    ? movementAttack({
        movementThisTurn: move.mode,
        hexesMovedThisTurn: move.path.length - 1,
      })
    : null;
  return !!movementOption || canFightEarly(actor.profile);
}

/** Every location a production roll on this physical table can return. */
function tableLocations(
  table: PhysicalHitTable,
  arc: FiringArc,
  isQuad: boolean,
): ReadonlySet<DemoLocation> {
  const found = new Set<DemoLocation>();
  for (let a = 1; a <= 6; a++)
    for (let b = 1; b <= 6; b++) {
      const dice = [a, b];
      let i = 0;
      const location = determinePhysicalHitLocation(
        table,
        () => dice[i++ % 2],
        { arc, isQuad },
      );
      found.add(location as DemoLocation);
    }
  return found;
}

/** The script picks the contact locations, one per 5-point group. Each must
 * be a result the production table for that side can roll: the target's table
 * comes from `calculatePhysicalDamage` (a standing Mek takes Death From Above
 * on the punch table, DfaAttackAction.java:398-406 at MegaMek 48fcb2f64), a
 * charger rolls that same table on its own side (TWGameManager.java:16140-16149)
 * and a Death From Above attacker the front kick table
 * (TWGameManager.java:17199-17205). Rear armor is not tracked here. */
function checkContacts(
  unit: IDemoUnitState,
  table: PhysicalHitTable,
  arc: FiringArc,
  contacts: readonly DemoLocation[],
): void {
  if (arc === FiringArc.Rear) throw new Error('Rear melee is not scripted');
  const allowed = tableLocations(table, arc, unit.profile.archetype === 'quad');
  for (const location of contacts)
    if (!allowed.has(location))
      throw new Error(
        `${unit.profile.callsign} cannot take ${location} on the ${table} table`,
      );
}

interface IDemoContacts {
  readonly target: readonly DemoLocation[];
  readonly attacker: readonly DemoLocation[];
}

/** Contacts for the attacks this lesson scripts. */
const DEMO_CONTACTS: Readonly<
  Record<NonNullable<IDemoMelee['attack']>, IDemoContacts>
> = {
  punch: { target: ['right_arm'], attacker: [] },
  kick: { target: ['left_leg'], attacker: [] },
  charge: { target: ['center_torso', 'left_leg'], attacker: ['left_leg'] },
  dfa: {
    target: ['left_arm', 'left_torso', 'right_arm', 'left_torso'],
    attacker: ['left_leg', 'right_leg', 'left_leg'],
  },
};

/** The script supplies the contact locations. Use the shared damage totals.
 * These scenes have no armor overflow or failed follow-up piloting rolls. */
export function prepareDemoMelee(
  window: IDemoMelee['window'],
  attack: IDemoMelee['attack'],
  actor: IDemoUnitState,
  target: IDemoUnitState,
  move: IDemoMove,
): {
  readonly melee: IDemoMelee;
  readonly apply: () => void;
} {
  if (
    actor.profile.side === target.profile.side ||
    hexDistance(actor.position, target.position) !== 1
  ) {
    throw new Error('A demo melee needs an adjacent enemy');
  }
  const hexesMoved = move.path.length - 1;
  const movementOption = movementAttack({
    movementThisTurn: move.mode,
    hexesMovedThisTurn: hexesMoved,
  });
  const skilled = canFightEarly(actor.profile);
  const early = window === 'early';
  if (early && !movementOption && !skilled) throw new Error('No early option');
  const base = { window, targetId: target.profile.id };
  if (!attack) return { melee: base, apply: () => undefined };

  if (!allowedInPhysicalWindow(early, movementOption, skilled, attack)) {
    throw new Error('Attack unavailable in this melee window');
  }
  const { targetDamage, attackerDamage, hitTable } = calculatePhysicalDamage({
    attackType: attack,
    attackerTonnage: actor.profile.tonnage,
    targetTonnage: target.profile.tonnage,
    hexesMoved,
    pilotingSkill: 5,
    componentDamage: DEFAULT_COMPONENT_DAMAGE,
  });
  const contacts = DEMO_CONTACTS[attack];
  checkContacts(
    target,
    hitTable,
    calculateFiringArc(actor.position, target.position, target.facing),
    contacts.target,
  );
  if (attack === 'charge')
    checkContacts(
      actor,
      hitTable,
      chargeAttackerHitArc(actor, target),
      contacts.attacker,
    );
  if (attack === 'dfa')
    checkContacts(actor, 'kick', FiringArc.Front, contacts.attacker);
  const applied = {
    target: planHits(targetDamage, contacts.target),
    attacker: planHits(attackerDamage, contacts.attacker),
  };
  const melee: IDemoMelee = {
    ...base,
    attack,
    damage: targetDamage,
    selfDamage: attackerDamage,
    applied,
  };
  function apply() {
    absorb(target, applied.target);
    absorb(actor, applied.attacker);
  }
  return { melee, apply };
}

/** These contacts only strip armor. Apply exactly the same per-location
 * totals the player can inspect, in order of first contact. */
function planHits(
  damage: number,
  hits: readonly DemoLocation[],
): readonly IDemoDamage[] {
  const clusters =
    hits.length === 1 ? [damage] : splitPhysicalDamageIntoClusters(damage);
  if (clusters.length !== hits.length)
    throw new Error('Missing scripted contact');
  return damageByLocation(
    clusters.map((armor, i) => ({ location: hits[i], armor, internal: 0 })),
  );
}

function absorb(unit: IDemoUnitState, hits: readonly IDemoDamage[]): void {
  for (const { location, armor } of hits) {
    if (unit.armor[location] < armor)
      throw new Error('Unexpected melee penetration');
    unit.armor[location] -= armor;
  }
}
