/**
 * Aerospace critical hits, as MegaMek 48fcb2f64 has them. The hit location
 * roll names what a critical would strike (Aero.java:1288-1469, or
 * SmallCraft.java:487-633 for a craft with sides); a second 2d6 of 8 or more
 * strikes it (Aero.java:1893-1900, TWGameManager.java:23150-23193), and
 * `TWGameManager.applyAeroCritical` (:21369-21895) says what that does.
 *
 * Landing gear and thrusters count when it takes off (`takeOff.ts`). Bombs,
 * cargo, doors, docking collars, the K-F boom and life support have nothing
 * to act on in this game: they are recorded and change nothing. The tables for hits from above or below are
 * not here, since no shot here comes that way.
 */

import type { IUnitGameState } from '@/types/gameplay';

import type { AerospaceArc } from '../../../types/unit/AerospaceInterfaces';

import { autocannonHolds } from '../autocannonHolds';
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
    | 'coreAutocannonHits'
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
  /** The gun struck, with the structure its explosion took. */
  readonly gun?: {
    readonly id: string;
    readonly name: string;
    readonly explosion?: number;
    /** It takes the hit and still works. */
    readonly holds?: true;
  };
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
  /** What the hit adds to the roll. */
  readonly modifier?: number;
  /** Without it there is no gun to destroy and no quirk or implant. */
  readonly unit?: IStruckAircraft;
  readonly diceRoller?: D6Roller;
}

// What each location roll puts at risk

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

// Apply a lasting result to state

const thrusterHit = (state: IAerospaceCombatState): IAerospaceCombatState => ({
  ...state,
  thrusterHits: (state.thrusterHits ?? 0) + 1,
});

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
  gear: (state) => ({ ...state, gearHit: true }),
  leftThruster: thrusterHit,
  rightThruster: thrusterHit,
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

// Resolve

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
 * What an explosion aboard takes off the structure: half with CASE anywhere on
 * the aircraft (TWDamageManager.java:1418-1425, Aero.java:1951-1961). It skips
 * the armor.
 */
export function halvedByCase(
  damage: number,
  unit: Pick<IStruckAircraft, 'caseProtection'>,
): number {
  return Object.keys(unit.caseProtection ?? {}).length > 0
    ? Math.floor(damage / 2)
    : damage;
}

/**
 * The structure a destroyed gun's explosion takes: a tenth, at least 1
 * (TWGameManager.java:24575-24583).
 */
function structureLost(damage: number, unit: IStruckAircraft): number {
  return halvedByCase(Math.max(1, Math.floor(damage / 10)), unit);
}

/** Implants that shrug off a crew hit (TWGameManager.java:21484-21494). */
const CREW_HIT_IGNORED = ['dermal_armor', 'dermal_camo_armor', 'tsm_implant'];

/** A crew member's wound, unless an implant takes it. */
function crewHit(unit: IStruckAircraft): IAerospaceCriticalResult['pilotHit'] {
  return unit.abilities?.some((id) => CREW_HIT_IGNORED.includes(id))
    ? undefined
    : 'crew_critical';
}

/**
 * A fuel tank hit explodes on 10+, 8+ with fragile tanks, unless Edge rolls
 * lower (:21427-21479).
 */
function fuelBlast(
  unit: IStruckAircraft,
  roller: D6Roller,
): { readonly explodes: boolean; readonly edge?: IEdgeSpend } {
  const target = hasQuirk(unit.unitQuirks ?? [], UNIT_QUIRK_IDS.FRAGILE_FUEL)
    ? 8
    : 10;
  if (roll2d6(roller).total < target) return { explodes: false };
  const edge = spendAircraftEdge(unit, 'edge_when_aero_explosion');
  return edge
    ? { explodes: roll2d6(roller).total >= target, edge }
    : { explodes: true };
}

/**
 * The gun a weapon critical takes; Edge picks once more when it would explode
 * (:21777-21791). MegaMek's roll for the gun's ammunition is an option that is
 * off by default (GameOptions.java:306) and is not here.
 */
function strikeGun(
  unit: IStruckAircraft,
  arc: AerospaceArc,
  roller: D6Roller,
): {
  readonly gun: ReturnType<typeof pickGun>;
  readonly edge?: IEdgeSpend;
} {
  const gun = pickGun(unit, arc, roller);
  const edge =
    gun && explosionDamageNow(gun.id, gun.name, unit) > 0
      ? spendAircraftEdge(unit, 'edge_when_aero_explosion')
      : undefined;
  return edge ? { gun: pickGun(unit, arc, roller), edge } : { gun };
}

export function resolveAerospaceCriticalHit(
  params: IResolveAerospaceCriticalHitParams,
): IAerospaceCriticalResult {
  const { unitId, arc, unit = {} } = params;
  const roller: D6Roller = params.diceRoller ?? defaultD6Roller;
  const roll = roll2d6(roller);
  const category: AerospaceCritCategory =
    roll.total + (params.modifier ?? 0) >= 8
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
  const fuel = category === 'fuel' ? fuelBlast(unit, roller) : undefined;
  const { gun, edge = fuel?.edge }: Partial<ReturnType<typeof strikeGun>> =
    category === 'weapon' ? strikeGun(unit, arc, roller) : {};
  const holds = !!gun && autocannonHolds(unit, gun);
  const events: AerospaceEvent[] = holds
    ? []
    : [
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
  // Also one that holds: it explodes before the rule clears its hit
  // (TWGameManager.java:21787-21806).
  const damage = gun ? explosionDamageNow(gun.id, gun.name, unit) : 0;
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
      gun: {
        ...gun,
        ...(explosion !== undefined && { explosion }),
        ...(holds && { holds }),
      },
    }),
    ...(edge && { edge }),
    ...(pilotHit && { pilotHit }),
  };
}
