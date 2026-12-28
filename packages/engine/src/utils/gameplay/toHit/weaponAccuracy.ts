/**
 * The one owner of a weapon's own to-hit modifier (a pulse laser's -2, a
 * rocket launcher's +1). Every to-hit number goes through `calculateToHit`,
 * which reads it here: battles, the server, the simulator, the computer player
 * and the previews.
 *
 * MegaMek 48fcb2f64a1b adds `WeaponType.getToHitModifier` in
 * ComputeToHit.java:1643-1661 and the ammunition's in ComputeToHit.java:886-889.
 *
 * Why the numbers are in code: the equipment catalog has them only as text on
 * some weapons ("-2 to-hit modifier"). It says nothing about rocket launchers,
 * re-engineered lasers or the Silver Bullet Gauss rifle, and it says -2 for the
 * Clan ER pulse lasers, which get -1.
 */
import {
  RangeBracket,
  type IAttackerState,
  type IToHitModifierDetail,
} from '@/types/gameplay';

/** VariableSpeedPulseLaserWeapon.java:58-75: -3 short, -2 medium, else -1. */
const VARIABLE_SPEED_PULSE: Partial<Record<RangeBracket, number>> = {
  [RangeBracket.Short]: -3,
  [RangeBracket.Medium]: -2,
};
const VARIABLE_SPEED_PULSE_FARTHER = -1;
const VARIABLE_SPEED_PULSE_NAME = /^\w+ (?:variable speed pulse|vsp) laser$/;

/**
 * Whole catalog names, never parts of one: a Heavy Machine Gun is no heavy
 * laser, and an infantry Pulse Laser Rifle has no modifier. The Java class that
 * sets the value follows each line.
 */
const WEAPON_MODIFIERS: readonly (readonly [name: RegExp, value: number])[] = [
  // CLERPulseLaserLarge.java:64, -Medium:64, -Small:67.
  [/^er (?:small|medium|large) pulse laser$/, -1],
  // ISPulseLaserLargePrototype.java:76, -Medium:85, -Small:77.
  [/^prototype (?:small|medium|large) pulse laser$/, -1],
  // ISReengineeredLaserLarge.java:62, -Medium:62, -Small:58.
  [/^(?:small|medium|large) re ?engineered laser$/, -1],
  // ISPulseLaser*.java:63-65, CLPulseLaser*.java:63-65, ISXPulseLaser*.java:64-66,
  // CLImprovedPulseLaserLarge.java:64, ISPulseLaserMediumRecovered.java:84.
  [
    /^(?:improved )?(?:micro|small|medium|large) (?:x )?pulse laser(?: \(recovered prototype\))?$/,
    -2,
  ],
  // CLHeavyLaserLarge.java:64, -Medium:64, -Small:64. Improved heavy lasers: 0.
  [/^(?:heavy (?:small|medium|large)|(?:small|medium|large) heavy) laser$/, 1],
  // ISERLaserLargePrototype.java:71.
  [/^prototype er large laser$/, 1],
  // ISBombastLaser.java:128-142: +2 for the 16-damage shot, the only one here.
  [/^bombast laser$/, 2],
  // ISGAC2.java, ISGAC4.java, ISGAC6.java, ISGAC8.java (weapons/unofficial/).
  [/^gac\/\d+$/, -1],
  // MRMWeapon.java:74-76 with TWRulesWeapons.java:103. The Core rules give 0
  // (CoreRulesWeapons.java:113) and a worse cluster roll instead.
  [/^mrm \d+(?: \((?:i )?os\))?$/, 1],
  // RLWeapon.java:70, PrototypeRLWeapon.java:70, PrimRLWeapon.java:60.
  [/^(?:prototype )?(?:rocket launcher|rl) ?\d+$/, 1],
  // BombISRL10.java:85, BombISRLP10.java:85: a fighter's bomb pods.
  [/^rocket launcher (?:\(prototype\) )?(?:10 )?pod$/, 1],
  // ISMekTaser.java:82, ISBATaser.java:79.
  [/^(?:battlemech|battle armor) taser$/, 1],
  // ISSilverBulletGauss.java:88.
  [/^(?:silver bullet gauss rifle|sbgr)$/, -1],
  // CLPrototypeStreakSRMWeapon.java:67.
  [/^prototype streak srm \d$/, -1],
  // CLBAMGBearhunterSuperheavy.java:66, -ACi:69.
  [/^machine gun \(bearhunter aci?\)$/, 1],
  // CLBALBX.java:80.
  [/^battle armor lb x ac$/, -1],
  // InfantrySupportWireGuidedMissileWeapon.java:68.
  [/^wire guided missile launcher$/, -2],
  // CapMissBarracudaWeapon.java:78, CapMissTeleBarracudaWeapon.java:81.
  [/^capital missile launcher \(barracuda\)$/, -2],
  [/^tele operated missile \(barracuda t\)$/, -2],
];

/** `Medium Pulse Laser (Clan)` and `clan-medium-pulse-laser` are one weapon. */
function accuracyKey(weaponName: string): string {
  return weaponName
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ')
    .replace(/^clan | \(clan\)$/g, '')
    .trim();
}

/**
 * The to-hit modifier of the weapon itself. `rangeBracket` is the bracket of
 * the real distance: a C3 network does not improve it (ComputeToHit.java:1646).
 */
export function weaponToHitModifier(
  weaponName: string | undefined,
  rangeBracket: RangeBracket,
): number {
  if (!weaponName) return 0;
  const name = accuracyKey(weaponName);
  if (VARIABLE_SPEED_PULSE_NAME.test(name)) {
    return VARIABLE_SPEED_PULSE[rangeBracket] ?? VARIABLE_SPEED_PULSE_FARTHER;
  }
  return WEAPON_MODIFIERS.find(([pattern]) => pattern.test(name))?.[1] ?? 0;
}

/** The modifiers of the shooter's weapon and of the round it fires. */
export function calculateWeaponAccuracyModifiers(
  attacker: Pick<
    IAttackerState,
    | 'weaponType'
    | 'firesClusterRound'
    | 'firesArmorPiercingRound'
    | 'apolloGuided'
    | 'riscPulseShot'
  >,
  rangeBracket: RangeBracket,
): readonly IToHitModifierDetail[] {
  const modifiers: IToHitModifierDetail[] = [];
  // LaserWeapon.java:132-141: the Pulse mode's -2 replaces the laser's own
  // modifier. A targeting computer still helps (ComputeAttackerToHitMods.java:341).
  const value = attacker.riscPulseShot
    ? 0
    : weaponToHitModifier(attacker.weaponType, rangeBracket);
  if (attacker.riscPulseShot) {
    modifiers.push({
      name: 'RISC Laser Pulse Module',
      value: -2,
      source: 'equipment',
      description: 'Pulse mode: -2',
    });
  }
  if (value !== 0) {
    modifiers.push({
      name: 'Weapon Accuracy',
      value,
      source: 'equipment',
      description: `${attacker.weaponType}: ${value > 0 ? '+' : ''}${value}`,
    });
  }
  // AmmoType.java:4980-5220: every LB-X cluster round.
  if (attacker.firesClusterRound) {
    modifiers.push({
      name: 'LB-X cluster mode',
      value: -1,
      source: 'equipment',
      description: 'LB-X cluster round: -1',
    });
  }
  // ComputeToHit.java:862-866 with TWRulesAmmo.java:77-88.
  if (attacker.firesArmorPiercingRound) {
    modifiers.push({
      name: 'Armor-Piercing Ammunition',
      value: 1,
      source: 'equipment',
      description: 'Armor-piercing round: +1',
    });
  }
  // ComputeToHit.java:895-899 with TWRulesWeapons.java:126.
  if (attacker.apolloGuided) {
    modifiers.push({
      name: 'Apollo',
      value: -1,
      source: 'equipment',
      description: 'Apollo fire control system: -1',
    });
  }
  return modifiers;
}
