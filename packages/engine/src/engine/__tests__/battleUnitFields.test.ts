/**
 * Every field of a unit in battle says where its value comes from. A field the
 * unit's construction decides names a catalog unit that has it, and that unit
 * must enter a player's battle with the field filled. A new field does not
 * type-check until it is listed here.
 */
import type { IUnitGameState } from '@/types/gameplay';

import { runnerConstruction } from '@/simulation/runner/SimulationRunner.nativeUnits';
import { GameSide } from '@/types/gameplay';
import { CONSTRUCTION_FIELDS } from '@/utils/gameplay/gameState/constructionFields';

import { catalogBattle, readCatalogUnit } from './catalogBattle';

const MEKS = 'battlemechs';
const ATLAS = `${MEKS}/2-star-league/standard/Atlas AS7-D`;
const VEHICLE = 'vehicles/Fensalir Combat WiGE';
const CLAWS = `${MEKS}/4-clan-invasion/standard/Mantis MTS-T2`;
const QUAD_TALONS = `${MEKS}/6-dark-age/standard/Sarath SRTH-1OB`;
const TALONS = `${MEKS}/5-civil-war/standard/Turkina U`;

type Source =
  /** Decided by the unit's construction; the catalog unit named has it. */
  | { readonly unit: string }
  /** Set by the pilot or the scenario when the battle is made. */
  | 'pilot'
  | 'scenario'
  /** Starts empty or at rest and changes with the battle's events. */
  | 'battle'
  /** The rules read it but nothing in the game sets it yet. */
  | 'nothing yet';

const SOURCE = {
  id: 'scenario',
  side: 'scenario',
  position: 'scenario',
  facing: 'scenario',
  secondaryFacing: 'scenario',
  mountFacings: 'battle',
  jammedMounts: 'battle',
  movementMpThisTurn: 'battle',
  movementMpLastTurn: 'battle',
  boardId: 'nothing yet',
  controllerPlayerId: 'battle',
  isIlluminated: 'battle',
  ghostTargetOrders: 'battle',
  ghostTargetCover: 'battle',
  ghostTargetJamming: 'battle',
  ghostTargetSwitches: 'battle',
  pendingGhostTargetSwitches: 'battle',
  searchlight: 'scenario',
  hasSearchlight: {
    unit: 'battlearmor/Constable Pacification Suit [Sensor] (Sqd5)',
  },
  terrainGear: { unit: 'vehicles/Bombduster' },
  airSeal: 'scenario',
  troopRooms: { unit: 'vehicles/Maxim Heavy Hover Transport' },
  transportMass: { unit: 'battlearmor/Elemental Battle Armor [Laser](Sqd5)' },
  passengersAboard: 'battle',
  initiativeHQBonus: 'nothing yet',
  initiativeCommandBonus: 'nothing yet',
  neuralInterfaceMode: 'scenario',
  crewFatigue: 'scenario',

  gunnery: 'pilot',
  piloting: 'pilot',
  pilotSpas: 'nothing yet',
  pilotToughness: 'pilot',
  abilities: 'pilot',
  edgePointsRemaining: 'pilot',
  neuralInterfaceActive: 'pilot',
  designatedWeaponType: 'pilot',
  designatedWeaponCategory: 'pilot',
  designatedTargetId: 'pilot',
  designatedRangeBracket: 'pilot',
  designatedEnvironment: 'pilot',
  pilotingWeather: 'scenario',
  gravity: 'scenario',
  airConditions: 'scenario',
  coreLegDamage: 'scenario',
  coreLeglessImmobile: 'scenario',
  coreBreachedLeg: 'scenario',
  coreJamClearing: 'scenario',
  coreAutocannonHits: 'scenario',
  coreFlamers: 'scenario',
  coreConsciousness: 'scenario',
  designatedClusterWeaponType: 'pilot',
  designatedUnitType: 'pilot',
  commandsForce: 'pilot',

  ecmSuites: { unit: 'battlemechs/2-star-league/advanced/Dragoon AEM-01' },
  activeProbes: {
    unit: 'battlemechs/2-star-league/advanced/Black Knight BL-6-KNT',
  },
  mineDispensers: { unit: 'vehicles/Bardiche Heavy Strike Tank C' },
  unitType: { unit: ATLAS },
  tonnage: { unit: ATLAS },
  motionType: { unit: VEHICLE },
  combatState: { unit: VEHICLE },
  smallUnitWeaponsById: {
    unit: 'battlearmor/Elemental Battle Armor [Laser](Sqd5)',
  },
  isQuad: { unit: `${MEKS}/1-age-of-war/standard/Scorpion SCP-1N` },
  isTripod: { unit: `${MEKS}/6-dark-age/standard/'Battle Tripod' R-H3L-2X` },
  gyroType: { unit: ATLAS },
  cockpitType: {
    unit: `${MEKS}/4-clan-invasion/advanced/Dragon Fire DGR-6FC2 (Gregory)`,
  },
  unlikeLegsModifier: {
    unit: `${MEKS}/5-civil-war/standard/Temax Cat Ninjabolt TMC-NB`,
  },
  heatSinks: { unit: ATLAS },
  heatSinkType: { unit: ATLAS },
  hasTSM: { unit: `${MEKS}/3-succession-wars/standard/Raven RVN-3X` },
  nonFusionEngine: { unit: 'vehicles/Vedette Medium Tank (Light Gauss)' },
  hasIndustrialStructure: {
    unit: `${MEKS}/1-age-of-war/advanced/Peacekeeper PK-6 SecurityMech`,
  },
  structureTypeByLocation: {
    unit: `${MEKS}/6-dark-age/advanced/Hunchback HBK-7R`,
  },
  standsWithoutHeat: {
    unit: `${MEKS}/1-age-of-war/standard/Lumberjack LM1-A`,
  },
  hasIndustrialTSM: {
    unit: `${MEKS}/4-clan-invasion/advanced/Carbine CON-8 ConstructionMech`,
  },
  hasMASC: { unit: `${MEKS}/2-star-league/advanced/Hermes HER-1Sb` },
  hasSupercharger: {
    unit: `${MEKS}/2-star-league/standard/Exterminator EXT-4DX`,
  },
  hasDroneOS: 'nothing yet',
  c3Equipment: {
    unit: `${MEKS}/3-succession-wars/advanced/Rattlesnake JR7-31P`,
  },
  partialWingJumpBonus: {
    unit: `${MEKS}/4-clan-invasion/standard/Ostscout IIC Unknown`,
  },
  leftLegHasTalons: { unit: TALONS },
  rightLegHasTalons: { unit: TALONS },
  leftArmHasTalons: { unit: QUAD_TALONS },
  rightArmHasTalons: { unit: QUAD_TALONS },
  leftArmHasClaw: { unit: CLAWS },
  rightArmHasClaw: { unit: CLAWS },
  hasStealthArmor: {
    unit: `${MEKS}/4-clan-invasion/advanced/Anubis ABS-3L`,
  },
  armor: { unit: ATLAS },
  structure: { unit: ATLAS },
  startingInternalStructure: { unit: ATLAS },
  startingArmor: { unit: `${MEKS}/6-dark-age/standard/Bombard BMB-016` },
  ammoState: { unit: ATLAS },
  criticalSlotManifest: { unit: ATLAS },
  armorTypeByLocation: {
    unit: `${MEKS}/3-succession-wars/standard/Titan TI-1Ak 'Highshooter'`,
  },
  caseProtection: { unit: `${MEKS}/1-age-of-war/advanced/Guillotine GLT-3N` },
  autoEject: { unit: ATLAS },
  weaponFirepowerById: { unit: ATLAS },
  weaponLocationById: { unit: ATLAS },
  capacitorWeaponIds: { unit: 'vehicles/Goblin Medium Tank X' },
  apolloWeaponIds: { unit: `${MEKS}/5-civil-war/standard/Akuma AKU-2XC` },
  // False says the unit was checked and has no such cockpit.
  hasDNICockpitMod: { unit: ATLAS },
  unitQuirks: { unit: `${MEKS}/1-age-of-war/advanced/Galahad GLH-1D` },
  clanSensors: { unit: `${MEKS}/4-clan-invasion/advanced/Fenris E` },
  weaponQuirks: { unit: `${MEKS}/1-age-of-war/standard/Bellerophon BEL-1X` },
  initiativeEquipment: {
    unit: `${MEKS}/2-star-league/advanced/BattleMaster BLR-1Gbc`,
  },
  targetingComputerEquipment: {
    unit: `${MEKS}/3-succession-wars/advanced/Devil Unknown`,
  },
  // No catalog unit states a starting mode; a saved design may.
  conversionMode: 'battle',
  stealthArmorOn: 'battle',
  ecmMode: 'battle',
  pendingECMMode: 'battle',
  manualShutdown: 'battle',
  pendingStealthArmorOn: 'battle',
  hasRadicalHeatSinks: {
    unit: `${MEKS}/6-dark-age/experimental/Lament LMT-2R`,
  },
  radicalHeatSinksOn: 'battle',
  madeMovementAttackThisTurn: 'battle',
  radicalHeatSinkUses: 'battle',
  radicalHeatSinkUsed: 'battle',
  radicalHeatSinkWentUp: 'battle',
  radicalHeatSinksFailed: 'battle',
  radicalHeatSinksDamagedInMovement: 'battle',
  coolingFlawActive: 'battle',
  hasBlueShield: {
    unit: `${MEKS}/6-dark-age/standard/Quasimodo QSM-3D`,
  },
  blueShieldOn: 'battle',
  pendingBlueShieldOn: 'battle',
  blueShieldTurns: 'battle',
  blueShieldBurnedOut: 'battle',
  ppcCapacitors: 'battle',

  armsFlipped: 'nothing yet',
  isAirborne: 'nothing yet',
  occupiedBuildingId: 'nothing yet',
  isBracing: 'nothing yet',
  isDodging: 'nothing yet',
  infantryMounted: 'nothing yet',
  infantryMountHeight: 'nothing yet',

  isSwarming: 'battle',
  swarmedByUnitId: 'battle',
  isMakingDFA: 'battle',
  isMakingDisplacementAttack: 'battle',
  isPushing: 'battle',
  grappledUnitId: 'battle',
  isGrappleAttacker: 'battle',
  grappledThisRound: 'battle',
  grappleSide: 'battle',
  isChainWhipGrappled: 'battle',
  displacementAttackTargetId: 'battle',
  targetedByDisplacementAttackerId: 'battle',
  isEvading: 'battle',
  isSpotting: 'battle',
  firedTag: 'battle',
  spotTargetId: 'battle',
  evasionBonus: 'battle',
  sprintedThisTurn: 'battle',
  skiddedThisTurn: 'battle',
  convertedThisTurn: 'battle',
  isLoadingOrUnloadingCargo: 'battle',
  torsoTwist: 'battle',
  frontTurretOffset: 'battle',
  heat: 'battle',
  externalHeatThisTurn: 'battle',
  pendingExternalHeat: 'battle',
  infernoBurning: 'battle',
  movementThisTurn: 'battle',
  hexesMovedThisTurn: 'battle',
  movedBackwardThisTurn: 'battle',
  goingProne: 'battle',
  movingOnAfterFall: 'battle',
  roadBonusLost: 'battle',
  usedMechanicalJumpBoosterThisTurn: 'battle',
  activeMASC: 'battle',
  activeSupercharger: 'battle',
  mascUsedThisTurn: 'battle',
  superchargerUsedThisTurn: 'battle',
  mascTurnsUsed: 'battle',
  superchargerTurnsUsed: 'battle',
  shock: 'battle',
  impHits: 'battle',
  impHitsLastTurn: 'battle',
  mascFailureLevelIncreasedLastTurn: 'battle',
  superchargerFailureLevelIncreasedLastTurn: 'battle',
  leftArmCarryingCargo: 'battle',
  rightArmCarryingCargo: 'battle',
  carriedGroundObjectIds: 'battle',
  carriedClub: 'battle',
  destroyedLocations: 'battle',
  destroyedArtemisFcs: 'battle',
  destroyedEquipment: 'battle',
  ammo: 'battle',
  pilotWounds: 'battle',
  pilotExtraHits: 'battle',
  pilotConscious: 'battle',
  crewType: { unit: `${MEKS}/2-star-league/experimental/Atlas AS7-D-DC` },
  crewSeats: 'battle',
  crewSkills: 'pilot',
  seatAtControls: 'battle',
  crewSwap: 'battle',
  destroyed: 'battle',
  destructionCause: 'battle',
  lockState: 'battle',
  pendingAction: 'battle',
  damageThisPhase: 'battle',
  cowlDamage: 'battle',
  variableRangeMode: 'battle',
  pendingVariableRangeMode: 'battle',
  componentDamage: 'battle',
  prone: 'battle',
  isStuck: 'battle',
  canUnstickByJumping: 'battle',
  hullDown: 'battle',
  hullDownEnteredBackwards: 'battle',
  shutdown: 'battle',
  empInterferenceTurns: 'battle',
  empShutdownTurns: 'battle',
  pendingPSRs: 'battle',
  weaponsFiredThisTurn: 'battle',
  jammedWeapons: 'battle',
  rotaryJams: 'battle',
  clearingJams: 'battle',
  cameOffHost: 'battle',
  layingCharges: 'battle',
  minelaying: 'battle',
  sitsOutPhase: 'battle',
  narcedBy: 'battle',
  iNarcPods: 'battle',
  tagDesignated: 'battle',
  taggedBy: 'battle',
  narcPods: 'battle',
  pendingPods: 'battle',
  isRetreating: 'battle',
  retreatTargetEdge: 'battle',
  hasRetreated: 'battle',
  capturedBy: 'battle',
  hasEjected: 'battle',
  isWithdrawing: 'battle',
  crippledInTurn: 'battle',
  unitHeight: 'battle',
  pendingConversionStepCount: 'battle',
  pendingConversionMpCost: 'battle',
  pendingAltitudeControlStepCount: 'battle',
  pendingAltitudeControlMpCost: 'battle',
  lamAirMekAltitude: 'battle',
  shieldModes: 'battle',
  shieldDamage: 'battle',
} satisfies Record<keyof IUnitGameState, Source>;

const fields = Object.entries(SOURCE) as [keyof IUnitGameState, Source][];
const built = fields.flatMap(([field, source]) =>
  typeof source === 'object' ? [{ field, unit: source.unit }] : [],
);

/** The unit as it stands when a player's battle starts. */
function inBattle(unit: string): IUnitGameState {
  const { session, attacker } = catalogBattle(unit, 10);
  return session.getSession().currentState.units[attacker.id];
}

function isFilled(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  return typeof value !== 'object' || Object.keys(value).length > 0;
}

describe('a unit entering a battle', () => {
  it.each(built)('has its $field ($unit)', ({ field, unit }) => {
    expect(isFilled(inBattle(unit)[field])).toBe(true);
  });

  it('names a source with a catalog unit for every recorded construction field', () => {
    const named = new Set<string>(built.map(({ field }) => field));
    expect(
      CONSTRUCTION_FIELDS.filter(
        (field) => !named.has(field) && field !== 'conversionMode',
      ),
    ).toEqual([]);
  });

  it('leaves the fields nothing sets yet empty', () => {
    const state = inBattle(ATLAS);
    expect(
      fields.filter(
        ([field, source]) =>
          source === 'nothing yet' &&
          field !== 'hasDroneOS' &&
          state[field] !== undefined,
      ),
    ).toEqual([]);
  });

  it.each([...new Set(built.map(({ unit }) => unit))])(
    'is the same unit in a simulated battle (%s)',
    (unit) => {
      const fullUnit = readCatalogUnit(unit);
      const live = inBattle(unit);
      const { state } = runnerConstruction({
        runnerUnitId: live.id,
        side: GameSide.Player,
        position: live.position,
        fullUnit,
      });
      for (const { field } of built)
        expect([field, state[field]]).toEqual([field, live[field]]);
    },
  );
});
