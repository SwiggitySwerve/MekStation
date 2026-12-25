/**
 * What the "Battered Force" modifier does to a battle: each player unit starts
 * with part of its armor gone, and a platoon, which has none, with part of its
 * troopers gone, recorded on the unit as a `CampaignCondition`. No unit dies
 * and no location, engine, gyro or cockpit is damaged. ProtoMechs start whole:
 * no launch fields one, and their battle state does not read a condition.
 *
 * The damage is a function of the recorded unit and battle seed, so the
 * launch writes it and `isPublicHistoryFor` recomputes it from the opening.
 */
import type { IAdaptedUnit } from '@/engine/types';
import type { CampaignCondition } from '@/types/gameplay/CampaignCondition';
import type { IGameUnit } from '@/types/gameplay/GameSessionInterfaces';
import type { IBattleModifier } from '@/types/scenario';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { ammoCapacityByBin } from '@/types/gameplay/AmmoTypes';
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { toCanonicalJson } from '@/utils/events/hashUtils';
import { identitySeed } from '@/utils/gameplay/identitySeed';
import { entryAt } from '@/utils/indexed';

import { DAMAGED_UNITS } from './forceModifiers';

/** The recorded unit fields the damage is worked out from. */
type BatteredUnit = Pick<
  IGameUnit,
  | 'id'
  | 'arrivesOnTurn'
  | 'armorByLocation'
  | 'structureByLocation'
  | 'ammoConstruction'
  | 'infantryInit'
  | 'battleArmorInit'
  | 'protoMechInit'
> & { readonly unitType?: string };

/**
 * The condition a battered unit starts in: between the definition's two
 * percentages of its total armor points (of a platoon, its troopers) removed,
 * one at a time from locations picked in proportion to what they still have.
 * Undefined for a unit that starts whole.
 */
export function batteredCondition(
  unit: BatteredUnit,
  seed: number,
): CampaignCondition | undefined {
  // Reinforcements come fresh.
  if (unit.arrivesOnTurn !== undefined) return undefined;
  if (unit.protoMechInit || unit.unitType === UnitType.PROTOMECH)
    return undefined;
  const platoon = !!unit.infantryInit || unit.unitType === UnitType.INFANTRY;
  const ammo = ammoCapacityByBin(unit.ammoConstruction);
  const armor = { ...unit.armorByLocation };
  const structure = { ...unit.structureByLocation };
  // What the damage is taken from.
  const pool = platoon ? structure : armor;
  const places = Object.keys(pool).sort();
  let total = places.reduce((sum, place) => sum + entryAt(pool, place), 0);
  if (!ammo || !unit.structureByLocation || total <= 0) return undefined;

  const { armorDamageMin, armorDamageMax } = DAMAGED_UNITS.implementation
    .parameters as { armorDamageMin: number; armorDamageMax: number };
  const most = Math.floor((total * armorDamageMax) / 100);
  const least = Math.min(most, Math.ceil((total * armorDamageMin) / 100));
  const random = new SeededRandom((seed ^ identitySeed(unit.id)) >>> 0);
  for (
    let points = least + random.nextInt(most - least + 1);
    points;
    points--
  ) {
    let at = random.nextInt(total--);
    const hit = places.find((place) => (at -= entryAt(pool, place)) < 0)!;
    pool[hit] = entryAt(pool, hit) - 1;
  }
  return { pilotWounds: 0, heat: 0, armor, structure, ammo };
}

/**
 * The battle units of a launch: unchanged (the same array) without the
 * modifier, otherwise each player unit that can carry damage records it.
 */
export function withBatteredForce(
  modifiers: readonly IBattleModifier[],
  units: readonly IGameUnit[],
  playerDesigns: readonly IAdaptedUnit[],
  seed: number,
): readonly IGameUnit[] {
  if (!modifiers.some(({ id }) => id === DAMAGED_UNITS.id)) return units;
  return units.map((unit) => {
    const design = playerDesigns.find(({ id }) => id === unit.id);
    if (unit.side !== GameSide.Player || !design) return unit;
    const campaignCondition = batteredCondition(
      {
        id: unit.id,
        arrivesOnTurn: unit.arrivesOnTurn,
        unitType: design.unitType,
        armorByLocation: design.armor,
        structureByLocation: design.structure,
        ammoConstruction: design.ammoConstruction,
        infantryInit: design.infantryInit,
        battleArmorInit: design.battleArmorInit,
      },
      seed,
    );
    return campaignCondition ? { ...unit, campaignCondition } : unit;
  });
}

/**
 * Whether the conditions an opening records are exactly the ones this modifier
 * gives its seed: every player unit that can carry damage has that damage, and
 * no other unit has any condition. Battles recorded before platoons and squads
 * could be damaged have all of those whole.
 */
export function isBatteredForceOpening(
  units: readonly IGameUnit[],
  seed: number | null | undefined,
): boolean {
  if (seed == null) return false;
  return [false, true].some((smallLeftWhole) =>
    units.every((unit) => {
      const small = !!(unit.infantryInit || unit.battleArmorInit);
      const expected =
        unit.side === GameSide.Player && !(smallLeftWhole && small)
          ? batteredCondition(unit, seed)
          : undefined;
      return expected
        ? Object.hasOwn(unit, 'campaignCondition') &&
            toCanonicalJson(unit.campaignCondition) ===
              toCanonicalJson(expected)
        : !Object.hasOwn(unit, 'campaignCondition');
    }),
  );
}
