/**
 * Which row of the Non-Infantry Weapon Damage Against Infantry Table
 * (TW p.217) a weapon uses against a conventional infantry platoon.
 *
 * MegaMek keeps this as `infDamageClass` on the weapon, default direct fire
 * (WeaponType.java:819, pinned 48fcb2f64). Here it is read from the weapon's
 * name, so the rules below are matched against catalog names.
 *
 * Ammunition is not read here. Infernos and fragmentation missiles have their
 * own rules (`gameSessionSmallUnitResolution.ts`, `fragmentation.ts`); a
 * flechette round counts as a standard one.
 */

import { weaponTypeText } from '../weaponTypeText';

/**
 * The table rows, plus the weapons whose platoon damage does not come from a
 * row: variable speed pulse lasers (a row plus a range bonus), the two plasma
 * weapons (their own dice) and area-effect weapons (their damage, doubled).
 */
export enum InfantryDamageClass {
  DirectFire = 'direct_fire',
  ClusterBallistic = 'cluster_ballistic',
  Pulse = 'pulse',
  ClusterMissile = 'cluster_missile',
  BurstHalfD6 = 'burst_half_d6',
  Burst1D6 = 'burst_1d6',
  Burst2D6 = 'burst_2d6',
  Burst3D6 = 'burst_3d6',
  Burst4D6 = 'burst_4d6',
  Burst6D6 = 'burst_6d6',
  VariableSpeedPulse = 'variable_speed_pulse',
  PlasmaRifle = 'plasma_rifle',
  PlasmaCannon = 'plasma_cannon',
  AreaEffect = 'area_effect',
}

/** What a caller knows about the weapon that is firing. */
export interface IInfantryDamageWeapon {
  readonly weaponId: string;
  readonly weaponName?: string;
  /** Text naming the loaded ammunition; only "cluster" is read, for LB-X. */
  readonly ammoType?: string;
  /** Firing mode id: `cluster`, `double`, `rapid-fire`, `rof-3` and so on. */
  readonly mode?: string;
}

/**
 * Name patterns, first match wins. Names are lower case, with punctuation and
 * the "Clan" tag removed. The MegaMek class that sets each value is cited by
 * file and line under `common/weapons/`.
 */
const RULES: ReadonlyArray<readonly [RegExp, InfantryDamageClass]> = [
  // BA tube artillery is a missile (ISBATubeArtillery.java:80).
  [/^tube artillery/, InfantryDamageClass.ClusterMissile],
  // Artillery, artillery cannons and cruise missiles blanket the hex
  // (actions/compute/ComputeTerrainMods.java:421-428).
  [
    /^(primitive )?(prototype )?(long tom|sniper|thumper)( cannon)?( artillery)?$|\barrow iv\b|^cruise ?missile/,
    InfantryDamageClass.AreaEffect,
  ],

  // Machine guns: CLHeavyMG.java:64, ISHeavyMG.java:67,
  // CLBAMGBearhunterSuperheavy.java:63.
  [
    /bearhunter|^heavy machine gun( array)?$|^hmga$/,
    InfantryDamageClass.Burst3D6,
  ],
  // ISMG.java:65, CLMGA.java:73, CLBAMGHeavy.java:64 (the battle armor
  // "Machine Gun (Heavy)", one row below the Heavy Machine Gun).
  [/^(machine gun( heavy| array)?|mga|mg)$/, InfantryDamageClass.Burst2D6],
  // ISLightMG.java:66, CLLightMGA.java:73, CLBAMG.java:67.
  [
    /^(light machine gun( array)?|lmga|machine gun medium)$/,
    InfantryDamageClass.Burst1D6,
  ],
  // CLBAMGLight.java:66.
  [/^machine gun light$/, InfantryDamageClass.BurstHalfD6],

  // CLBAFlamer.java:65.
  [/^flamer ba$/, InfantryDamageClass.Burst3D6],
  // ISERFlamer.java:67, CLERFlamer.java:66.
  [/^er flamer$/, InfantryDamageClass.Burst2D6],
  // ISHeavyFlamer.java:68, CLHeavyFlamer.java:69, CLBAFlamerHeavy.java:65.
  [/^heavy flamer( ba)?$/, InfantryDamageClass.Burst6D6],
  // ISFlamer.java:64, CLFlamer.java:62, ISVehicleFlamer.java:69.
  [/^(vehicle )?flamer$/, InfantryDamageClass.Burst4D6],

  // CLAPGaussRifle.java:64, CLBAAPGaussRifle.java:62.
  [/^ap gauss rifle$|anti personnel gauss/, InfantryDamageClass.Burst2D6],
  // CLBARecoillessRifleHeavy.java:68, CLBARecoillessRifleMedium.java:70.
  [/^ba recoilless rifle (heavy|medium)$/, InfantryDamageClass.Burst2D6],
  // CLBARecoillessRifleLight.java:68.
  [/^ba recoilless rifle light$/, InfantryDamageClass.Burst1D6],
  // ISBAFiredrakeNeedler.java:62.
  [/^needler firedrake$/, InfantryDamageClass.Burst3D6],
  // ISBAGrenadeLauncherMicro.java:64.
  [/^grenade launcher micro$/, InfantryDamageClass.BurstHalfD6],
  // CLBAGrenadeLauncherHeavy.java:72, CLBAMortarHeavy.java:73,
  // CLBAMortarLight.java:73.
  [
    /^(grenade launcher heavy|mortar (heavy|light))$/,
    InfantryDamageClass.Burst1D6,
  ],

  // VariableSpeedPulseLaserWeapon.java:64 (direct fire) and
  // handlers/VariableSpeedPulseLaserWeaponHandler.java:85-96 (the bonus).
  [/\bvsp\b|variable speed pulse/, InfantryDamageClass.VariableSpeedPulse],
  // CLERPulseLaserSmall.java:66.
  [/^er small pulse laser$/, InfantryDamageClass.Burst1D6],
  // ISPulseLaserSmall.java:64, CLPulseLaserMicro.java:63,
  // ISXPulseLaserSmall.java:65, ISPulseLaserSmallPrototype.java:76.
  [/\b(small|micro) (x )?pulse laser\b/, InfantryDamageClass.Burst2D6],
  // PulseLaserWeapon.java:61; re-engineered lasers inherit it.
  [
    /\b(medium|large) (x )?pulse laser\b|re engineered laser/,
    InfantryDamageClass.Pulse,
  ],

  // HAGWeapon.java:72.
  [/^hag \d+$/, InfantryDamageClass.ClusterBallistic],
  // handlers/plasma/PlasmaRifleHandler.java:171-197.
  [/^plasma rifle$/, InfantryDamageClass.PlasmaRifle],
  // handlers/plasma/PlasmaCannonHandler.java:256-277.
  [/^plasma cannon$/, InfantryDamageClass.PlasmaCannon],

  // MissileWeapon.java:70 and MekMortarWeapon.java:74, which covers rocket
  // launchers, torpedoes, Narc, Thunderbolts and air-to-air missiles too.
  [
    /(lrm|srm|mrm|mml|atm|lrt|srt) ?\d*\b|\brl ?\d+\b|rocket ?launcher|thunderbolt|\bair to air\b|\bi?narc\b|mech mortar|fusillade|c3 remote sensor/,
    InfantryDamageClass.ClusterMissile,
  ],

  // Everything below keeps the default, WeaponType.java:819. It is spelled out
  // so a weapon no rule knows can be told apart from a direct fire weapon.
  // The unofficial GACs and Rail Gun name no class (GACWeapon.java:44,
  // ISRailGun.java:52).
  [
    /\blaser\b|blazer|ppc\b|\b(ac|uac|rac|lac|hvac|gac)\b|autocannon|auto cannon|gauss|magshot|^(rifle cannon|rail gun$)/,
    InfantryDamageClass.DirectFire,
  ],
  [
    /\bams\b|anti missile|point defense|taser|tsemp|\btag\b|fluid gun|nail rivet|grenade launcher|\bpods?\b|pop up mine|bomb rack|fire extinguisher|plasma rifle man portable/,
    InfantryDamageClass.DirectFire,
  ],
  [
    /capital|naval|tele operated|alamo|screen launcher|mass driver|centurion weapon/,
    InfantryDamageClass.DirectFire,
  ],
];

/** Lower case words of a weapon's name (or unnamed id), without "Clan". */
function weaponWords(weaponId: string, weaponName: string | undefined): string {
  return weaponTypeText(weaponId, weaponName)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '' && word !== 'clan')
    .join(' ');
}

/**
 * Whether the mode or ammunition turns the shot into a cluster attack: an
 * LB-X firing cluster rounds (handlers/LBXHandler.java:77-83), or an Ultra,
 * Rotary or rapid-fire autocannon firing more than one shot
 * (handlers/UltraWeaponHandler.java:261-266).
 */
function firesAsCluster(
  words: string,
  { ammoType, mode }: IInfantryDamageWeapon,
): boolean {
  if (/\blb \d+ x\b/.test(words)) {
    return mode === 'cluster' || /cluster/i.test(ammoType ?? '');
  }
  return (
    /\b(ac|uac|rac|lac)\b|autocannon/.test(words) &&
    /^(double|rapid-fire|rof-[2-6])$/.test(mode ?? '')
  );
}

/**
 * The class a rule gives this weapon, or `undefined` when no rule knows its
 * name.
 */
export function matchInfantryDamageClass(
  weapon: IInfantryDamageWeapon,
): InfantryDamageClass | undefined {
  const words = weaponWords(weapon.weaponId, weapon.weaponName);
  if (firesAsCluster(words, weapon)) {
    return InfantryDamageClass.ClusterBallistic;
  }
  return RULES.find(([pattern]) => pattern.test(words))?.[1];
}

/** The class of a weapon; one no rule knows is direct fire, as in MegaMek. */
export function infantryDamageClassFor(
  weapon: IInfantryDamageWeapon,
): InfantryDamageClass {
  return matchInfantryDamageClass(weapon) ?? InfantryDamageClass.DirectFire;
}
