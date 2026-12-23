/**
 * Phase 2.1 — independent heat-scale examples against the production owners.
 *
 * Expected values come from pinned MegaMek 48fcb2f64 (goalPins.megamek in
 * config/reference-policy/derivation.json), read with
 * `git show 48fcb2f64:<path>`. No published page was verified for this wave,
 * so every rule cites the pinned source instead.
 */

import {
  getAmmoExplosionTN,
  getHeatMovementPenalty,
  getHeatToHitModifier,
  getPilotHeatDamage,
  getShutdownTN,
} from '@/constants/heat';
import { MovementType } from '@/types/gameplay';

import { calculateMovementHeat } from '../movement/modifiers';
import {
  canAttemptHeatStartup,
  canRollHeatStartup,
  getHeatStartupShutdownAction,
} from '../shutdownStartup';
import { getHotDogHeatTargetNumberModifier } from '../spaModifiers';

describe('Phase 2.1 heat scale: shutdown avoid number', () => {
  // HeatShutdownTargets.java:77-80 — 4 + ((heat - 14) / 4) * 2 (integer division).
  // HeatResolver.java:692-704 — no roll below 14; automatic shutdown at 30.
  it.each([
    [13, 0],
    [14, 4],
    [17, 4],
    [18, 6],
    [21, 6],
    [22, 8],
    [25, 8],
    [26, 10],
    [29, 10],
  ])('heat %i -> avoid on %i', (heat, expected) => {
    expect(getShutdownTN(heat)).toBe(expected);
  });

  it('heat 30 is automatic shutdown with no roll (HeatResolver.java:693-704)', () => {
    expect(getShutdownTN(30)).toBe(Infinity);
  });

  // HeatResolver.java:125-127 sets hotDogMod = 1;
  // HeatShutdownTargets.java:143-147 subtracts it from the target.
  it('Hot Dog lowers the avoid number by exactly 1', () => {
    const hotDog = getHotDogHeatTargetNumberModifier(['hot_dog']);
    expect(getHotDogHeatTargetNumberModifier([])).toBe(0);
    expect(getShutdownTN(18, hotDog)).toBe(5);
    expect(getShutdownTN(14, hotDog)).toBe(3);
  });
});

describe('Phase 2.1 heat scale: restart eligibility', () => {
  const shutDown = { shutdown: true, empShutdownTurns: 0 };
  const running = { shutdown: false, empShutdownTurns: 0 };

  // HeatResolver.java:626 — restart only while heat < 30 (standard scale).
  it('a shut-down unit may attempt restart at 29 but not at 30', () => {
    expect(canAttemptHeatStartup(shutDown, 29)).toBe(true);
    expect(canAttemptHeatStartup(shutDown, 30)).toBe(false);
    expect(getHeatStartupShutdownAction(shutDown, 30)).toBe('none');
  });

  // HeatResolver.java:627-629 — no restart while EMP shutdown rounds remain.
  it('EMP shutdown rounds block restart (control)', () => {
    expect(
      canAttemptHeatStartup({ shutdown: true, empShutdownTurns: 1 }, 0),
    ).toBe(false);
  });

  // HeatResolver.java:626/692 — restart and shutdown check are exclusive
  // ("Don't shut down if you just restarted").
  it('chooses startup for a shut-down unit and a check only for a running one at 14+', () => {
    expect(getHeatStartupShutdownAction(shutDown, 20)).toBe('startup');
    expect(getHeatStartupShutdownAction(running, 13)).toBe('none');
    expect(getHeatStartupShutdownAction(running, 14)).toBe('shutdown-check');
  });

  // HeatResolver.java:630-635 — below 14 restart is automatic (no roll);
  // HeatResolver.java:637-640 — an inactive crew cannot roll and stays down.
  it('needs a conscious pilot only when a roll is required', () => {
    expect(
      canRollHeatStartup({ pilotConscious: true }, getShutdownTN(13)),
    ).toBe(false);
    expect(
      canRollHeatStartup({ pilotConscious: true }, getShutdownTN(14)),
    ).toBe(true);
    expect(
      canRollHeatStartup({ pilotConscious: false }, getShutdownTN(14)),
    ).toBe(false);
  });
});

describe('Phase 2.1 heat scale: ammunition explosion avoid number', () => {
  // HeatResolver.java:805-806 — check at 19+, 4 + 2 at 23+ + 2 at 28+.
  it.each([
    [18, 0],
    [19, 4],
    [22, 4],
    [23, 6],
    [27, 6],
    [28, 8],
    [29, 8],
  ])('heat %i -> avoid on %i', (heat, expected) => {
    expect(getAmmoExplosionTN(heat)).toBe(expected);
  });

  it('Hot Dog lowers the ammunition avoid number by 1 (HeatResolver.java:806)', () => {
    const hotDog = getHotDogHeatTargetNumberModifier(['hot_dog']);
    expect(getAmmoExplosionTN(19, hotDog)).toBe(3);
    expect(getAmmoExplosionTN(28, hotDog)).toBe(8 - 1);
  });

  // HeatResolver.java:805-806 on the standard scale (mtHeat
  // false) still rolls against 8 at heat 30+; there is no automatic
  // explosion. openspec/specs/heat-overflow-effects/spec.md "Ammunition check
  // during automatic shutdown" agrees ("a roll of 8 SHALL prevent an
  // explosion").
  it('heat 30 and 35 still roll against 8 on the standard scale', () => {
    expect(getAmmoExplosionTN(30)).toBe(8);
    expect(getAmmoExplosionTN(35)).toBe(8);
  });
});

describe('Phase 2.1 heat scale: pilot damage with damaged life support', () => {
  // TWRulesHeat.java:89-97 — 1 damage at 15+, 2 at 25+ (non-torso cockpit);
  // HeatResolver.java:874 — only with at least one life-support hit.
  it.each([
    [14, 0],
    [15, 1],
    [24, 1],
    [25, 2],
    [40, 2],
  ])('heat %i with one life-support hit -> %i damage', (heat, expected) => {
    expect(getPilotHeatDamage(heat, 1)).toBe(expected);
  });

  it('intact life support takes no damage at any standard heat (control)', () => {
    expect(getPilotHeatDamage(25, 0)).toBe(0);
    expect(getPilotHeatDamage(40, 0)).toBe(0);
  });
});

describe('Phase 2.1 heat scale: movement and to-hit penalties', () => {
  // Entity.java:3983 — standard scale MP loss is heat / 5 (integer).
  it.each([
    [4, 0],
    [5, 1],
    [9, 1],
    [10, 2],
    [24, 4],
    [29, 5],
  ])('heat %i -> %i MP lost', (heat, expected) => {
    expect(getHeatMovementPenalty(heat)).toBe(expected);
  });

  // Entity.java:4854-4867 — +1 each at 8, 13, 17 and 24.
  it.each([
    [7, 0],
    [8, 1],
    [12, 1],
    [13, 2],
    [16, 2],
    [17, 3],
    [23, 3],
    [24, 4],
    [40, 4],
  ])('heat %i -> +%i to hit', (heat, expected) => {
    expect(getHeatToHitModifier(heat)).toBe(expected);
  });
});

describe('Phase 2.1 heat applied: BattleMech movement heat', () => {
  // Engine.java:699-752 for a standard fusion engine without SCM:
  // walk 1, run 2, sprint 3, jump max(3, MP); Mek.java:1793 adds 2 when evading.
  it.each([
    [MovementType.Stationary, 0, 0],
    [MovementType.Walk, 4, 1],
    [MovementType.Run, 6, 2],
    [MovementType.Sprint, 9, 3],
    [MovementType.Evade, 6, 4],
    [MovementType.Jump, 1, 3],
    [MovementType.Jump, 3, 3],
    [MovementType.Jump, 5, 5],
  ])('%s over %i MP -> %i heat', (movementType, mp, expected) => {
    expect(calculateMovementHeat(movementType, mp)).toBe(expected);
  });
});
