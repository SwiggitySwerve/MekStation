// @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
import {
  FiringArc,
  GamePhase,
  type IAttackResolvedPayload,
} from '@/types/gameplay';
import {
  normalizeWeaponKey,
  resolveWeaponEffect,
} from '@/utils/effects/weaponEffectMap';
import { lookupClusterHits } from '@/utils/gameplay/clusterWeapons/hitTable';
import { calculateFiringArc } from '@/utils/gameplay/firingArc';
import { hexDistance } from '@/utils/gameplay/hexMath';
import {
  getHitLocationTable,
  getLocationDisplayName,
} from '@/utils/gameplay/hitLocation';

import type { IDemoUnitState } from './scenario.units';

import {
  DemoWeapon,
  type IDemoWeaponSpec,
  type DemoLocation,
} from './scenario.cast';
import { fail, sum, type IShotScript } from './scenario.script';
import { DemoImpact, type IDemoShot, type IDemoStep } from './types';
export type { IShotScript } from './scenario.script';

/** Missiles per damage group for the racks this lesson fires. Each group
 * rolls its own hit location (MegaMek 48fcb2f64 MissileWeaponHandler.java:1019-1046
 * calls WeaponHandler.java:1661-1666, which rolls in WeaponHandler.java:2030-2033).
 * LRMs group five missiles (MissileWeaponHandler.java:302-305), SRMs one
 * (SRMHandler.java:81-84). No live rule shares this split: game sessions apply
 * a salvo's total at one location. The script takes one location roll, so a
 * salvo must land as a single group. Add a rack here only with its pinned
 * group size. */
const MISSILE_GROUP: Partial<Readonly<Record<DemoWeapon, number>>> = {
  [DemoWeapon.LRM10]: 5,
  [DemoWeapon.LRM15]: 5,
  [DemoWeapon.SRM4]: 1,
};

export interface IDemoOrder {
  readonly attacker: IDemoUnitState;
  readonly target: IDemoUnitState;
  readonly weapon: DemoWeapon;
  readonly script: IShotScript;
  readonly note: string;
}

/** Only the volley lock calls this. Every attacker was alive at declaration. */
export function resolveDemoShot(
  { attacker, target, weapon, script, note }: IDemoOrder,
  catalog: readonly IDemoWeaponSpec[],
): Omit<IDemoStep, 'turn' | 'id' | 'before' | 'after'> & {
  readonly shot: IDemoShot;
} {
  const attackerProfile = attacker.profile;
  const targetProfile = target.profile;
  if (attacker.profile.side === target.profile.side) fail('no friendly fire');
  if (!attacker.profile.weapons.includes(weapon)) {
    fail(`${attackerProfile.callsign} does not carry ${weapon}`);
  }
  const spec =
    catalog.find((entry) => entry.name === weapon) ??
    fail(`missing catalog entry for ${weapon}`);
  const distance = hexDistance(attacker.position, target.position);
  if (distance < 1 || distance > spec.range.long) {
    fail(
      `${attackerProfile.callsign}'s ${weapon} is out of range at ${distance} hexes (long ${spec.range.long})`,
    );
  }
  const slug = normalizeWeaponKey(weapon);
  const roll = sum(script.dice);
  const hit = roll >= script.toHit;
  const arc = calculateFiringArc(
    attacker.position,
    target.position,
    target.facing,
  );
  let rolls: number[] = [...script.dice];
  let impact = DemoImpact.Miss;
  let outcome = 'The shot misses.';
  let location: DemoLocation | undefined;
  let damage: number | undefined;
  let hitProjectiles = 0;
  let applied: IDemoShot['applied'];
  let pending: (() => void) | undefined;

  if (hit) {
    if (!script.location) fail(`${weapon} hit needs a location roll`);
    if (target.profile.archetype === 'quad')
      fail('quad hit tables are not scripted');
    if (arc === FiringArc.Rear) fail('rear armor is not scripted');
    if (spec.rack && !script.cluster)
      fail(`${weapon} hit needs a cluster roll`);
    const clusterRolls = script.cluster ? [...script.cluster] : [];
    rolls = [...rolls, ...clusterRolls, ...script.location];
    const rolled = getHitLocationTable(arc)[sum(script.location)];
    if (rolled !== script.at)
      fail(`${weapon} rolled ${rolled}, script says ${script.at}`);
    location = script.at;
    const hits =
      spec.rack && script.cluster
        ? lookupClusterHits(sum(script.cluster), spec.rack)
        : 1;
    if (spec.rack) {
      const group =
        MISSILE_GROUP[weapon] ??
        fail(`${weapon} has no pinned missile group size`);
      if (hits > group)
        fail(
          `${weapon} lands ${hits} missiles, more than one group of ${group}; each group needs its own location roll`,
        );
    }
    hitProjectiles = hits;
    damage = hits * spec.damage;
    const absorbed = Math.min(target.armor[location], damage);
    const through = damage - absorbed;
    const lost = Math.min(through, target.structure[location]);
    applied = { location, armor: absorbed, internal: lost };
    const structureLeft = target.structure[location] - lost;
    if (structureLeft <= 0 && location !== 'center_torso')
      fail('location loss is not scripted');
    const label = getLocationDisplayName(location).toLowerCase();
    const salvo = spec.rack ? `${hits} of ${spec.rack} missiles hit. ` : '';
    impact =
      through === 0
        ? DemoImpact.Armor
        : structureLeft <= 0
          ? DemoImpact.Engine
          : DemoImpact.Internal;
    // MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, Mek.java:3153-3175
    // and TWDamageManager.java:1100-1123. A destroyed center torso ends the
    // unit. That is not the separate engine explosion check in
    // TWGameManager.java:19630-19676 and GameOptions.java:200, which the demo
    // never rolls. DemoImpact.Engine only selects the destruction art.
    if (impact === DemoImpact.Engine) {
      outcome = `${damage} damage removes the last ${lost} points of ${label} structure. Center torso destroyed. ${targetProfile.callsign} is out of the battle. The blast is an illustration.`;
    } else if (impact === DemoImpact.Internal) {
      const split = absorbed ? `${absorbed} to armor and ` : '';
      outcome = `${salvo}${damage} damage to the ${label} (${split}${lost} to internal structure).`;
    } else {
      outcome = `${salvo}${damage} damage to ${label} armor.`;
    }
    const at = location;
    pending = () => {
      target.armor[at] -= absorbed;
      target.structure[at] = structureLeft;
      target.destroyed = structureLeft <= 0;
    };
  }
  if (impact !== script.expect)
    fail(`${weapon} scripted ${script.expect}, resolved ${impact}`);

  const titles: Readonly<Record<DemoImpact, string>> = {
    [DemoImpact.Miss]: `${attackerProfile.callsign}’s ${weapon} misses`,
    [DemoImpact.Armor]: `${weapon} hits ${targetProfile.callsign}’s armor`,
    [DemoImpact.Internal]: `${weapon} breaches ${targetProfile.callsign}`,
    [DemoImpact.Engine]: `${targetProfile.callsign} destroyed`,
  };
  const resolved: IAttackResolvedPayload = {
    attackerId: attackerProfile.id,
    targetId: targetProfile.id,
    weaponId: slug,
    roll,
    toHitNumber: script.toHit,
    hit,
    ...(hit ? { location, damage, attackerArc: arc } : {}),
    heat: spec.heat,
    ammoBinId: spec.usesAmmo ? `${attackerProfile.id}:${slug}:bin-1` : null,
  };
  const payload: IDemoShot['payload'] = {
    ...resolved,
    visualCategory: resolveWeaponEffect(resolved).category,
    visualSubtype: slug,
    ...(spec.rack ? { projectileCount: spec.rack, hitProjectiles } : {}),
    rolls,
  };

  pending?.();
  attacker.pendingHeat += spec.heat;
  return {
    phase: GamePhase.WeaponAttack,
    title: titles[impact],
    description:
      `Needs ${script.toHit}+. Rolled ${roll}. ${outcome} ${note}`.trim(),
    durationMs: impact === DemoImpact.Engine ? 4800 : 3650,
    actorId: attackerProfile.id,
    shot: { weaponName: weapon, payload, impact, applied },
  };
}
