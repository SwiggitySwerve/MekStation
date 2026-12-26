/**
 * Piloting Skill Roll trigger codes — canonical enum.
 *
 * Lives in `packages/engine/src/types/gameplay/` (the pure-types layer) so it can be
 * referenced by both `GameSessionInterfaces.ts` (event payloads carry
 * `reasonCode?: PSRTrigger`) and `packages/engine/src/utils/gameplay/pilotingSkillRolls/types.ts`
 * (factories populate `reasonCode`) without forming a cycle. Prior to PR E
 * (`structure-psr-reason-as-discriminated-code`) this enum lived in
 * `pilotingSkillRolls/types.ts`; back-compat is preserved via a re-export
 * from that module.
 *
 * The canonical snake_case codes mirror MegaMek's
 * `Server.processPilotingRolls` and `MovePathHandler.checkSkid`
 * taxonomy. See the `piloting-skill-rolls` spec
 * (`Requirement: PSR Reason Code Discriminated Field`) for the
 * code → category mapping.
 */
export enum PSRTrigger {
  // Damage triggers
  PhaseDamage20Plus = '20+_damage',
  /** Only in battles recorded before damaged leg structure asked for no roll. */
  LegDamage = 'leg_damage',
  LegDestroyed = 'leg_destroyed',

  // Component damage triggers
  HipActuatorDestroyed = 'hip_actuator_destroyed',
  GyroHit = 'gyro_hit',
  /** Only in battles recorded before engine hits stopped asking for a roll. */
  EngineHit = 'engine_hit',
  UpperLegActuatorHit = 'upper_leg_actuator_hit',
  LowerLegActuatorHit = 'lower_leg_actuator_hit',
  FootActuatorHit = 'foot_actuator_hit',

  // Physical attack triggers (target)
  Kicked = 'kicked',
  Charged = 'charged',
  DFATarget = 'dfa_target',
  Pushed = 'pushed',
  DominoEffect = 'domino_effect',
  FallenOn = 'fallen_on',

  // Physical attack miss triggers (attacker)
  KickMiss = 'kick_miss',
  ChargeMiss = 'charge_miss',
  DFAMiss = 'dfa_miss',

  // Shutdown/startup triggers
  Shutdown = 'heat_shutdown',
  StandingUp = 'standing_up',

  // Terrain triggers
  EnteringRubble = 'entering_rubble',
  RunningRoughTerrain = 'running_rough_terrain',
  MovingOnIce = 'moving_on_ice',
  LandingOnIce = 'landing_on_ice',
  EnteringWater = 'entering_water',
  ExitingWater = 'exiting_water',
  Skidding = 'skidding',
  ExtremeGravity = 'extreme_gravity',
  SwampBogDown = 'swamp_bog_down',
  SwampUnstuck = 'swamp_unstuck',
  EnteringBuilding = 'entering_building',
  BackwardLevelChange = 'backward_level_change',
  AirMekLanding = 'airmek_landing',

  // Movement with damage triggers
  RunningDamagedHip = 'running_damaged_hip',
  RunningDamagedGyro = 'running_damaged_gyro',
  SprintingWithBooster = 'sprinting_with_booster',
  ControlledSideslip = 'controlled_sideslip',
  FlankingAndTurning = 'flanking_and_turning',
  OutOfControl = 'out_of_control',
  // An aircraft's thrust in one hex, on its structure and on its pilot
  StructuralStress = 'structural_stress',
  GForces = 'g_forces',
  // An aircraft that leaves the ground straight up, or comes down to it
  TakeOff = 'take_off',
  Landing = 'landing',
  // Fire from the ground on an open bomb bay; the bay blows up at the target
  BombBayHit = 'bomb_bay_hit',
  // Whether infantry lives through a fuel-air bomb, near or far
  FuelAirBlast = 'fuel_air_blast',

  // Collapse/failure triggers
  BuildingCollapse = 'building_collapse',
  MASCFailure = 'masc_failure',
  SuperchargerFailure = 'supercharger_failure',

  // Weapon fire
  HeavyGaussRecoil = 'heavy_gauss_recoil',
}
