import type { IGameUnit, IUnitGameState } from '@/types/gameplay';
/**
 * A unit as a side that does not own it may know it. Every field is listed
 * with the step that shows it, so a new one does not compile until somebody
 * decides. `never` is for what only the owner knows: orders and plans.
 */
import type { FogDetail, IFogContact } from '@/types/gameplay/FogView';

import { LockState, MovementType } from '@/types/gameplay';
import { FOG_DETAILS } from '@/types/gameplay/FogView';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';

type Shown = FogDetail | 'never';

const STATE_FIELDS = {
  id: 'contact',
  side: 'contact',
  position: 'contact',
  facing: 'contact',
  unitType: 'contact',
  destroyed: 'contact',
  hasRetreated: 'contact',
  capturedBy: 'contact',
  hasEjected: 'contact',
  lockState: 'contact',
  isAirborne: 'contact',
  boardId: 'contact',
  unitHeight: 'contact',
  lamAirMekAltitude: 'contact',
  // How it stands and moved, as anybody who sees it can tell. A shot at it
  // depends on these, so the shooter must know them.
  movementThisTurn: 'contact',
  hexesMovedThisTurn: 'contact',
  movedBackwardThisTurn: 'contact',
  sprintedThisTurn: 'contact',
  skiddedThisTurn: 'contact',
  isEvading: 'contact',
  evasionBonus: 'contact',
  prone: 'contact',
  isStuck: 'contact',
  hullDown: 'contact',
  isBracing: 'contact',
  isDodging: 'contact',
  shutdown: 'contact',
  infernoBurning: 'contact',
  isIlluminated: 'contact',
  // A shot at the unit counts it.
  ghostTargetCover: 'contact',
  // A light that is on is seen from afar, and a shot at the unit counts it.
  searchlight: 'contact',
  torsoTwist: 'contact',
  secondaryFacing: 'contact',
  controllerPlayerId: 'never',

  // What anybody sees of a unit they have recognised.
  tonnage: 'identified',
  motionType: 'identified',
  isQuad: 'identified',
  isTripod: 'identified',
  armsFlipped: 'identified',
  conversionMode: 'identified',
  convertedThisTurn: 'identified',
  mountFacings: 'identified',
  hasSearchlight: 'identified',
  terrainGear: 'identified',
  troopRooms: 'identified',
  // Whoever sees a carrier sees who rides in it.
  passengersAboard: 'contact',
  transportMass: 'exact',
  frontTurretOffset: 'identified',
  destroyedLocations: 'identified',
  destructionCause: 'identified',
  isSwarming: 'identified',
  swarmedByUnitId: 'identified',
  isPushing: 'identified',
  isMakingDFA: 'identified',
  isMakingDisplacementAttack: 'identified',
  displacementAttackTargetId: 'identified',
  targetedByDisplacementAttackerId: 'identified',
  carriedClub: 'identified',
  grappledUnitId: 'identified',
  isGrappleAttacker: 'identified',
  grappledThisRound: 'identified',
  cameOffHost: 'identified',
  grappleSide: 'identified',
  isChainWhipGrappled: 'identified',
  occupiedBuildingId: 'identified',
  isLoadingOrUnloadingCargo: 'identified',
  leftArmCarryingCargo: 'identified',
  rightArmCarryingCargo: 'identified',
  carriedGroundObjectIds: 'identified',
  infantryMounted: 'identified',
  infantryMountHeight: 'identified',
  weaponsFiredThisTurn: 'identified',
  isSpotting: 'identified',
  firedTag: 'identified',
  // Rough until exact: see `roughCondition`.
  armor: 'identified',
  structure: 'identified',
  // The design says what it starts with.
  startingArmor: 'identified',
  startingInternalStructure: 'identified',

  // The record sheet. How an aircraft flies is seen before: `seenFlight`.
  combatState: 'exact',
  heat: 'exact',
  externalHeatThisTurn: 'exact',
  pendingExternalHeat: 'exact',
  goingProne: 'contact',
  movingOnAfterFall: 'exact',
  roadBonusLost: 'exact',
  movementMpThisTurn: 'exact',
  movementMpLastTurn: 'exact',
  usedMechanicalJumpBoosterThisTurn: 'exact',
  gunnery: 'exact',
  piloting: 'exact',
  pilotSpas: 'exact',
  abilities: 'exact',
  gyroType: 'exact',
  standsWithoutHeat: 'exact',
  structureTypeByLocation: 'exact',
  unlikeLegsModifier: 'exact',
  airSeal: 'exact',
  cockpitType: 'exact',
  crewType: 'exact',
  heatSinks: 'exact',
  heatSinkType: 'exact',
  hasTSM: 'exact',
  hasIndustrialTSM: 'exact',
  hasIndustrialStructure: 'exact',
  hasMASC: 'exact',
  hasSupercharger: 'exact',
  hasDroneOS: 'exact',
  c3Equipment: 'exact',
  activeMASC: 'exact',
  activeSupercharger: 'exact',
  mascUsedThisTurn: 'exact',
  superchargerUsedThisTurn: 'exact',
  mascTurnsUsed: 'exact',
  superchargerTurnsUsed: 'exact',
  mascFailureLevelIncreasedLastTurn: 'exact',
  superchargerFailureLevelIncreasedLastTurn: 'exact',
  partialWingJumpBonus: 'exact',
  leftLegHasTalons: 'exact',
  rightLegHasTalons: 'exact',
  leftArmHasTalons: 'exact',
  rightArmHasTalons: 'exact',
  leftArmHasClaw: 'exact',
  rightArmHasClaw: 'exact',
  hasStealthArmor: 'exact',
  stealthArmorOn: 'exact',
  shieldModes: 'exact',
  shieldDamage: 'exact',
  hasRadicalHeatSinks: 'exact',
  radicalHeatSinksOn: 'exact',
  radicalHeatSinkUses: 'exact',
  radicalHeatSinkUsed: 'exact',
  radicalHeatSinkWentUp: 'exact',
  radicalHeatSinksFailed: 'exact',
  radicalHeatSinksDamagedInMovement: 'exact',
  coolingFlawActive: 'exact',
  hasBlueShield: 'exact',
  blueShieldOn: 'exact',
  blueShieldTurns: 'exact',
  blueShieldBurnedOut: 'exact',
  capacitorWeaponIds: 'exact',
  ppcCapacitors: 'exact',
  ecmMode: 'exact',
  variableRangeMode: 'exact',
  ghostTargetJamming: 'exact',
  ghostTargetSwitches: 'exact',
  manualShutdown: 'exact',
  ecmSuites: 'exact',
  activeProbes: 'exact',
  destroyedArtemisFcs: 'exact',
  destroyedEquipment: 'exact',
  ammo: 'exact',
  ammoState: 'exact',
  pilotWounds: 'exact',
  pilotExtraHits: 'exact',
  pilotToughness: 'exact',
  pilotConscious: 'exact',
  crewSeats: 'exact',
  crewSkills: 'exact',
  seatAtControls: 'exact',
  damageThisPhase: 'exact',
  componentDamage: 'exact',
  canUnstickByJumping: 'exact',
  hullDownEnteredBackwards: 'exact',
  empInterferenceTurns: 'exact',
  empShutdownTurns: 'exact',
  criticalSlotManifest: 'exact',
  armorTypeByLocation: 'exact',
  caseProtection: 'exact',
  pendingPSRs: 'exact',
  madeMovementAttackThisTurn: 'exact',
  weaponLocationById: 'exact',
  apolloWeaponIds: 'exact',
  weaponFirepowerById: 'exact',
  smallUnitWeaponsById: 'exact',
  edgePointsRemaining: 'exact',
  neuralInterfaceActive: 'exact',
  neuralInterfaceMode: 'exact',
  hasDNICockpitMod: 'exact',
  crewFatigue: 'exact',
  designatedWeaponType: 'exact',
  designatedWeaponCategory: 'exact',
  designatedRangeBracket: 'exact',
  designatedEnvironment: 'exact',
  designatedClusterWeaponType: 'exact',
  designatedUnitType: 'exact',
  pilotingWeather: 'exact',
  coreLegDamage: 'exact',
  coreLeglessImmobile: 'exact',
  coreBreachedLeg: 'exact',
  coreJamClearing: 'exact',
  coreAutocannonHits: 'exact',
  coreFlamers: 'exact',
  coreConsciousness: 'exact',
  gravity: 'exact',
  airConditions: 'exact',
  cowlDamage: 'exact',
  unitQuirks: 'exact',
  weaponQuirks: 'exact',
  initiativeHQBonus: 'exact',
  initiativeCommandBonus: 'exact',
  initiativeEquipment: 'exact',
  targetingComputerEquipment: 'exact',
  rotaryJams: 'exact',
  jammedWeapons: 'exact',
  jammedMounts: 'exact',
  autoEject: 'exact',
  commandsForce: 'exact',
  clanSensors: 'exact',
  narcedBy: 'exact',
  iNarcPods: 'exact',
  narcPods: 'exact',
  tagDesignated: 'exact',
  taggedBy: 'exact',
  shock: 'exact',
  impHits: 'exact',
  impHitsLastTurn: 'exact',
  nonFusionEngine: 'exact',

  pendingAction: 'never',
  pendingStealthArmorOn: 'never',
  pendingBlueShieldOn: 'never',
  crewSwap: 'never',
  pendingECMMode: 'never',
  ghostTargetOrders: 'never',
  pendingGhostTargetSwitches: 'never',
  pendingVariableRangeMode: 'never',
  pendingPods: 'never',
  pendingConversionStepCount: 'never',
  pendingConversionMpCost: 'never',
  pendingAltitudeControlStepCount: 'never',
  pendingAltitudeControlMpCost: 'never',
  clearingJams: 'never',
  layingCharges: 'never',
  minelaying: 'never',
  mineDispensers: 'never',
  sitsOutPhase: 'never',
  designatedTargetId: 'never',
  spotTargetId: 'never',
  isRetreating: 'never',
  isWithdrawing: 'never',
  crippledInTurn: 'never',
  retreatTargetEdge: 'never',
} as const satisfies Record<keyof IUnitGameState, Shown>;

const ROSTER_FIELDS = {
  id: 'contact',
  side: 'contact',
  unitType: 'contact',
  isAirborne: 'contact',
  boardId: 'contact',
  // Like the start row, which every side knows.
  startHex: 'contact',
  name: 'identified',
  unitRef: 'identified',
  tonnage: 'identified',
  movementMode: 'identified',
  motionType: 'identified',
  conversionMode: 'identified',
  isQuad: 'identified',
  isTripod: 'identified',
  armsFlipped: 'identified',
} as const satisfies Partial<Record<keyof IGameUnit, FogDetail>>;

/** Never shown, even at the last step: plans made before the battle. */
const ROSTER_NEVER = [
  'designatedTargetId',
] as const satisfies readonly (keyof IGameUnit)[];

function reaches(detail: FogDetail, needed: Shown | undefined): boolean {
  return (
    needed !== undefined &&
    needed !== 'never' &&
    FOG_DETAILS.indexOf(detail) >= FOG_DETAILS.indexOf(needed)
  );
}

function pick<T extends object>(
  value: T,
  shows: (key: string) => boolean,
): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => shows(key)),
  ) as Partial<T>;
}

/** Quarters of the starting value, rounded up: 0, 25, 50, 75 or 100%. */
function roughCondition(
  left: Readonly<Record<string, number>>,
  full: Readonly<Record<string, number>> | undefined,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(left).map(([location, points]) => {
      const start = full?.[location];
      // Without a start there is no share to round: only "some" or "none".
      if (!start) return [location, points > 0 ? 1 : 0];
      const quarters = Math.ceil((4 * Math.min(points, start)) / start);
      return [location, Math.round((start * quarters) / 4)];
    }),
  );
}

/**
 * What a state must hold, when the step does not show the real value. Every
 * value here is constant except identity and place.
 */
function blankState(
  unit: Pick<IUnitGameState, 'id' | 'side' | 'position' | 'facing'>,
): IUnitGameState {
  return {
    id: unit.id,
    side: unit.side,
    position: unit.position,
    facing: unit.facing,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
  };
}

/**
 * An aircraft the audience does not know exactly: anybody who sees it sees how
 * high and how fast it flies, and who knows the design its hull. The rest of
 * the state is constant, so none of the record sheet comes with it.
 */
function seenFlight(
  { combatState }: IUnitGameState,
  detail: FogDetail,
): Pick<IUnitGameState, 'combatState'> {
  if (combatState?.kind !== 'aero') return {};
  const { altitude, currentVelocity, airborneState, spheroid } =
    combatState.state;
  return {
    combatState: {
      kind: 'aero',
      state: createAerospaceCombatState({
        altitude,
        currentVelocity,
        airborneState,
        ...(spheroid && detail !== 'contact' ? { spheroid } : {}),
        maxSI: 1,
        armorByArc: { nose: 0, aft: 0 },
        heatSinks: 0,
        fuelPoints: 0,
        safeThrust: 0,
        maxThrust: 0,
      }),
    },
  };
}

/**
 * An enemy unit in sight, at the step the audience has reached. `entry` is
 * its roster entry: most states do not carry the armor they started with.
 */
export function seenUnitState(
  state: IUnitGameState,
  detail: FogDetail,
  entry: IGameUnit | undefined,
): IUnitGameState {
  const startingArmor = state.startingArmor ?? entry?.armorByLocation;
  const startingInternalStructure =
    state.startingInternalStructure ?? entry?.structureByLocation;
  const unit = {
    ...state,
    ...(startingArmor ? { startingArmor } : {}),
    ...(startingInternalStructure ? { startingInternalStructure } : {}),
  };
  const fields: Readonly<Record<string, Shown | undefined>> = STATE_FIELDS;
  const shown = {
    ...blankState(unit),
    ...(detail === 'exact' ? {} : seenFlight(unit, detail)),
    ...pick(unit, (key) => reaches(detail, fields[key])),
  };
  if (detail !== 'identified') return shown;
  return {
    ...shown,
    armor: roughCondition(unit.armor, startingArmor),
    structure: roughCondition(unit.structure, startingInternalStructure),
  };
}

/**
 * An enemy unit out of sight: the hex and facing it was last seen with and
 * nothing of what became of it since.
 */
export function lostUnitState(
  unit: IUnitGameState,
  lastKnown: NonNullable<IFogContact['lastKnown']>,
): IUnitGameState {
  return {
    ...blankState({ id: unit.id, side: unit.side, ...lastKnown }),
    ...lastKnown,
    ...(unit.unitType !== undefined ? { unitType: unit.unitType } : {}),
  };
}

export const UNKNOWN_CONTACT_NAME = 'Unknown Contact';

/** The roster entry of an enemy unit the audience has a contact for. */
export function knownRosterUnit(unit: IGameUnit, detail: FogDetail): IGameUnit {
  if (detail === 'exact') {
    const never: readonly string[] = ROSTER_NEVER;
    return pick(unit, (key) => !never.includes(key)) as IGameUnit;
  }
  const fields: Readonly<Record<string, FogDetail | undefined>> = ROSTER_FIELDS;
  return {
    id: unit.id,
    side: unit.side,
    name: UNKNOWN_CONTACT_NAME,
    unitRef: '',
    pilotRef: '',
    // Placeholders the type demands; the real skills come with `exact`.
    gunnery: 4,
    piloting: 5,
    ...pick(unit, (key) => reaches(detail, fields[key])),
  };
}
