/**
 * Names and 24-unit outlines for the shot breakdown, board and compact Help.
 * Keys follow canonicalModifierKey. A shared app drawing uses its own owner.
 */
type Drawing =
  | `M${string}`
  | '@pilot'
  | '@ammo'
  | '@heat'
  | '@cover'
  | '@terrain'
  | '@to-hit'
  | '@impact'
  | '@lock'
  | '@indirect-fire'
  | '@spotter';

function group(group: string) {
  return (name: string, path: Drawing) => ({ group, name, path });
}

const shotBasics = group('Shot basics');
const weaponAndRange = group('Weapon and range');
const movementAndStance = group('Movement and stance');
const terrainAndCover = group('Terrain and cover');
const visibilityAndWeather = group('Visibility and weather');
const crewAndDamage = group('Crew and damage');
const sensorsAndGuidance = group('Sensors and guidance');
const platformsAndTargets = group('Platforms and targets');
const weaponQuirks = group('Weapon quirks');
const pilotSpecialties = group('Pilot specialties');
const terrainAndWeatherSkills = group('Terrain and weather skills');
const neuralInterfaces = group('Neural interfaces');
const weaponReadouts = group('Weapon readouts');

export const shotSymbols = {
  pilot: shotBasics('Pilot gunnery', '@pilot'),
  range: shotBasics(
    'Range',
    'M2 5v14M22 5v14M5 12h14m-11-3-3 3 3 3m8-6 3 3-3 3',
  ),
  cover: shotBasics('Cover', '@cover'),
  obstruction: shotBasics(
    'Obstruction',
    'M3 3 21 21M6.5 6.5C3.5 8.6 2 12 2 12s4 7 10 7c2 0 3.9-.8 5.5-1.5M10 5.2 12 5c6 0 10 7 10 7s-.6 1.4-2 3M10 10a3 3 0 0 0 4 4',
  ),
  roll: shotBasics('Roll needed', '@to-hit'),
  expected: shotBasics(
    'Expected damage',
    'M3 19h18M3 15c5 0 5-11 9-11s4 11 9 11M12 9v2m0 4v1',
  ),

  minimum_range: weaponAndRange(
    'Minimum range',
    'M3 4v16m6-16v16M22 12H12m4-4-4 4 4 4',
  ),
  point_blank_weapon: weaponAndRange(
    'Point-blank weapon',
    'M2 8h10v7H2m4 0-2 5h5l2-5M15 6v11M19 4v15',
  ),
  point_blank_support_weapon: weaponAndRange(
    'Point-blank support',
    'M2 8h13v5H2zM7 13l-4 8m4-8 4 8M19 5v12',
  ),
  point_blank_burst_fire: weaponAndRange(
    'Point-blank burst',
    'M3 5h10M3 12h13M3 19h10M20 3v18',
  ),
  infantry_range: weaponAndRange(
    'Infantry range',
    'M7 3a3 3 0 1 1-.01 0M2 16v-1a5 5 0 0 1 10 0v1M2 20h20M16 7v9m5-9v9',
  ),
  weapon_accuracy: weaponAndRange(
    'Weapon accuracy',
    'M2 9h9v6H2zM11 12h3M19 6a6 6 0 1 0 0 12M19 10a2 2 0 1 0 .01 0',
  ),
  lb_x_cluster_mode: weaponAndRange(
    'LB-X cluster mode',
    'M2 10h6v4H2m9-6 3-3m-3 7h4m-4 4 3 3m5-16h1m-1 6h1m-1 6h1m-1 6h1',
  ),
  called_shot: weaponAndRange(
    'Called shot',
    'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5M9 9h6v6H9z',
  ),
  secondary_target: weaponAndRange(
    'Split fire',
    'M3 20v-2c0-6 5-6 9-6s7-2 7-8m-4 3 4-4 3 5M11 12q8 0 8 8m-4-3 4 4 3-5',
  ),
  indirect_fire: weaponAndRange('Indirect fire', '@indirect-fire'),
  attacker_spotting: weaponAndRange('Shooter spotting', '@spotter'),

  attacker_movement: movementAndStance(
    'Shooter movement',
    'M3 6h7M2 12h5m-4 6h7M12 5l8 7-8 7M9 12h11',
  ),
  target_movement_tmm: movementAndStance(
    'Target movement',
    'M2 7h6M2 12h4m-4 5h6M15 5a7 7 0 1 1-.01 0M15 10v4m-2-2h4',
  ),
  target_sprinted: movementAndStance(
    'Target sprinting',
    'M2 5l6 7-6 7m7-14 6 7-6 7m7-14 6 7-6 7',
  ),
  target_evasion: movementAndStance(
    'Target evasion',
    'M2 12h5c3 0 3-7 7-7h7m-4-3 4 3-4 4M5 17h4m3 0h2m3 0h4',
  ),
  target_immobile: movementAndStance('Immobile target', '@lock'),
  attacker_prone: movementAndStance(
    'Shooter prone',
    'M2 19h20M3 15v-4h5l3-4h5v8zM16 9h6M3 6h4',
  ),
  target_prone: movementAndStance(
    'Prone target',
    'M3 19h18M4 14h16M7 14V9a5 5 0 0 1 10 0v5M9 10h6m-3-3v7',
  ),
  dodge_maneuver: movementAndStance(
    'Dodge maneuver',
    'M4 21V9l-2 3m2-3 3 3M10 20q-1-15 10-15m-3-3 4 3-3 4M17 14a3 3 0 1 1-.01 0',
  ),

  target_terrain: terrainAndCover('Target terrain', '@terrain'),
  light_woods: terrainAndCover(
    'Light woods',
    'M12 2 5 12h3l-5 6h18l-5-6h3zM12 18v4',
  ),
  heavy_woods: terrainAndCover(
    'Heavy woods',
    'M8 3 2 13h3l-3 5h12l-3-5h3zM8 18v4M14 6l2-3 6 10h-3l3 5h-5m0 0v4',
  ),
  smoke: terrainAndCover(
    'Smoke',
    'M5 20c-6-6 5-8 0-15M12 18c-6-6 5-8 0-15M19 20c-6-6 5-8 0-15',
  ),
  woods_and_smoke: terrainAndCover(
    'Woods and smoke',
    'M7 4 2 13h2l-2 5h10l-2-5h2zM7 18v4M16 19c-4-5 4-9 0-15m5 13c-4-5 4-7 0-13',
  ),
  hull_down: terrainAndCover(
    'Hull down',
    'M2 15h20M4 19h16M6 15V9l3-3h5l3 3v6M15 7h7',
  ),
  trench: terrainAndCover('Trench', 'M2 9l4 6 4-6 4 6 4-6 4 6M2 20h20'),

  light_conditions: visibilityAndWeather(
    'Light conditions',
    'M20 15a9 9 0 1 1-11-12 9 9 0 0 0 11 12ZM17 3v6m-3-3h6',
  ),
  precipitation: visibilityAndWeather(
    'Precipitation',
    'M5 14a4 4 0 0 1 0-8 6 6 0 0 1 11-1 5 5 0 1 1 3 9M8 18l4-7 4 7a4 4 0 1 1-8 0Z',
  ),
  rain: visibilityAndWeather(
    'Rain',
    'M6 14a4 4 0 0 1 0-8 6 6 0 0 1 11 1 4 4 0 0 1 1 8M8 13l-3 7m9-7-3 7m7-2-1 3',
  ),
  snow: visibilityAndWeather(
    'Snow',
    'M12 2v20M3 7l18 10m0-10L3 17M9 4l3 3 3-3m-6 16 3-3 3 3M4 11l3-2V6m10 0v3l3 2M4 13l3 2v3m10 0v-3l3-2',
  ),
  fog: visibilityAndWeather('Fog', 'M2 7h14m4 0h2M4 12h5m4 0h8M2 17h13m4 0h3'),
  wind_missiles: visibilityAndWeather(
    'Crosswind on missiles',
    'M2 7h12a2.5 2.5 0 1 0-2-4M2 12h17a2.5 2.5 0 1 1-2 4M3 17h6l4 2-4 2H3z',
  ),
  blowing_sand: visibilityAndWeather(
    'Blowing sand',
    'M2 9h12a3 3 0 1 0-3-3M3 14h16m-1-7h2M4 19h.5m5-2h.5m5 3h.5m5-2h.5',
  ),

  heat: crewAndDamage('Heat', '@heat'),
  pilot_wounds: crewAndDamage(
    'Pilot wounds',
    'M10 3a4 4 0 1 1-.01 0M2 21v-1a8 7 0 0 1 10-7m5 0v8m-4-4h8',
  ),
  aerospace_pilot_hits: crewAndDamage(
    'Aerospace pilot hit',
    'M12 2v11l-3 5m3-5 2 1M3 13l9-8 9 8M18 15v7m-3-3h6',
  ),
  commander_hit: crewAndDamage(
    'Commander hit',
    'M3 10l9-7 9 7M3 15l9-7 9 7M12 14v8m-4-4h8',
  ),
  copilot_hit: crewAndDamage(
    'Copilot hit',
    'M6 4a3 3 0 1 1-.01 0M17 4a3 3 0 1 1-.01 0M2 19v-2a5 5 0 0 1 10 0M18 13v8m-4-4h8',
  ),
  actuator_damage: crewAndDamage(
    'Actuator damage',
    'M6 3a3 3 0 1 1-.01 0M18 15a3 3 0 1 1-.01 0M8 8l3 3 2-2-2 6 3-2 2 3M4 14v5h5',
  ),
  sensor_damage: crewAndDamage(
    'Sensor damage',
    'M3 5a12 12 0 0 0 16 16zM5 21l3-4M15 2l-3 6h5l-2 5M19 3l2 2',
  ),

  c3_network: sensorsAndGuidance(
    'C3 network',
    'M12 2a3 3 0 1 1-.01 0M5 15a3 3 0 1 1-.01 0M19 15a3 3 0 1 1-.01 0M10 8l-4 7m8-7 4 7M8 18h8',
  ),
  targeting_computer: sensorsAndGuidance(
    'Targeting computer',
    'M3 5h18v14H3zM12 8a4 4 0 1 1-.01 0M12 6v4m0 4v4M6 12h4m4 0h4',
  ),
  sensor_ghosts: sensorsAndGuidance(
    'Sensor ghosts',
    'M3 20V9a7 7 0 0 1 14 0v11l-4-3-3 3-3-3zM7 10v1m6-1v1M19 3q4 2 2 12',
  ),
  inarc_homing: sensorsAndGuidance(
    'iNARC homing beacon',
    'M12 10v11m-4 0h8M8 5a6 6 0 0 0 0 10m8-10a6 6 0 0 1 0 10M5 2a10 10 0 0 0 0 16m14-16a10 10 0 0 1 0 16',
  ),
  narc_pod_core_rule: sensorsAndGuidance(
    'Narc pod',
    'M9 12h6v6l-3 4-3-4zM12 12V8M7 7a7 7 0 0 1 10 0M4 4a11 11 0 0 1 16 0',
  ),
  inarc_haywire: sensorsAndGuidance(
    'iNARC haywire',
    'M5 5a10 10 0 0 0 0 14m14-14a10 10 0 0 1 0 14M14 2 8 13h6l-4 9',
  ),
  semi_guided_tag_indirect_fire: sensorsAndGuidance(
    'TAG guided arc',
    'M2 17Q9-5 18 10M12 15h10m-5-5v11M17 11a4 4 0 1 1-.01 0',
  ),
  semi_guided_tag_target_movement: sensorsAndGuidance(
    'TAG tracking a mover',
    'M2 6h6M2 12h4m-4 6h6M15 4l7 8-7 8-7-8zM15 9v6m-3-3h6',
  ),
  multi_trac: sensorsAndGuidance(
    'Multi-Trac',
    'M2 4h8v8H2zM14 8h8v8h-8zM6 8h.1M18 12h.1M6 12v5l6 4 6-5',
  ),

  aircraft: platformsAndTargets(
    'Aircraft',
    'M2 20h20M6 16V5m-4 4 4-4 4 4M12 11l5-8 5 8-5-2z',
  ),
  attack_from_the_air: platformsAndTargets(
    'Attack from the air',
    'M2 20h20M6 5v11m-4-4 4 4 4-4M12 5l5 8 5-8-5 2z',
  ),
  grounded_small_craft: platformsAndTargets(
    'Grounded small craft',
    'M12 3 2 15l7-2 3 3 3-3 7 2zM2 20h20M12 4v8',
  ),
  anti_air_targeting: platformsAndTargets(
    'Anti-air targeting',
    'M12 2 9 8 3 11v3l9-2 9 2v-3l-6-3zM4 18v3h5m6 0h5v-3M12 15v5',
  ),
  battle_armor_target: platformsAndTargets(
    'Battle armor',
    'M8 3h8l1 5 5 2-2 7-4-2-1 6H9l-1-6-4 2-2-7 5-2zM8 9l4 3 4-3',
  ),
  chin_turret_pivot: platformsAndTargets(
    'Chin turret pivot',
    'M3 5h18v6H3zM9 11v4h6v-4m0 2h7M4 16q4 7 14 3m-2-2 3 2-2 3',
  ),
  stealth_armor: platformsAndTargets(
    'Stealth armor',
    'M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8 9l8 7M16 9l-8 7',
  ),
  low_profile: platformsAndTargets(
    'Low profile',
    'M2 19h20M3 15l4-5h10l4 5zM12 2v5m-3-3 3 3 3-3',
  ),
  distracting: platformsAndTargets(
    'Distracting',
    'M12 2l3 6 7 4-7 4-3 6-3-6-7-4 7-4zM3 3l2 2m14 14 2 2M3 21l2-2M19 5l2-2',
  ),

  accurate_weapon: weaponQuirks(
    'Accurate weapon',
    'M2 9h10v6H2zM12 12h8m-3-3 3 3-3 3M20 4v2m0 12v2',
  ),
  inaccurate_weapon: weaponQuirks(
    'Inaccurate weapon',
    'M2 9h8v6H2zM10 12l10-7m-6-1 7 1-2 6M16 16l5 5m-5 0 5-5',
  ),
  stable_weapon: weaponQuirks(
    'Stable weapon',
    'M4 8h10v5H4zM14 10h8M9 13v7m-6 0h12m-9-3 3-4 3 4',
  ),
  improved_targeting: weaponQuirks(
    'Improved targeting',
    'M11 3a8 8 0 1 0 7 11M11 8a3 3 0 1 1-.01 0M18 2v9m-4-4h8',
  ),
  poor_targeting: weaponQuirks(
    'Poor targeting',
    'M11 3a8 8 0 1 0 7 11M11 8a3 3 0 1 1-.01 0M14 7h8',
  ),

  gunnery_specialist: pilotSpecialties(
    'Gunnery specialist',
    'M12 3a7 7 0 1 1-.01 0M12 6v8m-4-4h8M8 16l-2 6 6-3 6 3-2-6',
  ),
  weapon_specialist: pilotSpecialties(
    'Weapon specialist',
    'M3 7h11v6H3zM7 13l-2 7h4l3-7M18 2l1 4 4 1-4 1-1 4-1-4-4-1 4-1z',
  ),
  range_master: pilotSpecialties(
    'Range Master',
    'M2 11v10m20-10v10M2 16h20M12 2l2 4 4 1-3 3-3-1-3 1-3-3 4-1z',
  ),
  sniper: pilotSpecialties(
    'Sniper',
    'M12 4a8 8 0 1 1-.01 0M12 2v6m0 8v6M2 12h6m8 0h6M12 12h.2',
  ),
  blood_stalker: pilotSpecialties(
    'Blood Stalker',
    'M12 2c-1 3-7 9-7 13a7 7 0 0 0 14 0c0-4-6-10-7-13zM12 11v7m-4-3h8',
  ),
  multi_tasker: pilotSpecialties(
    'Multi-Tasker',
    'M12 3a3 3 0 1 1-.01 0M6 21v-4a6 6 0 0 1 12 0v4M2 13V6h4m12 0h4v7',
  ),
  jumping_jack: pilotSpecialties(
    'Jumping Jack',
    'M5 11l7-8 7 8M5 19l7-8 7 8M12 17v5',
  ),
  hopping_jack: pilotSpecialties(
    'Hopping Jack',
    'M5 15l7-8 7 8M12 13v7M4 21h3m10 0h3',
  ),
  shaky_stick: pilotSpecialties(
    'Shaky Stick',
    'M5 21h14M10 21l4-9M11 7l7 2-2 4-7-2zM3 4l3 3-3 3M20 3l2 3-1 2',
  ),

  environmental_specialist_fog: terrainAndWeatherSkills(
    'Fog specialist',
    'M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM7 9h7m-4 3h7m-8 3h5',
  ),
  environmental_specialist_light: terrainAndWeatherSkills(
    'Low-light specialist',
    'M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM11 7a5 5 0 1 0 5 6q-6 0-5-6z',
  ),
  environmental_specialist_rain: terrainAndWeatherSkills(
    'Rain specialist',
    'M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM12 7l-3 5a3 3 0 1 0 6 0z',
  ),
  environmental_specialist_snow: terrainAndWeatherSkills(
    'Snow specialist',
    'M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM12 7v9m-4-7 8 5m0-5-8 5',
  ),
  environmental_specialist_wind: terrainAndWeatherSkills(
    'Wind specialist',
    'M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM7 10h7a1.5 1.5 0 1 0-1-2m-5 6h7',
  ),
  forest_ranger: terrainAndWeatherSkills(
    'Forest Ranger',
    'M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM12 6 7 14h10zM12 14v3',
  ),
  swamp_beast: terrainAndWeatherSkills(
    'Swamp Beast',
    'M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM7 10q2-2 5 0t5 0M8 14q2-2 4 0t4 0',
  ),

  prototype_dni: neuralInterfaces(
    'Prototype neural interface',
    'M10 21H6v-5H3l3-5a8 8 0 1 1 14 3v7M15 4l-4 7h5l-3 6',
  ),
  vdni: neuralInterfaces(
    'Virtual neural interface',
    'M11 21H7v-5H3l3-5a8 8 0 1 1 14 3v7M14 7a3 3 0 1 1-.01 0M14 13v3h6',
  ),

  distance: weaponReadouts(
    'Distance in hexes',
    'M7 3h10l5 9-5 9H7l-5-9zM7 12h10m-8-2-2 2 2 2m6-4 2 2-2 2',
  ),
  damage: weaponReadouts('Damage on hit', '@impact'),
  ammo: weaponReadouts('Ammunition', '@ammo'),
  shutdown: weaponReadouts('Shutdown', 'M12 2v10M6 5a9 9 0 1 0 12 0'),
  other: weaponReadouts(
    'Other modifier',
    'M6 6a3 3 0 1 1-.01 0M9 9h12M3 16h12M18 13a3 3 0 1 1-.01 0',
  ),
};

export type ShotSymbol = keyof typeof shotSymbols;
