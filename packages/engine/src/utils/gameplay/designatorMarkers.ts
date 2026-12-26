/**
 * What a TAG, a Narc beacon or an iNarc launcher leaves on its target, and what
 * that mark does. The one owner for the player's battle, the simulator and the
 * computer player. MegaMek 48fcb2f64a1b: TAGHandler.java, NarcHandler.java,
 * NarcPod.java, INarcPod.java.
 */
import type {
  IAmmoSlotState,
  IDesignatorMarkerAppliedPayload,
  IINarcPodState,
  IToHitModifierDetail,
  IUnitGameState,
} from '@/types/gameplay';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';

import { findAvailableAmmoBin } from './ammoTracking/state';
import { hasActiveCommander } from './crewSeats';
import {
  electronicWarfareFromUnits,
  getECMProtectedFlag,
} from './electronicWarfare';
import { isAirborneGameUnit } from './groundToGround';
import { hexLine } from './hexMath';
import {
  hasINarcPodType,
  iNarcHomingTeams,
  missileRoundsTake,
  narcPodTeams,
} from './missileGuidance';
import { NARC_TO_HIT } from './narcToHitId';
import {
  isNarc,
  isNarcCompatibleMissileWeapon,
  isTAG,
} from './specialWeaponMechanics';
import { getUnitOperability } from './unitOperability';
import { weaponTypeText } from './weaponTypeText';

interface IMarkingWeapon {
  readonly id: string;
  readonly name?: string;
}

const textOf = (weapon: IMarkingWeapon): string =>
  weaponTypeText(weapon.id, weapon.name).toLowerCase();

export function isTagDesignatorWeapon(weapon: IMarkingWeapon): boolean {
  return isTAG(textOf(weapon));
}

/**
 * Whether this is an enemy of `side`, still on the field, that a TAG of `side`
 * marked this turn: what homing rounds and laser-guided bombs follow.
 * Semi-guided rounds follow anyone's TAG (ComputeTargetToHitMods.java:259).
 */
export function isMarkedFor(
  unit: IUnitGameState,
  side: IUnitGameState['side'] | undefined,
): boolean {
  return (
    side !== undefined &&
    unit.taggedBy?.includes(side) === true &&
    unit.side !== side &&
    getUnitOperability(unit).onField
  );
}

/**
 * Whether spotting costs this unit its +1 to hit. Not when it fired TAG this
 * turn, or fires one in `volley`, nor while a command console's second crew
 * member does the spotting (ComputeAttackerToHitMods.java:214-218,
 * PhysicalAttackAction.java:253-254).
 */
export function paysForSpotting(
  unit: Pick<
    IUnitGameState,
    'isSpotting' | 'firedTag' | 'crewType' | 'crewSeats'
  >,
  volley: readonly IMarkingWeapon[] = [],
): boolean | undefined {
  return (
    unit.isSpotting &&
    !hasActiveCommander(unit) &&
    !(unit.firedTag || volley.some(isTagDesignatorWeapon))
  );
}

export function isINarcBeaconWeapon(weapon: IMarkingWeapon): boolean {
  return /\bi[-\s]?narc\b/.test(textOf(weapon));
}

export function isNarcBeaconWeapon(weapon: IMarkingWeapon): boolean {
  return !isINarcBeaconWeapon(weapon) && isNarc(textOf(weapon));
}

const ammoWords = (ammoType: string | undefined): string =>
  (ammoType ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-');

export function iNarcPodTypeFromAmmoWeaponType(
  ammoWeaponType: string | undefined,
): IINarcPodState['podType'] | undefined {
  const normalized = ammoWords(ammoWeaponType);

  if (/(?:^|-)ecm(?:-|$)/.test(normalized)) return 'ecm';
  if (/(?:^|-)haywire(?:-|$)/.test(normalized)) return 'haywire';
  if (/(?:^|-)nemesis(?:-|$)/.test(normalized)) return 'nemesis';
  if (/(?:^|-)explosive(?:-|$)/.test(normalized)) return undefined;
  return /(?:^|-)(?:homing|i?narc)(?:-|$)/.test(normalized)
    ? 'homing'
    : undefined;
}

export function isINarcExplosiveAmmoWeaponType(
  ammoWeaponType: string | undefined,
): boolean {
  const normalized = ammoWords(ammoWeaponType);
  return (
    /(?:^|-)i?narc(?:-|$)/.test(normalized) &&
    /(?:^|-)explosive(?:-|$)/.test(normalized)
  );
}

/** An explosive pod does not attach: it is one hit of this damage
 * (NarcWeapon.java:91-93, NarcExplosiveHandler.java calcDamagePerHit). */
export const INARC_EXPLOSIVE_DAMAGE = 6;

/** What these rounds do where they hit; any other keeps the weapon's damage. */
export function iNarcRoundDamage(
  ammo: string | undefined,
  weaponDamage: number,
): number {
  return isINarcExplosiveAmmoWeaponType(ammo)
    ? INARC_EXPLOSIVE_DAMAGE
    : weaponDamage;
}

const INARC_POD_MODES: readonly WeaponFireMode[] = [
  'Direct',
  'Haywire',
  'Explosive',
  'Nemesis',
  'ECM',
];

/**
 * The ammunition an iNarc launcher's shot takes in this mode, a homing pod as
 * `Direct`. Undefined for another weapon, or without a mode.
 */
export function iNarcAmmunition(
  weapon: IMarkingWeapon,
  mode: WeaponFireMode | undefined,
): string | undefined {
  if (!mode || !INARC_POD_MODES.includes(mode) || !isINarcBeaconWeapon(weapon))
    return undefined;
  const pod = mode === 'Direct' ? 'homing' : mode.toLowerCase();
  return `inarc-${pod}-pods`;
}

/**
 * The pods a player picks from: those aboard with rounds left. None to pick
 * when only homing pods are; undefined for another weapon.
 */
export function iNarcFireModes(
  weapon: IMarkingWeapon,
  ammoState: Readonly<Record<string, IAmmoSlotState>> | undefined,
): readonly WeaponFireMode[] | undefined {
  if (!isINarcBeaconWeapon(weapon)) return undefined;
  const aboard = INARC_POD_MODES.filter((mode) =>
    findAvailableAmmoBin(
      ammoState ?? {},
      iNarcAmmunition(weapon, mode)!,
      weapon.id,
    ),
  );
  return aboard.length === 1 && aboard[0] === 'Direct' ? [] : aboard;
}

/**
 * The weapon with the damage of its next round: an entry of a player's weapon
 * list, or one the computer player plans with. Without a mode it fires the
 * first pod on offer.
 */
export function iNarcLoadedStatus<
  T extends IMarkingWeapon & {
    readonly name: string;
    readonly damage: number | string;
    readonly mode?: WeaponFireMode;
  },
>(
  weapon: T,
  ammoState: Readonly<Record<string, IAmmoSlotState>> | undefined,
): T {
  if (!ammoState || !isINarcBeaconWeapon(weapon)) return weapon;
  const bin = findAvailableAmmoBin(
    ammoState,
    iNarcAmmunition(
      weapon,
      weapon.mode ?? iNarcFireModes(weapon, ammoState)?.[0],
    ) ?? weapon.name,
    weapon.id,
  );
  return isINarcExplosiveAmmoWeaponType(bin?.binId)
    ? { ...weapon, damage: INARC_EXPLOSIVE_DAMAGE }
    : weapon;
}

/**
 * +1 for a unit with a haywire pod on every weapon it fires
 * (ComputeAttackerToHitMods.java:237-240).
 */
export function iNarcHaywireModifier(
  attacker: IUnitGameState | undefined,
): IToHitModifierDetail | null {
  return hasINarcPodType(attacker, 'haywire')
    ? { name: 'iNARC Haywire', value: 1, source: 'equipment' }
    : null;
}

export interface INemesisShot {
  readonly weapon: IMarkingWeapon;
  /** Names the rounds fired: an ammunition type, else the weapon's name. */
  readonly ammunition?: string;
  readonly ammoState?: Readonly<Record<string, IAmmoSlotState>>;
  readonly indirect: boolean;
  readonly artemisLinked: boolean;
}

/**
 * Whether these missiles can take a Nemesis pod for their target: ones that
 * follow Narc, Artemis-guided LRM and SRM, and ATMs, never fired indirectly
 * (MissileWeaponHandler.java:1074-1106).
 */
function isNemesisConfusable(shot: INemesisShot): boolean {
  if (shot.indirect) return false;
  const words = `${textOf(shot.weapon)} ${shot.ammunition ?? ''}`;
  if (/(?<![a-z])(?:clan-)?i?atm[\s-]?\d/i.test(words)) return true;
  if (/streak|torpedo|mml/i.test(words) || !/(?:lrm|srm)[\s-]?\d/i.test(words))
    return false;
  const bin =
    shot.ammoState &&
    findAvailableAmmoBin(
      shot.ammoState,
      shot.ammunition ?? shot.weapon.name ?? shot.weapon.id,
      shot.weapon.id,
    );
  const follows = (kind: 'artemis-capable' | 'narc-capable') =>
    !bin || missileRoundsTake(bin.binId, bin.munition, kind);
  return follows(shot.artemisLinked ? 'artemis-capable' : 'narc-capable');
}

/**
 * The shooter's own Nemesis-podded units between it and its target that the
 * missiles go for first, nearest first (Game.java:3382-3398,
 * MissileWeaponHandler.java:704-745). Empty for any other shot.
 */
export function nemesisInterceptors(
  units: Readonly<Record<string, IUnitGameState>>,
  attackerId: string,
  targetId: string,
  shot: INemesisShot,
): readonly string[] {
  const attacker = units[attackerId];
  const target = units[targetId];
  if (!attacker || !target || !isNemesisConfusable(shot)) return [];
  const between = hexLine(attacker.position, target.position)
    .slice(1, -1)
    .map((hex) => `${hex.q},${hex.r}`);
  const step = (unit: IUnitGameState) =>
    between.indexOf(`${unit.position.q},${unit.position.r}`);
  return Object.entries(units)
    .filter(
      ([id, unit]) =>
        id !== attackerId &&
        id !== targetId &&
        unit.side === attacker.side &&
        !unit.destroyed &&
        unit.hasRetreated !== true &&
        unit.hasEjected !== true &&
        hasINarcPodType(unit, 'nemesis') &&
        step(unit) >= 0,
    )
    .sort(([, a], [, b]) => step(a) - step(b))
    .map(([id]) => id);
}

/**
 * The shots a Nemesis pod drew, rolled in order (MissileWeaponHandler.java:
 * 704-745): the first that hits takes the missiles. A unit already destroyed is
 * passed over. `miss` records each shot that fails; the missiles fly on.
 */
export function firstNemesisHit<
  S extends { readonly targetId: string; readonly toHitNumber: number },
  R extends { readonly total: number },
>(
  shots: readonly S[],
  turn: {
    readonly destroyed: (targetId: string) => boolean;
    readonly roll: () => R;
    readonly miss: (shot: S, thrown: R) => void;
  },
): { readonly shot: S; readonly thrown: R } | undefined {
  for (const shot of shots) {
    if (turn.destroyed(shot.targetId)) continue;
    const thrown = turn.roll();
    if (thrown.total >= shot.toHitNumber) return { shot, thrown };
    turn.miss(shot, thrown);
  }
  return undefined;
}

export interface IDesignatorHit {
  readonly attackerId: string;
  readonly targetId: string;
  readonly weapon: IMarkingWeapon;
  /** Names the rounds fired: an ammunition type or a bin id. */
  readonly ammo?: string;
  readonly teamId?: string;
  readonly location?: string;
  readonly turn: number;
}

/** The mark a hit leaves; undefined when the weapon or its rounds leave none. */
export function designatorMarkerPayload(
  hit: IDesignatorHit,
): IDesignatorMarkerAppliedPayload | undefined {
  const { weapon, teamId, location, turn } = hit;
  const base = {
    attackerId: hit.attackerId,
    targetId: hit.targetId,
    weaponId: weapon.id,
  };
  const where = location !== undefined ? { location } : {};
  if (isTagDesignatorWeapon(weapon)) {
    return { ...base, marker: 'tag', persistent: false, turn, ...where };
  }
  const inarc =
    isINarcBeaconWeapon(weapon) && !isINarcExplosiveAmmoWeaponType(hit.ammo);
  if (!teamId || !(inarc || isNarcBeaconWeapon(weapon))) return undefined;
  const pod = {
    persistent: true,
    turn,
    ...where,
    teamId,
    // Entity.java:8555-8567: a pod is pending until the next turn.
    fromNextTurn: true,
  };
  if (!inarc) return { ...base, marker: 'narc', ...pod };
  const podType = iNarcPodTypeFromAmmoWeaponType(hit.ammo ?? 'inarc');
  return podType && { ...base, marker: 'inarc', podType, ...pod };
}

/** Where each location's pod goes once it is gone (NarcHandler.java:165-205). */
const INWARD: Readonly<Record<string, string>> = {
  head: 'center_torso',
  left_arm: 'left_torso',
  left_leg: 'left_torso',
  right_arm: 'right_torso',
  right_leg: 'right_torso',
  left_torso: 'center_torso',
  right_torso: 'center_torso',
};

export function podAttachLocation(
  destroyedLocations: readonly string[],
  rolled: string,
): string {
  let location = rolled.replace(/_rear$/, '');
  let inward = INWARD[location];
  while (destroyedLocations.includes(location) && inward) {
    location = inward;
    inward = INWARD[location];
  }
  return location;
}

/** Hold a pod until the turn ends. */
export function addPendingPod(
  target: IUnitGameState,
  payload: IDesignatorMarkerAppliedPayload,
): IUnitGameState {
  const { marker, teamId, podType, location } = payload;
  if (marker === 'tag' || !teamId) return target;
  return {
    ...target,
    pendingPods: [
      ...(target.pendingPods ?? []),
      {
        marker,
        teamId,
        ...(podType !== undefined ? { podType } : {}),
        ...(location !== undefined ? { location } : {}),
      },
    ],
  };
}

/** A new turn: the pending pods are on the unit (Entity.java:8134-8147). */
export function attachPendingPods(unit: IUnitGameState): IUnitGameState {
  if (!unit.pendingPods?.length) return unit;
  let narcedBy = unit.narcedBy ?? [];
  let narcPods = unit.narcPods ?? [];
  let iNarcPods = unit.iNarcPods ?? [];
  for (const { marker, teamId, podType, location } of unit.pendingPods) {
    const where = location !== undefined ? { location } : {};
    if (marker === 'narc') {
      if (!narcedBy.includes(teamId)) narcedBy = [...narcedBy, teamId];
      narcPods = [...narcPods, { teamId, ...where }];
    } else {
      iNarcPods = [
        ...iNarcPods,
        {
          teamId,
          podType: podType ?? 'homing',
          ...where,
          shedsWithLocation: true,
        },
      ];
    }
  }
  return { ...unit, pendingPods: [], narcedBy, narcPods, iNarcPods };
}

/**
 * Why TAG cannot be aimed at this target (ComputeToHitIsImpossible.java:
 * 1907-1917): an airborne aircraft, or infantry and battle armor.
 */
export function tagTargetBlockedReason(
  target: IUnitGameState | undefined,
  weapon: {
    readonly weaponId?: string;
    readonly id?: string;
    readonly weaponName?: string;
    readonly name?: string;
  },
): string | undefined {
  const id = weapon.weaponId ?? weapon.id ?? '';
  const name = weapon.weaponName ?? weapon.name;
  if (!target || !isTagDesignatorWeapon({ id, name })) return undefined;
  if (isAirborneGameUnit(target)) return 'TAG cannot target airborne aircraft';
  const kind = target.combatState?.kind;
  return kind === 'squad' || kind === 'platoon'
    ? 'TAG cannot target infantry or battle armor'
    : undefined;
}

interface INarcGuidedShot {
  readonly attackerTeamId?: string;
  readonly targetEcmProtected?: boolean;
  readonly weapon: IMarkingWeapon & { readonly ammoWeaponType?: string };
  readonly ammoState?: Readonly<Record<string, IAmmoSlotState>>;
}

/** Whether the shot's missiles follow a pod of one of these teams. */
function followsPodOf(
  teams: readonly string[],
  shot: INarcGuidedShot,
): boolean {
  const { attackerTeamId, weapon, ammoState } = shot;
  if (
    attackerTeamId === undefined ||
    shot.targetEcmProtected === true ||
    !teams.includes(attackerTeamId) ||
    !isNarcCompatibleMissileWeapon(textOf(weapon))
  ) {
    return false;
  }
  const bin =
    ammoState &&
    findAvailableAmmoBin(
      ammoState,
      weapon.ammoWeaponType ?? weapon.name ?? weapon.id,
      weapon.id,
    );
  return !bin || missileRoundsTake(bin.binId, bin.munition, 'narc-capable');
}

/**
 * -1 for Narc-capable missiles homing on the team's iNarc pod
 * (ComputeToHit.java:340-354 and 965-968).
 */
export function iNarcHomingModifier(
  shot: INarcGuidedShot & { readonly homingTeams: readonly string[] },
): IToHitModifierDetail | null {
  return followsPodOf(shot.homingTeams, shot)
    ? { name: 'iNARC Homing', value: -1, source: 'equipment' }
    : null;
}

/** Whether this battle plays the Core rule for Narc pods. */
export function narcHelpsToHit(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(NARC_TO_HIT) === true;
}

/**
 * The Core rule's -1 for missiles fired directly at a target with the team's
 * Narc or iNarc pod (ComputeToHit.java:1734-1744, CoreRulesAmmo.java:75-77).
 * Total Warfare gives none (TWRulesAmmo.java:97). An iNarc pod's own -1 above
 * holds under either rule.
 */
export function narcPodModifier(
  shot: INarcGuidedShot & {
    readonly markedTeams: readonly string[];
    readonly isIndirect: boolean;
    readonly ruleOn: boolean;
  },
): IToHitModifierDetail | null {
  return shot.ruleOn && !shot.isIndirect && followsPodOf(shot.markedTeams, shot)
    ? { name: 'Narc Pod (Core Rule)', value: -1, source: 'equipment' }
    : null;
}

/** What Narc and iNarc pods do to one shot on a session's board, as to-hit
 * modifiers: the haywire +1 of the shooter and the pods on the target. */
export function boardNarcPodModifiers(
  units: Readonly<Record<string, IUnitGameState>>,
  attackerId: string,
  targetId: string,
  weapon: IMarkingWeapon,
  shot: {
    readonly isIndirect: boolean;
    readonly optionalRules: readonly string[] | undefined;
  },
): IToHitModifierDetail[] {
  const attacker = units[attackerId];
  const target = units[targetId];
  const haywire = iNarcHaywireModifier(attacker);
  const own = haywire ? [haywire] : [];
  if (!attacker || !target) return own;
  const homingTeams = iNarcHomingTeams(target);
  const markedTeams = narcPodTeams(target);
  if (!markedTeams.length) return own;
  const guided = {
    attackerTeamId: attacker.side,
    targetEcmProtected: getECMProtectedFlag(
      target.position,
      target.side,
      attacker.side,
      electronicWarfareFromUnits(units),
    ),
    weapon,
    ammoState: usableAmmo(attacker),
  };
  return [
    ...own,
    iNarcHomingModifier({ ...guided, homingTeams }),
    narcPodModifier({
      ...guided,
      markedTeams,
      isIndirect: shot.isIndirect,
      ruleOn: narcHelpsToHit(shot.optionalRules),
    }),
  ].filter((modifier) => modifier !== null);
}
