/**
 * Heat that a hit puts on its target: plasma weapons, flamers set to heat and
 * inferno missiles. The one owner for a player's battle and the simulator.
 * Such heat waits on the target until its Heat Phase, which takes at most
 * `EXTERNAL_HEAT_CAP_PER_TURN` points of it (TW p. 159; MegaMek 48fcb2f64a1b,
 * HeatResolver.java:464-473).
 */
import type {
  IAmmoSlotState,
  IGameState,
  IUnitGameState,
} from '@/types/gameplay';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';
import type { ISmallUnitWeaponFacts } from '@/types/gameplay/SmallUnitWeaponTypes';

import type { D6Roller } from '../diceTypes';

import {
  findAvailableAmmoBin,
  atmRound,
  isInfernoBin,
} from '../ammoTracking/state';
import { missileRackSize } from '../clusterWeapons/missileRack';
import { hasPlaytest3Rule } from '../optionalRuleKeys';
import { isMissileWeapon } from '../specialWeaponMechanics/missileMechanics';
import { isDropShipUnit } from '../unitFootprint';
import { weaponTypeText } from '../weaponTypeText';
import {
  averagePlasmaDamage,
  isPlasmaCannon,
  isPlasmaRifle,
  tracksHeat,
} from './plasmaCannon';
import { absorbWithArmor, hitKindArmorFor } from './specialArmor';

const EXTERNAL_HEAT_CAP_PER_TURN = 15;

interface IHeatShot {
  readonly weaponId: string;
  readonly weaponName: string;
  /** Damage of this hit; for infernos the damage of one ordinary missile. */
  readonly damage: number;
  /** `Heat` for a flamer set to heat, and for a rack that fires infernos. */
  readonly mode?: WeaponFireMode;
  /** What a flamer that also heats does before a building shelters the target. */
  readonly flameDamage?: number;
}

interface IHitEffect {
  readonly damage: number;
  readonly targetHeat?: number;
}

/** A flamer or fluid gun that can heat its target instead of damaging it. */
export function isFlamer(weaponId: string, weaponName?: string): boolean {
  return /flamer/i.test(weaponTypeText(weaponId, weaponName));
}

/**
 * Whether the unit's flamer damages and heats at once, as the Core house rule
 * has it. A platoon's still does one or the other (MegaMek 48fcb2f64
 * FlamerHandler.java:86-95, InfantryWeapon.java:324-372).
 */
export function heatsAndDamages(
  unit:
    | Partial<Pick<IUnitGameState, 'combatState' | 'coreFlamers'>>
    | undefined,
  weaponId: string,
  weaponName?: string,
): boolean {
  return (
    unit?.coreFlamers === true &&
    unit.combatState?.kind !== 'platoon' &&
    isFlamer(weaponId, weaponName)
  );
}

/** The shot, with the damage its flames are counted by if it heats as well. */
export function withFlames<Shot extends IHeatShot>(
  shooter: Parameters<typeof heatsAndDamages>[0],
  shot: Shot,
  flameDamage = shot.damage,
): Shot {
  return heatsAndDamages(shooter, shot.weaponId, shot.weaponName)
    ? { ...shot, flameDamage }
    : shot;
}

/**
 * How the shot is fired: a flamer to heat when the player chose so, an SRM rack
 * or improved ATM to heat when the bin it draws from holds infernos
 * (CLIATMHandler.java:526-640).
 */
export function shotMode(
  weapon: { readonly id: string; readonly name: string },
  chosen: string | undefined,
  bin: Pick<IAmmoSlotState, 'weaponType' | 'munition'> | null | undefined,
): WeaponFireMode | undefined {
  if (bin && (isInfernoBin(bin) || atmRound(bin) === 'iiw')) return 'Heat';
  if (chosen === 'Heat')
    return isFlamer(weapon.id, weapon.name) ? 'Heat' : undefined;
  return chosen === 'Direct' || chosen === 'Indirect' ? chosen : undefined;
}

/**
 * Whether the shot delivers inferno missiles: `shotMode` marks such a rack
 * `Heat`, as it does a flamer set to heat.
 */
export function isInfernoShot(shot: {
  readonly weaponId: string;
  readonly weaponName: string;
  readonly mode?: WeaponFireMode;
}): boolean {
  return shot.mode === 'Heat' && !isFlamer(shot.weaponId, shot.weaponName);
}

/** Every inferno missile is 2 points of the salvo that lands. */
export const DAMAGE_PER_INFERNO_MISSILE = 2;

/**
 * What inferno missiles do to a battle armor squad, a ProtoMech or a
 * conventional fighter: every third one of the turn has an effect
 * (TWGameManager.java:7651-7751). As there, the
 * heat waiting on the unit, which has no other use, counts the missiles until
 * the turn ends.
 */
export function infernoTriples(
  points: number,
  pendingExternalHeat = 0,
): { readonly missiles: number; readonly triples: number } {
  const missiles = infernoMissiles(points);
  return {
    missiles,
    triples:
      Math.floor((pendingExternalHeat + missiles) / 3) -
      Math.floor(pendingExternalHeat / 3),
  };
}

/** The missiles that landed, from the points the salvo is counted in. */
export function infernoMissiles(points: number): number {
  return Math.ceil(points / DAMAGE_PER_INFERNO_MISSILE);
}

/**
 * The groups of a rack's hit: infernos strike one missile at a time, whatever
 * the launcher groups its other rounds by (TWGameManager.java:7508-7513,
 * :7640-7641).
 */
export function infernoMissileGroups(
  shot: Parameters<typeof isInfernoShot>[0],
  groups: readonly number[],
): readonly number[] {
  if (!isInfernoShot(shot)) return groups;
  const landed = groups.reduce((sum, group) => sum + group, 0);
  return Array.from(
    { length: infernoMissiles(landed) },
    () => DAMAGE_PER_INFERNO_MISSILE,
  );
}

/**
 * Troopers a rack of infernos kills in a platoon: three for each missile of the
 * rack, past cover and armor (SRMInfernoHandler.java calcHits,
 * CLIATMHandler.java:160-163, TWGameManager.java:7748-7778).
 */
export function infernoCasualties(
  weaponId: string,
  weaponName: string,
  troopers: number,
): number | undefined {
  const rack = missileRackSize(weaponId, weaponName);
  return rack === undefined ? undefined : Math.min(3 * rack, troopers);
}

/**
 * What a hit does to the target when the weapon's next bin holds infernos, for
 * previews and the computer: undefined for other rounds, and for a ProtoMech,
 * whose forecast counts them as ordinary damage. A squad counts the armor and
 * life of the troopers a full salvo kills, a conventional fighter its structure.
 */
export function infernoDamage(
  weapon: { readonly id: string; readonly name: string },
  target: Pick<IUnitGameState, 'combatState' | 'unitType'>,
  ammoState: IUnitGameState['ammoState'],
): number | undefined {
  const bin = findAvailableAmmoBin(ammoState ?? {}, weapon.name, weapon.id);
  if (!bin || shotMode(weapon, undefined, bin) !== 'Heat') return undefined;
  const { combatState } = target;
  if (combatState?.kind === 'platoon')
    return infernoCasualties(
      weapon.id,
      weapon.name,
      combatState.state.survivingTroopers,
    );
  if (combatState?.kind === 'squad')
    return combatState.state.fireResistant
      ? 0
      : combatState.state.troopers
          .filter(({ alive }) => alive)
          .slice(0, (missileRackSize(weapon.id, weapon.name) ?? 0) / 3)
          .reduce((sum, { armorRemaining }) => sum + armorRemaining + 1, 0);
  if (
    combatState?.kind === 'aero' &&
    !isDropShipUnit(target) &&
    !tracksHeat(target)
  )
    return Math.floor((missileRackSize(weapon.id, weapon.name) ?? 0) / 3);
  return combatState?.kind === 'vehicle' ||
    isDropShipUnit(target) ||
    tracksHeat(target)
    ? 0
    : undefined;
}

/**
 * What a flamer or plasma weapon does to a squad in fire-resistant armor:
 * nothing, or half a plasma rifle's own damage without its dice. Undefined for
 * any other hit, an infantry weapon's flames included (FlamerHandler.java:
 * 119-123, VehicleFlamerHandler.java:136-139, PlasmaRifleHandler.java:179-180,
 * PlasmaCannonHandler.java:296-297).
 */
export function fireResistantDamage(
  weapon: {
    readonly id: string;
    readonly name: string;
    readonly damage: number;
  },
  { combatState }: Pick<IUnitGameState, 'combatState'>,
  facts?: Pick<ISmallUnitWeaponFacts, 'damagePerTrooper'>,
): number | undefined {
  if (
    combatState?.kind !== 'squad' ||
    !combatState.state.fireResistant ||
    facts?.damagePerTrooper !== undefined
  )
    return undefined;
  if (isPlasmaRifle(weapon.id, weapon.name))
    return Math.floor(weapon.damage / 2);
  return isFlamer(weapon.id, weapon.name) ||
    isPlasmaCannon(weapon.id, weapon.name)
    ? 0
    : undefined;
}

/**
 * The damage a preview counts for one hit: what `hitEffect` and
 * `plasmaDamageGroups` do, with the average of their dice.
 */
export function averageHitDamage(
  shot: {
    readonly id: string;
    readonly name: string;
    readonly damage: number;
    readonly mode?: WeaponFireMode;
    readonly smallUnit?: Pick<ISmallUnitWeaponFacts, 'damagePerTrooper'>;
  },
  target: Pick<IUnitGameState, 'combatState' | 'unitType'>,
): number {
  if (!tracksHeat(target))
    return (
      fireResistantDamage(shot, target, shot.smallUnit) ??
      averagePlasmaDamage(shot) ??
      shot.damage
    );
  return shot.mode === 'Heat' ? 0 : shot.damage;
}

/**
 * Damage and heat of one hit at `location`. A target that does not track heat
 * takes the damage alone. PlasmaRifleHandler.java:75-125,
 * PlasmaCannonHandler.java:228-247, FlamerHandlerHelper.java:53-91 and
 * TWGameManager.java:7585-7630.
 */
export function hitEffect(
  shot: IHeatShot,
  target: IUnitGameState,
  location: string,
  d6: D6Roller,
  optionalRules?: readonly string[],
): IHitEffect {
  if (!tracksHeat(target)) return { damage: shot.damage };
  const { flameDamage } = shot;
  const flames = flameDamage !== undefined;
  const heatOnly = shot.mode === 'Heat' && !flames;
  const heat = flames
    ? flamerHeat({ ...shot, damage: flameDamage })
    : heatOnly
      ? flamerHeat(shot)
      : plasmaHeat(shot, d6);
  if (heat === undefined) return { damage: shot.damage };
  const damage = heatOnly ? 0 : shot.damage;
  // The armor that is left once the hit is on it, so after reflective armor
  // has halved it (PlasmaRifleHandler.java:81,101). Only plasma and flames do
  // damage here, and both are energy hits.
  const armor = target.armor[location] ?? 0;
  const armorType = target.armorTypeByLocation?.[location];
  const armorLeft =
    armor - absorbWithArmor(armor, damage, armorType, 'energy').armorDamage;
  return {
    damage,
    targetHeat:
      armorLeft > 0
        ? heatThroughArmor(
            heat,
            armorType,
            isMissileWeapon(shot.weaponName),
            hasPlaytest3Rule(optionalRules),
          )
        : heat,
  };
}

function plasmaHeat(shot: IHeatShot, d6: D6Roller): number | undefined {
  if (isPlasmaCannon(shot.weaponId, shot.weaponName)) return d6() + d6();
  return isPlasmaRifle(shot.weaponId, shot.weaponName) ? d6() : undefined;
}

/** An ER flamer heats for half its damage (FlamerHandlerHelper.java:60-63). */
function flamerHeat({ weaponId, weaponName, damage }: IHeatShot): number {
  return /\ber[\s-]?flamer/i.test(weaponTypeText(weaponId, weaponName))
    ? Math.max(1, Math.floor(damage / 2))
    : damage;
}

/** Armor that keeps some of a hit's heat out, or undefined. */
export function heatArmorFor(
  armorType: string | undefined,
): 'heatdissipating' | 'reflective' | undefined {
  const name = armorType?.toLowerCase().replace(/[^a-z]/g, '') ?? '';
  if (name.endsWith('heatdissipating')) return 'heatdissipating';
  return hitKindArmorFor(armorType) === 'reflective' ? 'reflective' : undefined;
}

/**
 * Whether a 'Mech's heat-dissipating armor keeps half the heat of hot air and
 * burning ground off it: each location still has armor of that kind
 * (Mek.java:7220-7228, HeatResolver.java:1376-1381).
 */
export function hasIntactHeatDissipatingArmor(
  unit: Pick<IUnitGameState, 'armor' | 'armorTypeByLocation' | 'combatState'>,
): boolean {
  const front = Object.entries(unit.armor ?? {}).filter(
    ([location]) => !location.endsWith('_rear'),
  );
  return (
    !unit.combatState &&
    front.length > 0 &&
    front.every(
      ([location, points]) =>
        points > 0 &&
        heatArmorFor(unit.armorTypeByLocation?.[location]) ===
          'heatdissipating',
    )
  );
}

/**
 * Total Warfare: heat-dissipating and reflective armor halve the heat, the
 * latter to no less than a point (TWRulesArmor.java:112-120). Reflective armor
 * does nothing against infernos (TWGameManager.java:7575-7583).
 */
function heatThroughArmor(
  heat: number,
  armorType: string | undefined,
  inferno: boolean,
  playtest3: boolean,
): number {
  const armor = heatArmorFor(armorType);
  if (armor === 'heatdissipating') return playtest3 ? 0 : Math.floor(heat / 2);
  if (armor === 'reflective' && !inferno && !playtest3)
    return Math.max(1, Math.floor(heat / 2));
  return heat;
}

/** Leave heat waiting on a unit for its next Heat Phase. */
export function withTargetHeat(
  state: IGameState,
  unitId: string,
  heat: number | undefined,
): IGameState {
  const unit = state.units[unitId];
  if (!unit || !heat) return state;
  return {
    ...state,
    units: {
      ...state.units,
      [unitId]: {
        ...unit,
        pendingExternalHeat: Math.max(0, unit.pendingExternalHeat ?? 0) + heat,
      },
    },
  };
}

/**
 * The waiting heat a unit takes in its Heat Phase. The heat of the fire it
 * stands in counts towards the same limit (HeatResolver.java:260-266), and so
 * does `crossingHeat`, that of the fires it walked out of.
 */
export function externalHeatTaken(
  unit: Pick<IUnitGameState, 'pendingExternalHeat' | 'externalHeatThisTurn'>,
  terrainHeat: number,
  crossingHeat = 0,
): number {
  const room =
    EXTERNAL_HEAT_CAP_PER_TURN -
    Math.max(0, unit.externalHeatThisTurn ?? 0) -
    terrainHeat;
  return Math.max(
    0,
    Math.min((unit.pendingExternalHeat ?? 0) + crossingHeat, room),
  );
}
