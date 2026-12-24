/**
 * Aerospace critical hits, as MegaMek 48fcb2f64 has them. The hit location
 * roll names what a critical would strike (Aero.java:1288-1469, or
 * SmallCraft.java:487-633 for a craft with sides); a second 2d6 of 8 or more
 * strikes it (Aero.java:1893-1900, TWGameManager.java:23150-23193), and
 * `TWGameManager.applyAeroCritical` (:21369-21895) says what that does.
 *
 * Landing gear, bombs, cargo, doors, docking collars, the K-F boom, life
 * support and thrusters have nothing to act on in this game: they are
 * recorded and change nothing. The tables for hits from above or below are
 * not here, since no shot here comes that way.
 */

import type { IAmmoSlotState, IUnitGameState } from '@/types/gameplay';

import type { AerospaceArc } from '../../../types/unit/AerospaceInterfaces';

import { binsFeedingWeapon } from '../ammoTracking/state';
import { selectSlotFromLocation } from '../criticalHitResolution/selection';
import {
  defaultD6Roller,
  dicePair,
  roll2d6,
  type D6Roller,
} from '../diceTypes';
import { hasQuirk, UNIT_QUIRK_IDS } from '../quirkModifiers';
import {
  type IEdgeSpend,
  spendAircraftEdge,
} from '../spaModifiers/edgeTriggers';
import { explosionDamageNow } from '../weaponExplosion';
import {
  AerospaceEventType,
  type AerospaceComponent,
  type AerospaceEvent,
} from './events';
import {
  AerospaceAttackDirection,
  hasSides,
  type IAerospaceCombatState,
  engineIsGone,
} from './state';

// ============================================================================
// Types
// ============================================================================

export type AerospaceCritCategory = 'none' | AerospaceComponent;

/** The hit location roll of the hit that calls for the critical. */
export interface IAerospaceLocationRoll {
  readonly direction: AerospaceAttackDirection;
  readonly total: number;
}

/** What a critical reads of the struck unit: its guns, pilot and CASE. */
export type IStruckAircraft = Partial<
  Pick<
    IUnitGameState,
    | 'abilities'
    | 'ammoState'
    | 'caseProtection'
    | 'componentDamage'
    | 'destroyedEquipment'
    | 'edgePointsRemaining'
    | 'jammedWeapons'
    | 'unitQuirks'
    | 'weaponFirepowerById'
  >
>;

export interface IAerospaceCriticalResult {
  readonly state: IAerospaceCombatState;
  readonly rolled: boolean;
  readonly rollTotal: number;
  readonly dice: readonly [number, number];
  readonly category: AerospaceCritCategory;
  readonly events: readonly AerospaceEvent[];
  /** The gun destroyed, with the structure its explosion took. */
  readonly gun?: {
    readonly id: string;
    readonly name: string;
    readonly explosion?: number;
  };
  /** The ammunition of a struck gun that blew up in place of the gun. */
  readonly ammunition?: IAmmoSlotState;
  /** Edge spent on another roll. */
  readonly edge?: IEdgeSpend;
  /** Set when the pilot takes a hit, with what did it. */
  readonly pilotHit?: 'crew_critical' | 'ammo_explosion';
}

export interface IResolveAerospaceCriticalHitParams {
  readonly unitId: string;
  readonly arc: AerospaceArc;
  readonly state: IAerospaceCombatState;
  readonly location: IAerospaceLocationRoll;
  /** Without it there is no gun to destroy and no quirk or implant. */
  readonly unit?: IStruckAircraft;
  readonly diceRoller?: D6Roller;
}

// ============================================================================
// What each location roll puts at risk
// ============================================================================

/** The results for the location rolls 2 to 12, in order. */
type CritTable = Readonly<
  Record<AerospaceAttackDirection, readonly AerospaceComponent[]>
>;

const FIGHTER_SIDE: readonly AerospaceComponent[] = [
  'weapon',
  'gear',
  'sensor',
  'crew',
  'weapon',
  'avionics',
  'bomb',
  'controlSurfaces',
  'engine',
  'gear',
  'weapon',
];

const FIGHTER_TABLE: CritTable = {
  [AerospaceAttackDirection.FRONT]: [
    'weapon',
    'sensor',
    'heatSink',
    'weapon',
    'avionics',
    'controlSurfaces',
    'fcs',
    'weapon',
    'heatSink',
    'gear',
    'weapon',
  ],
  [AerospaceAttackDirection.SIDE_LEFT]: FIGHTER_SIDE,
  [AerospaceAttackDirection.SIDE_RIGHT]: FIGHTER_SIDE,
  [AerospaceAttackDirection.REAR]: [
    'weapon',
    'heatSink',
    'fuel',
    'weapon',
    'engine',
    'controlSurfaces',
    'engine',
    'weapon',
    'fuel',
    'heatSink',
    'weapon',
  ],
};

/** A small craft's side table, whose thruster is that side's. */
function smallCraftSide(
  thruster: AerospaceComponent,
): readonly AerospaceComponent[] {
  return [
    'weapon',
    'fcs',
    'sensor',
    thruster,
    'cargo',
    'weapon',
    'door',
    thruster,
    'avionics',
    'engine',
    'weapon',
  ];
}

const SMALL_CRAFT_TABLE: CritTable = {
  [AerospaceAttackDirection.FRONT]: [
    'crew',
    'avionics',
    'weapon',
    'rightThruster',
    'fcs',
    'weapon',
    'controlSurfaces',
    'leftThruster',
    'weapon',
    'sensor',
    'kfBoom',
  ],
  [AerospaceAttackDirection.SIDE_LEFT]: smallCraftSide('leftThruster'),
  [AerospaceAttackDirection.SIDE_RIGHT]: smallCraftSide('rightThruster'),
  [AerospaceAttackDirection.REAR]: [
    'lifeSupport',
    'controlSurfaces',
    'weapon',
    'door',
    'engine',
    'weapon',
    'dockCollar',
    'door',
    'weapon',
    'gear',
    'fuel',
  ],
};

/** What a critical would strike after this hit location roll. */
export function aerospaceCritForLocation(
  state: Pick<IAerospaceCombatState, 'armorByArc'>,
  { direction, total }: IAerospaceLocationRoll,
): AerospaceComponent {
  const table = hasSides(state) ? SMALL_CRAFT_TABLE : FIGHTER_TABLE;
  const result = table[direction][total - 2];
  if (!result) throw new RangeError(`Not a 2d6 location roll: ${total}`);
  return result;
}

// ============================================================================
// Apply a lasting result to state
// ============================================================================

const lastingAppliers: Partial<
  Record<
    AerospaceCritCategory,
    (state: IAerospaceCombatState) => IAerospaceCombatState
  >
> = {
  avionics: (state) => ({
    ...state,
    avionicsDamaged: true,
    avionicsHits: (state.avionicsHits ?? (state.avionicsDamaged ? 1 : 0)) + 1,
  }),
  sensor: (state) => ({ ...state, sensorHits: (state.sensorHits ?? 0) + 1 }),
  fcs: (state) => ({ ...state, fcsHits: (state.fcsHits ?? 0) + 1 }),
  engine: (state) => {
    const hit = { ...state, engineHits: (state.engineHits ?? 0) + 1 };
    // TWGameManager.java:21845-21858: the last hit destroys the aircraft.
    return engineIsGone(hit) ? { ...hit, destroyed: true } : hit;
  },
  // Only for hits recorded before this table: a control hit cost a point of
  // thrust then. Now it calls for a control roll and nothing more.
  controlSurfaces: (state) => ({
    ...state,
    thrustPenalty: state.thrustPenalty + 1,
  }),
};

/** What a damaged system does, when it is hit and when it is carried on. */
export function applyAerospaceCritical(
  state: IAerospaceCombatState,
  category: AerospaceCritCategory,
): IAerospaceCombatState {
  return lastingAppliers[category]?.(state) ?? state;
}

// ============================================================================
// Resolve
// ============================================================================

/**
 * The working gun of `arc` that a weapon critical destroys, each as likely as
 * any other (TWGameManager.java:21648-21676). Battles recorded before guns
 * had names and arcs offer none.
 */
function pickGun(
  unit: IStruckAircraft,
  arc: AerospaceArc,
  roller: D6Roller,
): { readonly id: string; readonly name: string } | null {
  const gone = new Set([
    ...(unit.componentDamage?.weaponsDestroyed ?? []),
    ...(unit.destroyedEquipment ?? []),
  ]);
  const guns = Object.entries(unit.weaponFirepowerById ?? {}).flatMap(
    ([id, gun]) =>
      gun.arc === arc && gun.name && !gone.has(id)
        ? [{ id, name: gun.name }]
        : [],
  );
  return selectSlotFromLocation(guns, roller, () => true);
}

/**
 * The structure a destroyed gun's explosion takes: a tenth, at least 1
 * (TWGameManager.java:24575-24583), halved by CASE anywhere on the aircraft
 * (TWDamageManager.java:1418-1425, Aero.java:1951-1961). It skips the armor.
 */
function structureLost(damage: number, unit: IStruckAircraft): number {
  const tenth = Math.max(1, Math.floor(damage / 10));
  return Object.keys(unit.caseProtection ?? {}).length > 0
    ? Math.floor(tenth / 2)
    : tenth;
}

/** Implants that shrug off a crew hit (TWGameManager.java:21484-21494). */
const CREW_HIT_IGNORED = ['dermal_armor', 'dermal_camo_armor', 'tsm_implant'];

/** A crew member's wound, unless an implant takes it. */
function crewHit(unit: IStruckAircraft): IAerospaceCriticalResult['pilotHit'] {
  return unit.abilities?.some((id) => CREW_HIT_IGNORED.includes(id))
    ? undefined
    : 'crew_critical';
}

interface IBlastRoll {
  readonly explodes: boolean;
  readonly edge?: IEdgeSpend;
}

/** A 2d6 of `target` or more explodes, unless Edge rolls lower (:21440-21462). */
function rollBlast(
  unit: IStruckAircraft,
  target: number,
  roller: D6Roller,
): IBlastRoll {
  if (roll2d6(roller).total < target) return { explodes: false };
  const edge = spendAircraftEdge(unit, 'edge_when_aero_explosion');
  return edge
    ? { explodes: roll2d6(roller).total >= target, edge }
    : { explodes: true };
}

/** A fuel tank hit explodes on 10+, 8+ with fragile tanks (:21427-21479). */
function fuelBlast(unit: IStruckAircraft, roller: D6Roller): IBlastRoll {
  return rollBlast(
    unit,
    hasQuirk(unit.unitQuirks ?? [], UNIT_QUIRK_IDS.FRAGILE_FUEL) ? 8 : 10,
    roller,
  );
}

interface IStruckGun {
  readonly gun: { readonly id: string; readonly name: string } | null;
  /** What explodes does this much, before a tenth of it is taken. */
  readonly damage: number;
  readonly ammunition?: IAmmoSlotState;
  readonly edge?: IEdgeSpend;
}

/**
 * What a weapon critical does. The ammunition of a gun that needs some blows
 * up on 10+ and leaves the gun; a gun that explodes by itself does so, and
 * Edge picks another gun first (TWGameManager.java:21736-21791).
 */
function strikeGun(
  unit: IStruckAircraft,
  arc: AerospaceArc,
  roller: D6Roller,
): IStruckGun {
  const gun = pickGun(unit, arc, roller);
  if (!gun) return { gun, damage: 0 };
  const needsAmmunition =
    unit.weaponFirepowerById?.[gun.id]?.ammoType !== undefined;
  const blast = needsAmmunition ? rollBlast(unit, 10, roller) : undefined;
  if (blast?.explodes) {
    const ammunition = binsFeedingWeapon(unit.ammoState ?? {}, gun).find(
      ({ isExplosive, remainingRounds }) => isExplosive && remainingRounds > 0,
    );
    const damage = ammunition
      ? ammunition.remainingRounds * (ammunition.damagePerRound ?? 1)
      : 0;
    return { gun: null, damage, ammunition, edge: blast.edge };
  }
  const now = blast?.edge ? { ...unit, ...blast.edge } : unit;
  const edge =
    explosionDamageNow(gun.id, gun.name, unit) > 0
      ? spendAircraftEdge(now, 'edge_when_aero_explosion')
      : undefined;
  const struck = edge ? (pickGun(unit, arc, roller) ?? gun) : gun;
  return {
    gun: struck,
    damage: explosionDamageNow(struck.id, struck.name, unit),
    edge: edge ?? blast?.edge,
  };
}

export function resolveAerospaceCriticalHit(
  params: IResolveAerospaceCriticalHitParams,
): IAerospaceCriticalResult {
  const { unitId, arc, unit = {} } = params;
  const roller: D6Roller = params.diceRoller ?? defaultD6Roller;
  const roll = roll2d6(roller);
  const category: AerospaceCritCategory =
    roll.total >= 8
      ? aerospaceCritForLocation(params.state, params.location)
      : 'none';
  const rolled = {
    rolled: true,
    rollTotal: roll.total,
    dice: dicePair(roll),
    category,
  };
  if (category === 'none')
    return { ...rolled, state: params.state, events: [] };

  // A control hit now only calls for a roll (:21414-21425).
  let state =
    category === 'controlSurfaces'
      ? params.state
      : applyAerospaceCritical(params.state, category);
  const { gun, damage, ammunition, edge }: IStruckGun =
    category === 'weapon'
      ? strikeGun(unit, arc, roller)
      : { gun: null, damage: 0 };
  const events: AerospaceEvent[] = [
    {
      type: AerospaceEventType.COMPONENT_DESTROYED,
      unitId,
      component: category,
      arc,
      ...(gun && { weaponId: gun.id, weaponName: gun.name }),
      ...(category === 'controlSurfaces' && {
        noLastingDamage: true as const,
      }),
    },
  ];

  let pilotHit = category === 'crew' ? crewHit(unit) : undefined;
  let explosion: number | undefined;
  if (damage > 0) {
    explosion = structureLost(damage, unit);
    // TWGameManager.java:24640-24662: the pilot is hit whatever CASE saves.
    pilotHit = 'ammo_explosion';
    const previousSI = state.currentSI;
    const newSI = Math.max(0, previousSI - explosion);
    if (newSI < previousSI) {
      state = { ...state, currentSI: newSI };
      events.push({
        type: AerospaceEventType.SI_REDUCED,
        unitId,
        previousSI,
        newSI,
        damageApplied: previousSI - newSI,
      });
    }
  }

  const fuel = category === 'fuel' ? fuelBlast(unit, roller) : undefined;
  const blewUp = fuel?.explodes === true;
  if (blewUp) state = { ...state, currentSI: 0, destroyed: true };
  if (state.destroyed && !params.state.destroyed) {
    events.push({
      type: AerospaceEventType.UNIT_DESTROYED,
      unitId,
      cause: blewUp ? 'fuel_explosion' : 'engine_destroyed',
    });
  }

  return {
    ...rolled,
    state,
    events,
    ...(gun && {
      gun: { ...gun, ...(explosion !== undefined && { explosion }) },
    }),
    ...(ammunition && { ammunition }),
    ...((edge ?? fuel?.edge) && { edge: edge ?? fuel?.edge }),
    ...(pilotHit && { pilotHit }),
  };
}
