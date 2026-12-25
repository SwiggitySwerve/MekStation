/**
 * Unified `unitStateToToken` projection adapter.
 *
 * This is the single
 * shared call-site that converts `IUnitGameState` into `IUnitToken` for
 * tactical-map and spectator-view rendering. It narrows on
 * `IUnitGameState.combatState.kind` and projects per-type fields
 * (`altitude`, `infantryCount`, `trooperCount`, `protoCount`, `isGlider`,
 * `hasMainGun`) into the token. The fog-of-war redaction branch lives here
 * as a single early-return so per-type fields never leak through `lastKnown`
 * projections to a hidden enemy.
 *
 * Replaces the two divergent inline copies that used to live in
 * `GameplayLayout.tsx` (line 181) and `SpectatorViewPanels.tsx` (line 19).
 */

import type {
  GameSide,
  IMechToken,
  IUnitGameState,
  IVehicleToken,
  IUnitToken,
  IUnitTokenBase,
} from '@/types/gameplay';

import { BATTLEMECH_TONNAGE } from '@/services/construction/constructionConstants';
import { getWeightClass, type WeightClass } from '@/types/enums/WeightClass';
import { TokenUnitType, VehicleMotionType } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { getSurvivingTroopers as baSurvivingTroopers } from '@/utils/gameplay/battlearmor/state';
import { chainWhipPartnerId } from '@/utils/gameplay/chainWhipHold';
import {
  frontTurretFacingOf,
  hasAvailableTurret,
  hasTwoTurrets,
} from '@/utils/gameplay/vehicleFiringArc';
import {
  attackerArcContextFromUnitState,
  onlyMainGunTurns,
  resolveAttackerTorsoFacing,
} from '@/utils/gameplay/weaponMountFiringArc';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import { unitDesignation } from './unitDesignation';

const VEHICLE_MOTION_TYPE_BY_GROUND_MOTION: Readonly<
  Record<GroundMotionType, VehicleMotionType>
> = {
  [GroundMotionType.WHEELED]: VehicleMotionType.Wheeled,
  [GroundMotionType.HOVER]: VehicleMotionType.Hover,
  [GroundMotionType.VTOL]: VehicleMotionType.VTOL,
  [GroundMotionType.NAVAL]: VehicleMotionType.Naval,
  [GroundMotionType.HYDROFOIL]: VehicleMotionType.Naval,
  [GroundMotionType.SUBMARINE]: VehicleMotionType.Naval,
  [GroundMotionType.WIGE]: VehicleMotionType.WiGE,
  [GroundMotionType.TRACKED]: VehicleMotionType.Tracked,
  [GroundMotionType.RAIL]: VehicleMotionType.Tracked,
  [GroundMotionType.MAGLEV]: VehicleMotionType.Tracked,
};

const VEHICLE_MOTION_TYPE_BY_KEY: Readonly<Record<string, VehicleMotionType>> =
  Object.fromEntries(
    Object.entries(VEHICLE_MOTION_TYPE_BY_GROUND_MOTION).map(([key, value]) => [
      key.toLowerCase().replace(/[^a-z0-9]/g, ''),
      value,
    ]),
  );

const FALLBACK_TOKEN_TYPE_BY_UNIT_TYPE_KEY: Readonly<
  Record<string, Exclude<TokenUnitType, TokenUnitType.Mech>>
> = {
  vehicle: TokenUnitType.Vehicle,
  combatvehicle: TokenUnitType.Vehicle,
  vtol: TokenUnitType.Vehicle,
  supportvtol: TokenUnitType.Vehicle,
  supportvehicle: TokenUnitType.Vehicle,
  tank: TokenUnitType.Vehicle,
  supporttank: TokenUnitType.Vehicle,
  largesupporttank: TokenUnitType.Vehicle,
  superheavytank: TokenUnitType.Vehicle,
  largesupportvehicle: TokenUnitType.Vehicle,
  aerospace: TokenUnitType.Aerospace,
  aerospacefighter: TokenUnitType.Aerospace,
  conventionalfighter: TokenUnitType.Aerospace,
  convfighter: TokenUnitType.Aerospace,
  fixedwingsupport: TokenUnitType.Aerospace,
  smallcraft: TokenUnitType.Aerospace,
  dropship: TokenUnitType.Aerospace,
  jumpship: TokenUnitType.Aerospace,
  warship: TokenUnitType.Aerospace,
  spacestation: TokenUnitType.Aerospace,
  infantry: TokenUnitType.Infantry,
  conventionalinfantry: TokenUnitType.Infantry,
  battlearmor: TokenUnitType.BattleArmor,
  protomech: TokenUnitType.ProtoMech,
  protomek: TokenUnitType.ProtoMech,
};

function normalizeLookupKey(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const normalized = value.toLowerCase().replace(/[^a-z0-9]/g, '');
  return normalized.length > 0 ? normalized : undefined;
}

function fallbackVehicleMotionType(
  unitTypeKey: string,
  motionType: string | undefined,
): VehicleMotionType | undefined {
  const motionKey = normalizeLookupKey(motionType);
  if (motionKey && motionKey in VEHICLE_MOTION_TYPE_BY_KEY) {
    return VEHICLE_MOTION_TYPE_BY_KEY[motionKey];
  }
  if (unitTypeKey === 'vtol' || unitTypeKey === 'supportvtol') {
    return VehicleMotionType.VTOL;
  }
  return undefined;
}

/** Preserve unknown mass outside the supported construction range. */
function isRepresentedMechTonnage(
  tonnage: number | undefined,
): tonnage is number {
  const { min, max, step } = BATTLEMECH_TONNAGE;
  return (
    tonnage !== undefined &&
    Number.isInteger(tonnage) &&
    tonnage % step === 0 &&
    tonnage >= min &&
    tonnage <= max
  );
}

/**
 * The size a BattleMech is drawn at: the weight class its tonnage implies.
 * Undefined for other unit types and for missing or unsupported tonnage, so
 * the sprite keeps its default medium size. Every map token builder uses this.
 */
export function mechWeightClass(
  unitType: string | undefined,
  tonnage: number | undefined,
): WeightClass | undefined {
  return isBattleMechLikeUnitType(unitType) && isRepresentedMechTonnage(tonnage)
    ? getWeightClass(tonnage)
    : undefined;
}

type MechMiniatureDescriptors = Pick<IMechToken, 'weightClass' | 'isQuad'>;

/**
 * Display-only sprite descriptors for a visible BattleMech: the weight class
 * its known tonnage implies and its represented quad flag. Unknown data adds
 * nothing, so the sprite keeps its documented medium-humanoid fallback.
 */
function mechMiniatureDescriptors(
  state: IUnitGameState,
  unitInfo: IUnitTokenInfo,
): MechMiniatureDescriptors {
  const unitType = state.unitType ?? unitInfo.unitType;
  if (!isBattleMechLikeUnitType(unitType)) return {};
  const weightClass = mechWeightClass(
    unitType,
    state.tonnage ?? unitInfo.tonnage,
  );
  return {
    ...(weightClass !== undefined ? { weightClass } : {}),
    ...(state.isQuad === true ? { isQuad: true } : {}),
  };
}

function fallbackTokenWithoutCombatState(
  base: IUnitTokenBase,
  state: IUnitGameState,
  fallbackUnitType: string | undefined,
  mech: MechMiniatureDescriptors,
): IUnitToken {
  const unitTypeKey = normalizeLookupKey(state.unitType ?? fallbackUnitType);
  const tokenType = unitTypeKey
    ? FALLBACK_TOKEN_TYPE_BY_UNIT_TYPE_KEY[unitTypeKey]
    : undefined;

  switch (tokenType) {
    case TokenUnitType.Vehicle: {
      const vehicleMotionType = fallbackVehicleMotionType(
        unitTypeKey!,
        state.motionType,
      );
      return {
        ...base,
        unitType: TokenUnitType.Vehicle,
        ...(vehicleMotionType !== undefined ? { vehicleMotionType } : {}),
      };
    }
    case TokenUnitType.Aerospace:
      // Altitude 0 matches isAirborneGameUnit(unit) === false when combatState is absent.
      return {
        ...base,
        unitType: TokenUnitType.Aerospace,
        altitude: 0,
      };
    case TokenUnitType.Infantry:
      return {
        ...base,
        unitType: TokenUnitType.Infantry,
        infantryCount: state.destroyed ? 0 : 1,
        platoonCount: 1,
      };
    case TokenUnitType.BattleArmor:
      return {
        ...base,
        unitType: TokenUnitType.BattleArmor,
        trooperCount: state.destroyed ? 0 : 1,
      };
    case TokenUnitType.ProtoMech:
      return {
        ...base,
        unitType: TokenUnitType.ProtoMech,
        protoCount: state.destroyed ? 0 : 1,
        isGlider: false,
        hasMainGun: false,
      };
    default:
      return { ...base, unitType: TokenUnitType.Mech, ...mech };
  }
}

/** Where a vehicle's turrets point, for the ones that still stand. */
export function vehicleTurretFacings(
  state: IUnitGameState,
): Pick<IVehicleToken, 'turretFacing' | 'frontTurretFacing'> {
  return {
    ...(hasAvailableTurret(state)
      ? { turretFacing: state.secondaryFacing ?? state.facing }
      : {}),
    ...(hasTwoTurrets(state)
      ? { frontTurretFacing: frontTurretFacingOf(state) }
      : {}),
  };
}

/**
 * Where a unit's torso points, only while it is turned away from the legs. A
 * vehicle has none: its turrets are `vehicleTurretFacings`.
 */
export function turnedTorsoFacing(
  unitId: string,
  state: IUnitGameState,
  unitType: string | undefined,
): Pick<IUnitTokenBase, 'secondaryFacing'> {
  if (state.combatState?.kind === 'vehicle') return {};
  const facing = ((Math.trunc(state.facing) % 6) + 6) % 6;
  const secondaryFacing = resolveAttackerTorsoFacing(
    attackerArcContextFromUnitState(unitId, state, { unitType }),
  );
  return secondaryFacing === facing ? {} : { secondaryFacing };
}

function vehicleAltitudeFromState(
  motionType: GroundMotionType,
  altitude: number | undefined,
): number | undefined {
  return motionType === GroundMotionType.VTOL ||
    motionType === GroundMotionType.WIGE
    ? altitude
    : undefined;
}

/**
 * Subset of `IUnitTokenBase` fog-projection fields that callers may layer onto
 * a token. These survive redaction (they ARE the redaction signal) — only the
 * per-type combat fields are stripped when `isHidden` is true. `facing`
 * replaces the live facing with the last observed one for a last-known contact.
 */
export type IFogProjection = Partial<
  Pick<
    IUnitTokenBase,
    'fogStatus' | 'lastKnownPosition' | 'sensorRange' | 'facing'
  >
>;

/**
 * Per-call selection / targeting flags derived from the caller's interaction
 * state. All optional so simple consumers (spectator view) can pass `{}`.
 */
export interface IUnitStateToTokenFlags {
  readonly isSelected?: boolean;
  readonly isValidTarget?: boolean;
  readonly isActiveTarget?: boolean;
  /** Composed-volley secondary target (attack-phase-intent-composer). */
  readonly isSecondaryTarget?: boolean;
  /** No-weapon-can-engage reason while composing (twist-aware). */
  readonly attackInfeasibleReason?: string;
  /** Unit whose activation it is in the current phase. */
  readonly isActiveUnit?: boolean;
}

/** Session-side display facts for one unit. */
export interface IUnitTokenInfo {
  readonly name: string;
  /** The design alone when the full label also identifies a pilot. */
  readonly designName?: string;
  readonly side: GameSide;
  readonly playedBy?: 'computer';
  readonly unitType?: string;
  /** Session unit tonnage, used when the state carries none. */
  readonly tonnage?: number;
}

/**
 * Convert an `IUnitGameState` into the `IUnitToken` consumed by the tactical
 * map's per-type token components.
 *
 * @param unitId    Stable unit id (used as token identity).
 * @param state     The current per-unit state (carries `combatState` envelope).
 * @param unitInfo  Display name, side, type and tonnage, sourced from the
 *                  session's `IGameUnit`.
 * @param flags     Selection / target highlight flags. Defaults to all-false.
 * @param fog       Fog-projection layer (`fogStatus`, `lastKnownPosition`,
 *                  `sensorRange`, observed `facing`). Defaults to `{}`.
 * @param isHidden  When `true`, the fog branch redacts `combatState`-derived
 *                  per-type fields. Per-type renderers receive `undefined`
 *                  for `altitude`, `infantryCount`, `trooperCount`,
 *                  `protoCount`, `isGlider`, `hasMainGun`. Required so a
 *                  hidden enemy never leaks structure / trooper counts
 *                  through `lastKnown` snapshots.
 */
export function unitStateToToken(
  unitId: string,
  state: IUnitGameState,
  unitInfo: IUnitTokenInfo,
  flags: IUnitStateToTokenFlags = {},
  fog: IFogProjection = {},
  isHidden = false,
): IUnitToken {
  // A parenthesized pilot belongs in the full label, never in the initials.
  const designation = unitDesignation(
    unitInfo.designName ?? unitInfo.name,
    unitInfo.unitType,
  );

  // Project effective torso/secondary facing for standing BattleMechs without
  // mutating chassis `facing` (so token renderers keep body orientation intact
  // and combat projections resolve torso/arm vs leg arcs from one owner).
  // Hidden contacts and observed-facing fog snapshots never leak live twist.
  const torso =
    isHidden || fog.facing !== undefined
      ? {}
      : turnedTorsoFacing(unitId, state, unitInfo.unitType);

  // The shared base used by every variant. Typed as `IUnitTokenBase` so it
  // doesn't carry a `unitType` discriminator yet — each branch tags it below.
  const base: IUnitTokenBase = {
    unitId,
    name: unitInfo.name,
    ...(unitInfo.designName ? { designName: unitInfo.designName } : {}),
    side: unitInfo.side,
    ...(unitInfo.playedBy && { playedBy: unitInfo.playedBy }),
    position: state.position,
    facing: state.facing,
    ...torso,
    ...(state.mountFacings && !isHidden
      ? { mountFacings: state.mountFacings }
      : {}),
    ...(state.armsFlipped && !isHidden ? { armsFlipped: true } : {}),
    ...(chainWhipPartnerId(state) !== undefined && !isHidden
      ? { chainWhipGripped: true }
      : {}),
    isSelected: flags.isSelected ?? false,
    isValidTarget: flags.isValidTarget ?? false,
    isActiveTarget: flags.isActiveTarget ?? false,
    isSecondaryTarget: flags.isSecondaryTarget ?? false,
    attackInfeasibleReason: flags.attackInfeasibleReason,
    // An abandoned unit is a wreck; one out of sight does not give that away.
    isDestroyed: state.destroyed || (state.hasEjected === true && !isHidden),
    ...(flags.isActiveUnit ? { isActiveUnit: true } : {}),
    // Posture is visible information; a hidden contact keeps none.
    ...(state.prone && !isHidden ? { isProne: true } : {}),
    designation,
    ...fog,
  };

  // Fog redaction: hidden enemies expose ONLY the fog-projection fields
  // (lastKnown position / sensor ring). Per-type combat-derived fields are
  // never populated, so trooper counts / altitude / chassis flags can't leak.
  // Returned as the Mech variant — the safe default that exposes no per-type
  // fields, so a hidden contact's true chassis class can't leak.
  if (isHidden) {
    return { ...base, unitType: TokenUnitType.Mech };
  }

  const cs = state.combatState;
  if (cs === undefined) {
    // Miniature size and chassis are visible facts, so fogged contacts
    // (hidden or last-known) keep none of them.
    const mech =
      fog.fogStatus === undefined || fog.fogStatus === 'visible'
        ? mechMiniatureDescriptors(state, unitInfo)
        : {};
    return fallbackTokenWithoutCombatState(
      base,
      state,
      unitInfo.unitType,
      mech,
    );
  }

  switch (cs.kind) {
    case 'aero':
      return {
        ...base,
        unitType: TokenUnitType.Aerospace,
        altitude: cs.state.altitude,
        velocity: cs.state.currentVelocity,
      };
    case 'vehicle':
      return {
        ...base,
        unitType: TokenUnitType.Vehicle,
        vehicleMotionType:
          VEHICLE_MOTION_TYPE_BY_GROUND_MOTION[cs.state.motionType],
        altitude: vehicleAltitudeFromState(
          cs.state.motionType,
          cs.state.altitude,
        ),
        // An observed-facing snapshot does not leak where a turret points now,
        // nor who got on or off since.
        ...(fog.facing === undefined && {
          ...vehicleTurretFacings(state),
          ...(state.passengersAboard && {
            passengersAboard: state.passengersAboard,
          }),
        }),
      };
    case 'platoon':
      return {
        ...base,
        unitType: TokenUnitType.Infantry,
        infantryCount: cs.state.survivingTroopers,
        platoonCount: 1,
      };
    case 'squad':
      return {
        ...base,
        unitType: TokenUnitType.BattleArmor,
        trooperCount: baSurvivingTroopers(cs.state),
      };
    case 'proto':
      return {
        ...base,
        unitType: TokenUnitType.ProtoMech,
        // Single proto per IUnitGameState; the "point" abstraction (1-5
        // protos sharing a hex stack) is layered higher up. Surviving-proto
        // count is derived from the destroyed flag — destroyed === 0 alive.
        protoCount: cs.state.destroyed ? 0 : 1,
        isGlider: cs.state.chassisType === ProtoChassis.GLIDER,
        hasMainGun: cs.state.hasMainGun,
        ...(onlyMainGunTurns(state) ? { onlyMainGunTurns: true } : {}),
      };
  }
}
