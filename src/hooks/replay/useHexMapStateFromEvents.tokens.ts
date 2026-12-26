import type {
  IAerospaceToken,
  IBattleArmorToken,
  IDamageAppliedPayload,
  IGameUnit,
  IHexCoordinate,
  IInfantryToken,
  IMechToken,
  IProtoMechToken,
  IUnitToken,
  IVehicleToken,
} from '@/types/gameplay';
import type {
  ArmorPipState,
  ChassisArchetype,
} from '@/types/gameplay/UnitSpriteTypes';

import { unitDesignation } from '@/lib/battle-session/unitDesignation';
import { mechWeightClass } from '@/lib/battle-session/unitStateToToken';
import { Facing, TokenUnitType } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import {
  isTrooperLocation,
  openingTroopers,
  PLATOON_LOCATION,
} from '@/utils/gameplay/infantry/smallUnitLocations';

import type { CanonicalMechLocationCode } from './useHexMapStateFromEvents.pips';

import { normalizeStructureBaseline } from './useHexMapStateFromEvents.pips';

export interface UnitAccumulator {
  readonly unitId: string;
  readonly name: string;
  /** The short name on the counter. */
  readonly designation: string;
  readonly side: IGameUnit['side'];
  readonly unitType: TokenUnitType;
  readonly mechArchetype: ChassisArchetype;
  /** Drawn size; undefined when the recording holds no usable tonnage. */
  readonly weightClass?: IMechToken['weightClass'];
  readonly initialStructureByCode?: ReadonlyMap<
    CanonicalMechLocationCode,
    number
  >;
  position: IHexCoordinate;
  facing: Facing;
  /** The unit it rides in; it has no token of its own meanwhile. */
  carrierId?: string;
  isDestroyed: boolean;
  prone: boolean;
  currentHeat: number;
  pilotWounds: number;
  damagedLocations: ReadonlySet<string>;
  armorPipState?: ArmorPipState;
  turrets?: Pick<IVehicleToken, 'turretFacing' | 'frontTurretFacing'>;
  torso?: Pick<IUnitToken, 'secondaryFacing'>;
  perType?: {
    altitude?: number;
    trooperCount?: number;
    /** The squad's troopers who are dead, by location. */
    deadTroopers?: ReadonlySet<string>;
    infantryCount?: number;
    platoonCount?: number;
    protoCount?: number;
    isGlider?: boolean;
    hasMainGun?: boolean;
  };
}

const TOKEN_TYPE_BY_UNIT_TYPE: Readonly<
  Partial<Record<UnitType, TokenUnitType>>
> = {
  [UnitType.AEROSPACE]: TokenUnitType.Aerospace,
  [UnitType.CONVENTIONAL_FIGHTER]: TokenUnitType.Aerospace,
  [UnitType.SMALL_CRAFT]: TokenUnitType.Aerospace,
  [UnitType.DROPSHIP]: TokenUnitType.Aerospace,
  [UnitType.JUMPSHIP]: TokenUnitType.Aerospace,
  [UnitType.WARSHIP]: TokenUnitType.Aerospace,
  [UnitType.SPACE_STATION]: TokenUnitType.Aerospace,
  [UnitType.PROTOMECH]: TokenUnitType.ProtoMech,
  [UnitType.BATTLE_ARMOR]: TokenUnitType.BattleArmor,
  [UnitType.INFANTRY]: TokenUnitType.Infantry,
  [UnitType.VEHICLE]: TokenUnitType.Vehicle,
  [UnitType.VTOL]: TokenUnitType.Vehicle,
  [UnitType.BATTLEMECH]: TokenUnitType.Mech,
  [UnitType.OMNIMECH]: TokenUnitType.Mech,
  [UnitType.INDUSTRIALMECH]: TokenUnitType.Mech,
};

function tokenTypeFor(unitType: UnitType | undefined): TokenUnitType {
  return unitType
    ? (TOKEN_TYPE_BY_UNIT_TYPE[unitType] ?? TokenUnitType.Mech)
    : TokenUnitType.Mech;
}

export function seedAccumulator(unit: IGameUnit): UnitAccumulator {
  const tokenType = tokenTypeFor(unit.unitType);
  const initialStructureByCode =
    tokenType === TokenUnitType.Mech
      ? normalizeStructureBaseline(unit.structureByLocation)
      : undefined;
  const acc: UnitAccumulator = {
    unitId: unit.id,
    name: unit.name,
    designation: unitDesignation(unit.name, unit.unitType),
    side: unit.side,
    unitType: tokenType,
    mechArchetype: unit.isQuad === true ? 'quad' : 'humanoid',
    weightClass: mechWeightClass(unit.unitType, unit.tonnage),
    ...(initialStructureByCode !== undefined && { initialStructureByCode }),
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isDestroyed: false,
    prone: false,
    currentHeat: 0,
    pilotWounds: 0,
    damagedLocations: new Set<string>(),
  };

  switch (tokenType) {
    case TokenUnitType.Vehicle:
      // Only a unit recorded with its construction can be folded.
      if (unit.vehicleInit) acc.turrets = {};
      break;
    case TokenUnitType.Aerospace:
      acc.perType = {
        altitude: unit.aerospaceInit?.altitude ?? 0,
      };
      break;
    case TokenUnitType.BattleArmor:
      acc.perType = {
        trooperCount: openingTroopers(unit) ?? 1,
        deadTroopers: new Set(
          Object.entries(unit.campaignCondition?.structure ?? {})
            .filter(([place, left]) => left === 0 && isTrooperLocation(place))
            .map(([place]) => place),
        ),
      };
      break;
    case TokenUnitType.Infantry:
      acc.perType = {
        infantryCount: openingTroopers(unit) ?? 1,
        platoonCount: 1,
      };
      break;
    case TokenUnitType.ProtoMech:
      acc.perType = {
        protoCount: 1,
        isGlider: unit.protoMechInit?.chassisType === ProtoChassis.GLIDER,
        hasMainGun: unit.protoMechInit?.hasMainGun ?? false,
      };
      break;
    default:
      break;
  }

  return acc;
}

/**
 * A platoon's structure is its surviving troopers, so a hit sets its count. Of
 * a squad it notes who died; `TrooperKilled` brings the count.
 */
export function applyTrooperHit(
  acc: UnitAccumulator,
  {
    location,
    structureRemaining,
  }: Pick<IDamageAppliedPayload, 'location' | 'structureRemaining'>,
): void {
  if (location === PLATOON_LOCATION)
    acc.perType = { ...acc.perType, infantryCount: structureRemaining };
  else if (acc.perType?.deadTroopers && isTrooperLocation(location)) {
    const deadTroopers = new Set(acc.perType.deadTroopers);
    if (structureRemaining === 0) deadTroopers.add(location);
    else deadTroopers.delete(location);
    acc.perType = { ...acc.perType, deadTroopers };
  }
}

/** Sets the troopers a game master corrected, who may live again. */
export function correctTroopers(
  acc: UnitAccumulator,
  location: string,
  structure: number,
): void {
  const before = acc.perType?.deadTroopers?.size ?? 0;
  applyTrooperHit(acc, { location, structureRemaining: structure });
  const { deadTroopers, trooperCount } = acc.perType ?? {};
  if (deadTroopers && trooperCount !== undefined)
    acc.perType = {
      ...acc.perType,
      trooperCount: trooperCount + before - deadTroopers.size,
    };
}

export function accumulatorToToken(
  acc: UnitAccumulator,
  passengersAboard: number,
): IUnitToken {
  const base = {
    unitId: acc.unitId,
    name: acc.name,
    side: acc.side,
    position: acc.position,
    facing: acc.facing,
    ...acc.torso,
    isSelected: false,
    isValidTarget: false,
    isActiveTarget: false,
    isDestroyed: acc.isDestroyed,
    // Audit 2026-06-09 G (W5.1b): the accumulator's prone state was
    // write-only — UnitFell/UnitStood and posture-as-movement events
    // mutated it but the token never carried the result. Project it so
    // the replay viewer can render prone tokens.
    isProne: acc.prone,
    designation: acc.designation,
  } as const;

  switch (acc.unitType) {
    case TokenUnitType.Aerospace: {
      const token: IAerospaceToken = {
        ...base,
        unitType: TokenUnitType.Aerospace,
        altitude: acc.perType?.altitude ?? 0,
      };
      return token;
    }
    case TokenUnitType.Vehicle: {
      const token: IVehicleToken = {
        ...base,
        unitType: TokenUnitType.Vehicle,
        ...acc.turrets,
        ...(passengersAboard > 0 && { passengersAboard }),
      };
      return token;
    }
    case TokenUnitType.BattleArmor: {
      const token: IBattleArmorToken = {
        ...base,
        unitType: TokenUnitType.BattleArmor,
        trooperCount: acc.perType?.trooperCount ?? 1,
      };
      return token;
    }
    case TokenUnitType.Infantry: {
      const token: IInfantryToken = {
        ...base,
        unitType: TokenUnitType.Infantry,
        infantryCount: acc.perType?.infantryCount ?? 1,
        platoonCount: acc.perType?.platoonCount ?? 1,
      };
      return token;
    }
    case TokenUnitType.ProtoMech: {
      const token: IProtoMechToken = {
        ...base,
        unitType: TokenUnitType.ProtoMech,
        protoCount: acc.isDestroyed ? 0 : (acc.perType?.protoCount ?? 1),
        isGlider: acc.perType?.isGlider ?? false,
        hasMainGun: acc.perType?.hasMainGun ?? false,
      };
      return token;
    }
    case TokenUnitType.Mech:
    default: {
      const token: IMechToken = {
        ...base,
        unitType: TokenUnitType.Mech,
        ...(acc.weightClass !== undefined && { weightClass: acc.weightClass }),
        ...(acc.mechArchetype === 'quad' && { isQuad: true }),
        ...(acc.armorPipState !== undefined && {
          armorPipState: acc.armorPipState,
        }),
      };
      return token;
    }
  }
}
