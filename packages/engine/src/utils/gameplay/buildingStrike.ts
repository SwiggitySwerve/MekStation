/**
 * Punches, kicks, hand weapons, tools and clubs against a building next door.
 * The order is part of the unit's fire at that hex (hexAttack.ts); it strikes
 * in the melee phase and is the unit's melee for the turn. Rules:
 * hexTarget.RULES.md. MegaMek 48fcb2f64a1b.
 */
import type {
  IGameSession,
  IHexAttackDeclaredPayload,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
  IWeaponAttackData,
} from '@/types/gameplay';

import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';

import type { IPhysicalAttackContext } from './gameSessionPhysicalHelpers';

import { harmInfantryInBuilding } from './buildingCollapse';
import { isStrikeId, STRIKE_PREFIX } from './buildingStrikeOrder';
import { computeBuildingDamageTerrainChange } from './damageableCover';
import { d6RollerFromDice, type DiceRoller } from './diceTypes';
import { createTerrainChangedEvent } from './gameEvents';
import { createEventBase } from './gameEvents/base';
import { appendEvent } from './gameSessionEvents';
import {
  resolveRuntimePhysicalWeaponUsage,
  toPhysicalEligibilityWeaponUsage,
  type IWeaponLocationSource,
} from './gameSessionPhysicalWeaponUsage';
import { coordToKey, hexDistance } from './hexMath';
import { maximumBuildingHeight } from './lineOfSight.terrain';
import { limbsOfOrder } from './physicalAttacks/bothArms';
import { isPhysicalWeaponAttack } from './physicalAttacks/carriedWeapons';
import { elevationContextOf } from './physicalAttacks/elevation';
import { getEligiblePhysicalAttacks } from './physicalAttacks/eligibility';
import { legacyOrMekUnitType } from './physicalAttacks/restrictionValidationShared';
import {
  physicalAttackTypeLabel,
  type IPhysicalAttackOption,
  type PhysicalOrderLimb,
  type PhysicalAttackType,
} from './physicalAttacks/types';
import { effectiveSessionGrid } from './sessionTerrain';
import { terrainFeaturesFromString } from './terrainEncoding';
import { getUnitOperability } from './unitOperability';

/** Every roll meets it: a building next door is hit without one. */
const ALWAYS_HITS = 2;

/** Extra dice of a tool against a building (TWGameManager.java:29626-29645). */
const BUILDING_DICE: Partial<Record<PhysicalAttackType, number>> = {
  backhoe: 1,
  chainsaw: 1,
  'mining-drill': 1,
  'pile-driver': 1,
  'dual-saw': 2,
  'rock-cutter': 3,
  'wrecking-ball': 4,
};

const LIMB_NAMES: Readonly<Record<PhysicalOrderLimb, string>> = {
  leftArm: 'Left Arm',
  rightArm: 'Right Arm',
  leftLeg: 'Left Leg',
  rightLeg: 'Right Leg',
  leftTorso: 'Left Torso',
  rightTorso: 'Right Torso',
  centerTorso: 'Center Torso',
  bothArms: 'Both Arms',
};

const strikeId = (type: PhysicalAttackType, limb?: PhysicalOrderLimb) =>
  `${STRIKE_PREFIX}${type}:${limb ?? ''}`;

/** The blows of an ordered strike: a punch with both arms lands arm by arm. */
const blowsOfStrike = (id: string): readonly string[] =>
  id === strikeId('punch', 'bothArms')
    ? limbsOfOrder('bothArms').map((arm) => strikeId('punch', arm))
    : [id];

/** What each blow of the strike does on average, tools with their dice. */
export function averageBlows(
  strikes: readonly IBuildingStrike[],
  { id }: IBuildingStrike,
): readonly IBuildingStrike[] {
  return blowsOfStrike(id).flatMap((blow) =>
    strikes
      .filter((strike) => strike.id === blow)
      .map((strike) => ({
        ...strike,
        damage: strike.damage + 3.5 * strike.extraDice,
      })),
  );
}

/** One way to strike the building; `reasons` say why it cannot be used. */
export interface IBuildingStrike {
  readonly id: string;
  readonly name: string;
  readonly damage: number;
  /** Dice a tool adds to the damage. */
  readonly extraDice: number;
  readonly reasons: IPhysicalAttackOption['restrictionsFailed'];
}

function strikesBuildings(type: PhysicalAttackType): boolean {
  return type === 'punch' || type === 'kick' || isPhysicalWeaponAttack(type);
}

function strikeOf({
  attackType,
  limb,
  damage,
  restrictionsFailed,
}: IPhysicalAttackOption): IBuildingStrike {
  const label =
    attackType === 'punch'
      ? 'Punch'
      : attackType === 'kick'
        ? 'Kick'
        : physicalAttackTypeLabel(attackType);
  return {
    id: strikeId(attackType, limb),
    name: limb ? `${label} (${LIMB_NAMES[limb]})` : label,
    damage: damage.targetDamage,
    extraDice: BUILDING_DICE[attackType] ?? 0,
    reasons: restrictionsFailed,
  };
}

/**
 * The building as a melee target: something that stands still and is hit
 * without a roll, which the melee rules know as a gun emplacement
 * (PunchAttackAction.java:284-290, KickAttackAction.java:292-298,
 * ClubAttackAction.java:492-498).
 */
function buildingAsTarget(
  attacker: IUnitGameState,
  hex: IHexCoordinate,
): IUnitGameState {
  return {
    ...attacker,
    id: coordToKey(hex),
    side:
      attacker.side === GameSide.Player ? GameSide.Opponent : GameSide.Player,
    position: hex,
    unitType: 'GunEmplacement',
    combatState: undefined,
    lamAirMekAltitude: undefined,
    prone: false,
    hullDown: false,
  };
}

/** What a 'Mech can do in melee to the building in `hex`; empty for others. */
export function buildingStrikes(input: {
  readonly session: Pick<IGameSession, 'currentState' | 'config'> &
    Partial<Pick<IGameSession, 'units'>>;
  readonly grid: IHexGrid;
  readonly attackerId: string;
  readonly hex: IHexCoordinate;
  /** The attacker's, or what its own state says. */
  readonly tonnage: number | undefined;
  /** Weapons that fire this turn: their arms and legs do not strike. */
  readonly firedWeaponIds: readonly string[];
  readonly unitWeapons?: readonly IWeaponLocationSource[];
}): readonly IBuildingStrike[] {
  const { attackerId, grid, hex, session } = input;
  const attacker = session.currentState.units[attackerId];
  const tonnage = input.tonnage ?? attacker?.tonnage;
  const tile = grid.hexes.get(coordToKey(hex));
  const roster = session.units?.find(({ id }) => id === attackerId);
  const height = tile
    ? maximumBuildingHeight(terrainFeaturesFromString(tile.terrain))
    : 0;
  if (
    !attacker ||
    !tile ||
    tonnage === undefined ||
    height <= 0 ||
    !legacyOrMekUnitType(attacker.unitType) ||
    hexDistance(attacker.position, hex) !== 1
  )
    return [];
  const target = buildingAsTarget(attacker, hex);
  const usage = resolveRuntimePhysicalWeaponUsage({
    unit: { ...attacker, weaponsFiredThisTurn: input.firedWeaponIds },
    unitId: attackerId,
    weapons: input.unitWeapons,
  });
  return getEligiblePhysicalAttacks(attacker, target, {
    attackerTonnage: tonnage,
    attackerPilotingSkill: attacker.piloting ?? roster?.piloting ?? 5,
    optionalRules: session.config.optionalRules,
    ...toPhysicalEligibilityWeaponUsage(usage),
    attackerJumpedThisTurn: attacker.movementThisTurn === MovementType.Jump,
    // A one-story building ends at its base level (BuildingTarget.java:139-145).
    elevationContext: elevationContextOf(
      attacker,
      target,
      grid.hexes.get(coordToKey(attacker.position))?.elevation ?? 0,
      tile.elevation,
      height - 1,
    ),
  })
    .filter(({ attackType }) => strikesBuildings(attackType))
    .map(strikeOf);
}

/** The strike as the order records it. */
export function strikeShot(strike: IBuildingStrike): IWeaponAttackData {
  return {
    weaponId: strike.id,
    weaponName: strike.name,
    damage: strike.damage,
    heat: 0,
    toHitNumber: ALWAYS_HITS,
    modifiers: [
      {
        name: 'Adjacent building: automatic hit',
        value: ALWAYS_HITS,
        source: 'other',
      },
    ],
  };
}

function resolveStrike(
  session: IGameSession,
  { attackerId, hex, targetKind }: IHexAttackDeclaredPayload,
  weaponId: string,
  tonnage: number | undefined,
  diceRoller: DiceRoller,
  grid: IHexGrid | undefined,
): IGameSession {
  const board = effectiveSessionGrid(session, grid);
  const unit = session.currentState.units[attackerId];
  if (!board || !unit || !getUnitOperability(unit).canAct) return session;
  // Shot off or knocked down since the order, or the building is gone.
  const strike = buildingStrikes({
    session,
    grid: board,
    attackerId,
    hex,
    tonnage,
    firedWeaponIds: [],
  }).find(({ id }) => id === weaponId);
  if (!strike || strike.reasons.length) return session;

  const { turn } = session.currentState;
  const roll = diceRoller().total;
  const d6 = d6RollerFromDice(diceRoller);
  let { damage } = strike;
  for (let die = 0; die < strike.extraDice; die++) damage += d6();
  const struck = appendEvent(session, {
    ...createEventBase(
      session.id,
      session.events.length,
      GameEventType.HexAttackResolved,
      turn,
      GamePhase.PhysicalAttack,
      attackerId,
    ),
    payload: {
      attackerId,
      hex,
      targetKind,
      weaponId,
      weaponName: strike.name,
      roll,
      toHitNumber: ALWAYS_HITS,
      hit: true,
      damage,
      heat: 0,
      shotsFired: 0,
    },
  });
  const change = computeBuildingDamageTerrainChange({
    grid: board,
    coord: hex,
    damage,
    attackerId,
  });
  const damaged = change
    ? appendEvent(
        struck,
        createTerrainChangedEvent(
          struck.id,
          struck.events.length,
          turn,
          GamePhase.PhysicalAttack,
          change,
        ),
      )
    : struck;
  // It reaches the infantry inside (TWGameManager.java:12490, :12789, :13239).
  return harmInfantryInBuilding(
    damaged,
    {
      hex,
      attackerId,
      damage,
      weaponId,
      weaponName: strike.name,
      board,
    },
    d6,
  );
}

/**
 * Carry out the building strikes ordered this turn. Without one nothing is
 * rolled or appended.
 */
export function resolveBuildingStrikes(
  session: IGameSession,
  contexts: ReadonlyMap<string, IPhysicalAttackContext>,
  diceRoller: DiceRoller,
  grid: IHexGrid | undefined,
): IGameSession {
  const { turn } = session.currentState;
  return session.events
    .filter(
      (event) =>
        event.turn === turn && event.type === GameEventType.HexAttackDeclared,
    )
    .reduce((board, event) => {
      const declared = event.payload as IHexAttackDeclaredPayload;
      const strike = declared.weaponAttacks.find(({ weaponId }) =>
        isStrikeId(weaponId),
      );
      return (strike ? blowsOfStrike(strike.weaponId) : []).reduce(
        (struck, id) =>
          resolveStrike(
            struck,
            declared,
            id,
            contexts.get(declared.attackerId)?.attackerTonnage,
            diceRoller,
            grid,
          ),
        board,
      );
    }, session);
}
