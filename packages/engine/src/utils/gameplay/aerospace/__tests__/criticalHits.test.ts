/**
 * Aerospace critical-hit tests.
 */

import { AerospaceArc } from '../../../../types/unit/AerospaceInterfaces';
import { UNIT_QUIRK_IDS } from '../../quirkModifiers';
import {
  aerospaceCritForLocation,
  applyAerospaceCritical,
  resolveAerospaceCriticalHit,
  type IAerospaceLocationRoll,
  type IStruckAircraft,
} from '../criticalHits';
import { AerospaceEventType, type AerospaceComponent } from '../events';
import {
  AerospaceAttackDirection,
  avionicsPenalty,
  createAerospaceCombatState,
  engineIsGone,
} from '../state';

const { FRONT, SIDE_LEFT, SIDE_RIGHT, REAR } = AerospaceAttackDirection;

function mkState(smallCraft = false) {
  return createAerospaceCombatState({
    maxSI: 6,
    armorByArc: smallCraft
      ? { nose: 10, leftSide: 10, rightSide: 10, aft: 10 }
      : { nose: 10, leftWing: 10, rightWing: 10, aft: 10 },
    heatSinks: 10,
    fuelPoints: 20,
    safeThrust: 6,
    maxThrust: 9,
  });
}

/** A roller that returns these dice in order and fails past the last. */
function dice(...faces: number[]) {
  return () => {
    const face = faces.shift();
    if (face === undefined) throw new Error('The test ran out of dice');
    return face;
  };
}

/** A critical on a fighter whose 2d6 is 4+4, at this location roll. */
function critical(
  location: IAerospaceLocationRoll,
  unit: IStruckAircraft = {},
  ...more: number[]
) {
  return resolveAerospaceCriticalHit({
    unitId: 'asf-1',
    arc: AerospaceArc.NOSE,
    state: mkState(),
    location,
    unit,
    diceRoller: dice(4, 4, ...more),
  });
}

// Aero.java:1337-1469 (MegaMek 48fcb2f64), by location roll 2 to 12.
const FIGHTER: readonly [
  number,
  AerospaceComponent,
  AerospaceComponent,
  AerospaceComponent,
][] = [
  // roll, front, either side, rear
  [2, 'weapon', 'weapon', 'weapon'],
  [3, 'sensor', 'gear', 'heatSink'],
  [4, 'heatSink', 'sensor', 'fuel'],
  [5, 'weapon', 'crew', 'weapon'],
  [6, 'avionics', 'weapon', 'engine'],
  [7, 'controlSurfaces', 'avionics', 'controlSurfaces'],
  [8, 'fcs', 'bomb', 'engine'],
  [9, 'weapon', 'controlSurfaces', 'weapon'],
  [10, 'heatSink', 'engine', 'fuel'],
  [11, 'gear', 'gear', 'heatSink'],
  [12, 'weapon', 'weapon', 'weapon'],
];

// SmallCraft.java:487-633.
const SMALL_CRAFT: readonly [
  number,
  AerospaceComponent,
  AerospaceComponent,
  AerospaceComponent,
  AerospaceComponent,
][] = [
  // roll, front, left, right, rear
  [2, 'crew', 'weapon', 'weapon', 'lifeSupport'],
  [3, 'avionics', 'fcs', 'fcs', 'controlSurfaces'],
  [4, 'weapon', 'sensor', 'sensor', 'weapon'],
  [5, 'rightThruster', 'leftThruster', 'rightThruster', 'door'],
  [6, 'fcs', 'cargo', 'cargo', 'engine'],
  [7, 'weapon', 'weapon', 'weapon', 'weapon'],
  [8, 'controlSurfaces', 'door', 'door', 'dockCollar'],
  [9, 'leftThruster', 'leftThruster', 'rightThruster', 'door'],
  [10, 'weapon', 'avionics', 'avionics', 'weapon'],
  [11, 'sensor', 'engine', 'engine', 'gear'],
  [12, 'kfBoom', 'weapon', 'weapon', 'fuel'],
];

describe("MegaMek's critical table", () => {
  it.each(FIGHTER)(
    'fighter, location %i: front %s, sides %s, rear %s',
    (total, front, side, rear) => {
      const at = (direction: AerospaceAttackDirection) =>
        aerospaceCritForLocation(mkState(), { direction, total });
      expect([FRONT, SIDE_LEFT, SIDE_RIGHT, REAR].map(at)).toEqual([
        front,
        side,
        side,
        rear,
      ]);
    },
  );

  it.each(SMALL_CRAFT)(
    'small craft, location %i: %s, %s, %s, %s',
    (total, ...expected) => {
      const at = (direction: AerospaceAttackDirection) =>
        aerospaceCritForLocation(mkState(true), { direction, total });
      expect([FRONT, SIDE_LEFT, SIDE_RIGHT, REAR].map(at)).toEqual(expected);
    },
  );

  it('strikes it on 8 or more and nothing below', () => {
    const roll = (...faces: number[]) =>
      resolveAerospaceCriticalHit({
        unitId: 'asf-1',
        arc: AerospaceArc.NOSE,
        state: mkState(),
        location: { direction: FRONT, total: 6 },
        diceRoller: dice(...faces),
      });
    expect(roll(4, 3)).toMatchObject({ category: 'none', events: [] });
    expect(roll(4, 4)).toMatchObject({ category: 'avionics' });
  });

  // Damage calls criticalAero itself (TWGameManager.java:23105-23140), past the
  // quirks of criticalEntity (:23254-23259).
  it('adds nothing for Prototype and Poor Workmanship', () => {
    const roll = (total: number) =>
      resolveAerospaceCriticalHit({
        unitId: 'asf-1',
        arc: AerospaceArc.NOSE,
        state: mkState(),
        location: { direction: FRONT, total: 6 },
        unit: { unitQuirks: ['prototype', 'poor_work'] },
        diceRoller: dice(1, total - 1),
      }).category;
    expect(roll(7)).toBe('none');
    expect(roll(8)).toBe('avionics');
  });
});

describe('what a critical does', () => {
  it('counts avionics, sensor and fire control hits', () => {
    expect(critical({ direction: FRONT, total: 6 }).state).toMatchObject({
      avionicsDamaged: true,
    });
    expect(critical({ direction: FRONT, total: 3 }).state.sensorHits).toBe(1);
    expect(critical({ direction: FRONT, total: 8 }).state.fcsHits).toBe(1);
  });

  it('counts an engine hit and adds no heat by itself', () => {
    expect(critical({ direction: REAR, total: 6 }).state).toMatchObject({
      engineHits: 1,
      heat: 0,
      destroyed: false,
    });
  });

  // Aero.java:1496-1507: a second hit weighs 2, a third 5.
  it.each([
    [1, 1],
    [2, 2],
    [3, 5],
  ])('makes %i avionics hits weigh %i', (hits, penalty) => {
    let state = mkState();
    for (let hit = 0; hit < hits; hit++)
      state = applyAerospaceCritical(state, 'avionics');
    expect(avionicsPenalty(state)).toBe(penalty);
  });

  // Aero.java:471-481 and SmallCraft.java:809.
  it.each([
    ['fighter', false, 3],
    ['small craft', true, 6],
  ])('ends a %s with its last engine hit', (_, smallCraft, hits) => {
    let state = mkState(smallCraft);
    for (let hit = 1; hit < hits; hit++)
      state = applyAerospaceCritical(state, 'engine');
    expect(engineIsGone(state)).toBe(false);
    expect(engineIsGone(applyAerospaceCritical(state, 'engine'))).toBe(true);
  });

  it('asks only for a control roll after a control hit', () => {
    const hit = critical({ direction: FRONT, total: 7 });
    expect(hit.state.thrustPenalty).toBe(0);
    expect(hit.events).toEqual([
      expect.objectContaining({
        component: 'controlSurfaces',
        noLastingDamage: true,
      }),
    ]);
  });

  it('keeps the thrust a control hit of an old recording took', () => {
    expect(
      applyAerospaceCritical(mkState(), 'controlSurfaces').thrustPenalty,
    ).toBe(1);
  });

  it('damages the landing gear, which lasts', () => {
    const hit = critical({ direction: FRONT, total: 11 });
    expect(hit.state).toEqual({ ...mkState(), gearHit: true });
    expect(hit.events).toEqual([
      expect.objectContaining({ component: 'gear' }),
    ]);
  });

  it('changes nothing for a part with no counterpart here', () => {
    expect(applyAerospaceCritical(mkState(true), 'door')).toEqual(
      mkState(true),
    );
  });

  it('wounds the pilot on a crew hit unless an implant takes it', () => {
    const crew = { direction: SIDE_LEFT, total: 5 };
    expect(critical(crew).pilotHit).toBe('crew_critical');
    expect(
      critical(crew, { abilities: ['dermal_armor'] }).pilotHit,
    ).toBeUndefined();
  });

  it('blows the aircraft up when a fuel tank hit rolls 10 or more', () => {
    const fuel = { direction: REAR, total: 4 };
    expect(critical(fuel, {}, 5, 4).state).toEqual(mkState());
    const blown = critical(fuel, {}, 5, 5);
    expect(blown.state).toMatchObject({ destroyed: true, currentSI: 0 });
    expect(blown.events.at(-1)).toMatchObject({
      type: AerospaceEventType.UNIT_DESTROYED,
      cause: 'fuel_explosion',
    });
  });

  it('needs only 8 with fragile fuel tanks', () => {
    const blown = critical(
      { direction: REAR, total: 4 },
      { unitQuirks: [UNIT_QUIRK_IDS.FRAGILE_FUEL] },
      4,
      4,
    );
    expect(blown.state.destroyed).toBe(true);
  });
});

describe('a weapon critical', () => {
  const gun = (name: string, arc: AerospaceArc) => ({
    damage: 15,
    longRange: 22,
    name,
    arc,
  });
  const guns = {
    'aft-laser': gun('Medium Laser', AerospaceArc.AFT),
    gauss: gun('Gauss Rifle', AerospaceArc.NOSE),
    laser: gun('Large Laser', AerospaceArc.NOSE),
  };
  const nose = { direction: FRONT, total: 2 };

  it('destroys one of the struck arc, picked by the dice', () => {
    // Two nose guns: a pair of dice of 1+1 picks the first, 1+2 the second.
    expect(
      critical(nose, { weaponFirepowerById: guns }, 1, 1).gun,
    ).toMatchObject({ id: 'gauss' });
    expect(
      critical(nose, { weaponFirepowerById: guns }, 1, 2).gun,
    ).toMatchObject({ id: 'laser' });
  });

  it('passes over a gun already destroyed', () => {
    const hit = critical(
      nose,
      { weaponFirepowerById: guns, destroyedEquipment: ['gauss'] },
      1,
      1,
    );
    expect(hit.gun).toEqual({ id: 'laser', name: 'Large Laser' });
    expect(hit.state.currentSI).toBe(6);
    expect(hit.pilotHit).toBeUndefined();
  });

  it("takes a tenth of a Gauss Rifle's explosion off the structure", () => {
    const hit = critical(nose, { weaponFirepowerById: guns }, 1, 1);
    expect(hit.gun).toEqual({
      id: 'gauss',
      name: 'Gauss Rifle',
      explosion: 2,
    });
    expect(hit.state.currentSI).toBe(4);
    expect(hit.pilotHit).toBe('ammo_explosion');
    expect(hit.events).toContainEqual(
      expect.objectContaining({
        type: AerospaceEventType.SI_REDUCED,
        damageApplied: 2,
      }),
    );
  });

  it('halves the explosion when the aircraft carries CASE', () => {
    const hit = critical(
      nose,
      { weaponFirepowerById: guns, caseProtection: { nose: 'case' } },
      1,
      1,
    );
    expect(hit.state.currentSI).toBe(5);
  });

  it('records the hit when the arc has no gun to lose', () => {
    const hit = critical(nose);
    expect(hit.gun).toBeUndefined();
    expect(hit.events).toEqual([
      expect.objectContaining({ component: 'weapon' }),
    ]);
  });
});
