/**
 * What the "Battered Force" modifier does to a battle: each player unit that
 * can carry it starts with part of its armor gone, recorded on the unit as a
 * `CampaignCondition`. Only armor is taken, so no unit dies and no location,
 * engine, gyro or cockpit is damaged. Infantry, battle armor and ProtoMechs
 * start whole: their battle state does not read a condition.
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
import { parseUnitReference } from '@/types/unit/UnitIndex';
import { toCanonicalJson } from '@/utils/events/hashUtils';
import { identitySeed } from '@/utils/gameplay/identitySeed';
import { infantryKind } from '@/utils/gameplay/infantry/identity';
import { entryAt } from '@/utils/indexed';

import { DAMAGED_UNITS } from './forceModifiers';

/** The recorded unit fields the damage is worked out from. */
type BatteredUnit = Pick<
  IGameUnit,
  | 'id'
  | 'armorByLocation'
  | 'structureByLocation'
  | 'ammoConstruction'
  | 'infantryInit'
  | 'battleArmorInit'
  | 'protoMechInit'
> & { readonly unitType?: string };

/**
 * The condition a battered unit starts in: between the definition's two
 * percentages of its total armor points removed, one point at a time from
 * locations picked in proportion to the armor they still have. Undefined for
 * a unit that starts whole.
 */
export function batteredCondition(
  unit: BatteredUnit,
  seed: number,
): CampaignCondition | undefined {
  if (
    unit.infantryInit ||
    unit.battleArmorInit ||
    unit.protoMechInit ||
    unit.unitType === UnitType.INFANTRY ||
    unit.unitType === UnitType.BATTLE_ARMOR ||
    unit.unitType === UnitType.PROTOMECH
  )
    return undefined;
  const ammo = ammoCapacityByBin(unit.ammoConstruction);
  const armor = { ...unit.armorByLocation };
  const places = Object.keys(armor).sort();
  let total = places.reduce((sum, place) => sum + entryAt(armor, place), 0);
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
    const hit = places.find((place) => (at -= entryAt(armor, place)) < 0)!;
    armor[hit] = entryAt(armor, hit) - 1;
  }
  return {
    pilotWounds: 0,
    heat: 0,
    armor,
    structure: { ...unit.structureByLocation },
    ammo,
  };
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
 * no other unit has any condition.
 */
export function isBatteredForceOpening(
  units: readonly IGameUnit[],
  seed: number | null | undefined,
): boolean {
  if (seed == null) return false;
  return units.every((unit) => {
    const expected =
      unit.side === GameSide.Player ? batteredCondition(unit, seed) : undefined;
    return expected
      ? Object.hasOwn(unit, 'campaignCondition') &&
          toCanonicalJson(unit.campaignCondition) === toCanonicalJson(expected)
      : !Object.hasOwn(unit, 'campaignCondition');
  });
}

/**
 * The modifiers a force is offered: Battered Force is left out when every unit
 * of the force is infantry or battle armor, which would all start whole.
 */
export function modifiersForForce(
  modifiers: readonly IBattleModifier[],
  unitReferences: readonly string[],
): readonly IBattleModifier[] {
  const allSmall = unitReferences.every(
    (reference) =>
      !!infantryKind({ unitType: parseUnitReference(reference).family }),
  );
  return allSmall
    ? modifiers.filter(({ id }) => id !== DAMAGED_UNITS.id)
    : modifiers;
}
