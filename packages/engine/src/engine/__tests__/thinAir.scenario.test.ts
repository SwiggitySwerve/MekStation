/**
 * Vacuum, trace and high pressure in a battle between catalog units, against
 * MegaMek 48fcb2f64: TWGameManager.java:23664-23930 (breaches), 18174-18192
 * (life support), TWDamageManager.java:2206-2214 (battle armor) and
 * PlanetaryConditions.java:588-640 (movement, units that cannot be fielded).
 */
import type {
  IGameEvent,
  IGameSession,
  IGameUnit,
  ILocationBreachedPayload,
  IUnitDestroyedPayload,
} from '@/types/gameplay';

import {
  battleConditions,
  describeBattleConditions,
} from '@/constants/scenario/battleConditions';
import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import {
  createCriticalHitResolvedEvent,
  createDamageAppliedEvent,
} from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState';
import {
  resolveSuffocation,
  withHullBreaches,
} from '@/utils/gameplay/hullBreach';
import {
  getMaxMP,
  resolveRuntimeMovementCapability,
} from '@/utils/gameplay/movement';
import { thinAirDamage } from '@/utils/gameplay/thinAir';

import { adapted, catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** An Inner Sphere XL engine: three engine slots in each side torso. */
const BOMBARD = 'battlemechs/4-clan-invasion/standard/Bombard BMB-013';

type Air = 'standard' | 'high' | 'thin' | 'trace' | 'vacuum';

const battle = (atmosphere: Air, target = ATLAS) =>
  catalogBattle(ATLAS, 3, target, [], {
    conditions: createEnvironmentalConditions({ atmosphere }),
  });

function dice(...faces: number[]) {
  let drawn = 0;
  const roll = () => faces[drawn++] ?? 1;
  return { roll, drawn: () => drawn };
}

/** The session after one hit that left `armor` at a location. */
function struck(session: IGameSession, location: string, armor: number) {
  const from = session.events.length;
  const hit = appendEvent(
    session,
    createDamageAppliedEvent({
      gameId: session.id,
      sequence: from,
      turn: session.currentState.turn,
      phase: GamePhase.WeaponAttack,
      unitId: 'target',
      location,
      damage: 5,
      armorRemaining: armor,
      structureRemaining: 5,
      locationDestroyed: false,
    }),
  );
  return { hit, from };
}

const breached = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.LocationBreached)
    .map(({ payload }) => (payload as ILocationBreachedPayload).location);

const causes = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.UnitDestroyed)
    .map(({ payload }) => (payload as IUnitDestroyedPayload).cause);

describe('a breach check after a hit', () => {
  it.each<[Air, number[], number, number]>([
    // air, breach dice, dice drawn, breaches
    ['vacuum', [5, 5], 2, 1],
    ['vacuum', [5, 4], 2, 0],
    ['trace', [6, 6], 2, 1],
    ['trace', [6, 5], 2, 0],
    ['thin', [6, 6], 0, 0],
    ['standard', [6, 6], 0, 0],
  ])('%s with %j', (atmosphere, faces, drawn, count) => {
    const { hit, from } = struck(
      battle(atmosphere).session.getSession(),
      'right_arm',
      20,
    );
    const die = dice(...faces);
    const after = withHullBreaches(hit, from, die.roll);
    expect(die.drawn()).toBe(drawn);
    expect(breached(after.events)).toHaveLength(count);
  });

  // applyBreachEdge, TWGameManager.java:23608-23640.
  it.each<[string, number[], Partial<IGameUnit>, object]>([
    [
      'holds after a better second roll',
      [5, 5, 2, 3],
      {},
      { drawn: 4, breached: [], edge: 0, note: { roll: 5, held: true } },
    ],
    [
      'gives way after a second bad roll',
      [5, 5, 6, 6, 1, 1],
      { edgePointsRemaining: 2 },
      { drawn: 4, breached: ['right_arm'], edge: 1, note: { roll: 12 } },
    ],
    [
      'costs nothing when the first roll holds',
      [5, 4],
      {},
      { drawn: 2, breached: [], edge: 1, note: undefined },
    ],
    [
      'has no second roll without a point',
      [5, 5],
      { edgePointsRemaining: 0 },
      { drawn: 2, breached: ['right_arm'], edge: 0, note: { roll: 10 } },
    ],
    [
      'has no second roll without the ability',
      [5, 5],
      { abilities: [] },
      { drawn: 2, breached: ['right_arm'], edge: 1, note: { roll: 10 } },
    ],
  ])('with Edge, the hull %s', (_name, faces, pilot, expected) => {
    const { session } = catalogBattle(ATLAS, 3, ATLAS, [], {
      conditions: createEnvironmentalConditions({ atmosphere: 'vacuum' }),
      targetPilot: {
        abilities: ['edge_when_breach'],
        edgePointsRemaining: 1,
        ...pilot,
      },
    });
    const { hit, from } = struck(session.getSession(), 'right_arm', 20);
    const die = dice(...faces);
    const after = withHullBreaches(hit, from, die.roll);
    const checks = after.events.slice(from + 1);
    const unit = after.currentState.units.target;
    expect({
      drawn: die.drawn(),
      breached: unit.componentDamage?.breachedLocations ?? [],
      edge: unit.edgePointsRemaining,
      note: checks[0]?.payload,
    }).toMatchObject(expected);
    expect(
      deriveState(after.id, JSON.parse(JSON.stringify(after.events))).units
        .target,
    ).toEqual(unit);
    // A location that held can still be breached by the next hit.
    if (faces.length === 4) {
      const again = struck(after, 'right_arm', 0);
      expect(
        withHullBreaches(again.hit, again.from, dice().roll).currentState.units
          .target.componentDamage?.breachedLocations,
      ).toEqual(['right_arm']);
    }
  });

  it('is rolled in a live battle, and the log replays to the same state', () => {
    const { session, attacker, fire } = battle('vacuum');
    const laser = attacker.weapons.find(({ name }) =>
      /medium laser/i.test(name),
    );
    // Hit, right arm, breach.
    const { events, diceDrawn } = fire([laser!.id], [6, 6, 1, 2, 6, 6]);
    expect(diceDrawn).toBe(6);
    expect(breached(events)).toEqual(['right_arm']);
    const { id, events: log, currentState } = session.getSession();
    expect(
      deriveState(id, JSON.parse(JSON.stringify(log))).units.target,
    ).toEqual(currentState.units.target);
    expect(
      currentState.units.target.criticalSlotManifest?.right_arm.every(
        (slot) => slot.destroyed,
      ),
    ).toBe(true);
  });

  it('draws no extra dice for the same shot in standard air', () => {
    const { attacker, fire } = battle('standard');
    const laser = attacker.weapons.find(({ name }) =>
      /medium laser/i.test(name),
    );
    expect(fire([laser!.id], [6, 6, 1, 2]).diceDrawn).toBe(4);
  });

  it.each<[string, string, string, string[], string[]]>([
    // case, target, location, breached, destroyed by
    [
      'a side torso takes its arm',
      ATLAS,
      'left_torso',
      ['left_torso', 'left_arm'],
      [],
    ],
    [
      'its rear face is the same torso',
      ATLAS,
      'right_torso_rear',
      ['right_torso', 'right_arm'],
      [],
    ],
    ['the centre torso', ATLAS, 'center_torso', ['center_torso'], ['damage']],
    ['the head', ATLAS, 'head', ['head'], ['pilot_death']],
    [
      'an XL side torso',
      BOMBARD,
      'left_torso',
      ['left_torso', 'left_arm'],
      ['engine_destroyed'],
    ],
  ])('bare armor, %s', (_name, target, location, locations, destroyedBy) => {
    const { hit, from } = struck(
      battle('vacuum', target).session.getSession(),
      location,
      0,
    );
    const die = dice();
    const after = withHullBreaches(hit, from, die.roll);
    expect(die.drawn()).toBe(0);
    expect(breached(after.events)).toEqual(locations);
    expect(causes(after.events)).toEqual(destroyedBy);
  });

  it('silences the weapons and spoils the ammunition of a breached torso', () => {
    const { hit, from } = struck(
      battle('vacuum').session.getSession(),
      'right_torso',
      0,
    );
    const unit = withHullBreaches(hit, from, dice().roll).currentState.units
      .target;
    const slots = unit.criticalSlotManifest!.right_torso;
    const guns = slots.flatMap(({ weaponId }) => (weaponId ? [weaponId] : []));
    expect(guns.length).toBeGreaterThan(0);
    expect(unit.componentDamage!.weaponsDestroyed).toEqual(
      expect.arrayContaining(guns),
    );
    const bins = Object.values(usableAmmo(unit) ?? {}).filter((bin) =>
      /right.?torso/i.test(bin.location),
    );
    expect(bins.length).toBeGreaterThan(0);
    expect(bins.map((bin) => bin.remainingRounds)).toEqual(bins.map(() => 0));
  });

  it('asks for leg actuator piloting rolls and does not roll twice', () => {
    const { hit, from } = struck(
      battle('vacuum').session.getSession(),
      'left_leg',
      0,
    );
    const first = withHullBreaches(hit, from, dice().roll);
    expect(first.currentState.units.target.pendingPSRs).toHaveLength(4);
    const again = struck(first, 'left_leg', 0);
    expect(
      breached(withHullBreaches(again.hit, again.from, dice().roll).events),
    ).toEqual(['left_leg']);
  });

  /** The hit that puts the target's head life support out. */
  const lifeSupportHit = (start: IGameSession) => {
    const slot =
      start.currentState.units.target.criticalSlotManifest!.head.find(
        ({ componentType }) => componentType === 'life_support',
      )!;
    return createCriticalHitResolvedEvent(
      start.id,
      start.events.length,
      start.currentState.turn,
      start.currentState.phase,
      'target',
      'head',
      slot.slotIndex,
      slot.componentType,
      slot.componentName,
      'life support hit',
      true,
    );
  };

  it('wounds a pilot whose life support is hit, each End Phase', () => {
    const start = battle('vacuum').session.getSession();
    const hurt = appendEvent(start, lifeSupportHit(start));
    const after = resolveSuffocation(hurt, () => 6);
    expect(after.currentState.units.target.pilotWounds).toBe(1);
    expect(after.events).toHaveLength(hurt.events.length + 1);
    expect(resolveSuffocation(start, () => 6)).toBe(start);
  });

  it('wounds that pilot when the live battle leaves the End Phase', () => {
    const { session } = battle('vacuum');
    session.appendEvent(lifeSupportHit(session.getSession()));
    const { turn } = session.getSession().currentState;
    while (session.getSession().currentState.turn === turn)
      session.advancePhase();
    expect(session.getSession().currentState.units.target.pilotWounds).toBe(1);
  });

  it('doubles what a battle armor trooper takes', () => {
    expect(
      (['standard', 'thin', 'trace', 'vacuum'] as const).map((atmosphere) =>
        thinAirDamage(
          { airConditions: { atmosphere, temperature: 'normal' } },
          5,
        ),
      ),
    ).toEqual([5, 5, 10, 10]);
  });
});

// TWGameManager.java:23683-23709: every location of a ship but its main turret
// is checked in any air, and each check is on 2 more than elsewhere. The main
// turret is checked only where the air does harm. A ship cannot be fielded in
// trace air or vacuum.
describe("a surface ship's breach checks", () => {
  const SHIP = 'vehicles/Mauna Kea Command Vessel (LRM)';
  const CLEAN = {};
  const CAUSTIC = { taint: 'tainted', taintKind: 'caustic' } as const;

  const afloat = (air: object) =>
    catalogBattle(ATLAS, 10, SHIP, [], {
      conditions: createEnvironmentalConditions(air),
    }).session.getSession();

  it.each<[string, string, number, number[], number, number, object]>([
    // air, location, armor left, breach dice, dice drawn, breaches, conditions
    ['clean', 'Front', 20, [6, 6], 2, 1, CLEAN],
    ['clean', 'Front', 20, [6, 5], 2, 0, CLEAN],
    ['clean', 'Front', 0, [1, 1], 0, 1, CLEAN],
    ['clean', 'Turret', 20, [6, 6], 0, 0, CLEAN],
    ['clean', 'Turret 2', 20, [6, 6], 2, 1, CLEAN],
    ['clean', 'Turret 2', 20, [6, 5], 2, 0, CLEAN],
    ['caustic', 'Front', 20, [6, 5], 2, 0, CAUSTIC],
    ['caustic', 'Front', 20, [6, 6], 2, 1, CAUSTIC],
    ['caustic', 'Turret', 20, [6, 5], 2, 0, CAUSTIC],
    ['caustic', 'Turret', 20, [6, 6], 2, 1, CAUSTIC],
  ])(
    'in %s air: %s with %i armor, %j',
    (_name, location, armor, faces, drawn, count, air) => {
      const { hit, from } = struck(afloat(air), location, armor);
      const die = dice(...faces);
      const after = withHullBreaches(hit, from, die.roll);
      expect(die.drawn()).toBe(drawn);
      expect(breached(after.events)).toEqual(count ? [location] : []);
    },
  );

  it('is rolled for a shot in a live battle', () => {
    const { attacker, fire } = catalogBattle(ATLAS, 10, SHIP);
    const lrm = attacker.weapons.find(({ name }) => /LRM/i.test(name));
    // A hit, two groups of missiles on the front, and a 12 to breach.
    const { events } = fire([lrm!.id], [6, 6, 1, 1, 3, 3, 3, 3, 6, 6]);
    expect(breached(events)).toEqual(['Front']);
    expect(causes(events)).toEqual(['damage']);
  });

  it('is sunk by a breach in clean air', () => {
    const { hit, from } = struck(afloat(CLEAN), 'Front', 20);
    const after = withHullBreaches(hit, from, dice(6, 6).roll);
    expect(causes(after.events)).toEqual(['damage']);
  });
});

describe('units in air too thin to breathe', () => {
  it.each<[string, RegExp | undefined]>([
    [ATLAS, undefined],
    [
      'battlemechs/1-age-of-war/advanced/Jabberwocky JAW-65A EngineerMech',
      undefined,
    ],
    ['vehicles/Manticore Heavy Tank', /no environmental sealing/],
    ['vehicles/Vedette Medium Tank', /no environmental sealing/],
    ['vehicles/Saracen Medium Hover Tank', /nothing to push against/],
    ['vehicles/Bishop Transport VTOL', /nothing to push against/],
    ['vehicles/Rommel Tank (Sealed)', undefined],
    ['vehicles/Plainsman Medium Hovertank (Sealed)', /nothing to push against/],
  ])('%s', (file, reason) => {
    const { vacuumDoom } = adapted(file, GameSide.Player, 'u');
    if (reason) expect(vacuumDoom).toMatch(reason);
    else expect(vacuumDoom).toBeUndefined();
  });

  it.each<[Air, boolean]>([
    ['vacuum', true],
    ['trace', true],
    ['thin', false],
  ])('%s refuses a tank by name: %s', (atmosphere, refused) => {
    const start = () => battle(atmosphere, 'vehicles/Manticore Heavy Tank');
    if (refused)
      expect(start).toThrow(/target cannot fight in vacuum or trace air/);
    else expect(start).not.toThrow();
  });
});

describe('units in air that harms whoever breathes it', () => {
  // PlanetaryConditions.java:664-693 and ConvInfantry.java:1204.
  it.each<[string, 'tainted' | 'toxic' | undefined]>([
    [ATLAS, undefined],
    [
      'battlemechs/1-age-of-war/advanced/Jabberwocky JAW-65A EngineerMech',
      undefined,
    ],
    ['vehicles/Manticore Heavy Tank', 'toxic'],
    ['vehicles/Rommel Tank (Sealed)', undefined],
    ['vehicles/Plainsman Medium Hovertank (Sealed)', undefined],
    ['infantry/foot-platoon-affs-laser-marine-3067+', 'tainted'],
    ['infantry/foot-platoon-affs-laser-xct-3067+', 'tainted'],
    ['infantry/foot-platoon-laser-xct', undefined],
  ])('%s dies from %s air on', (file, from) => {
    expect(adapted(file, GameSide.Player, 'u').taintDoom?.from).toBe(from);
  });

  it.each([
    [
      ATLAS,
      'vehicles/Manticore Heavy Tank',
      /target cannot fight in toxic air/,
    ],
    ['vehicles/Manticore Heavy Tank', ATLAS, /cannot fight in toxic air/],
  ])('refuses the tank on either side: %s against %s', (own, enemy, why) => {
    const start = (taint: 'tainted' | 'toxic') => () =>
      catalogBattle(own, 3, enemy, [], {
        conditions: createEnvironmentalConditions({ taint }),
      });
    expect(start('toxic')).toThrow(why);
    expect(start('tainted')).not.toThrow();
  });

  it('is named with the other conditions', () => {
    expect(
      describeBattleConditions({ atmosphere: 'thin', taint: 'toxic' }),
    ).toBe('Daylight, Clear, Thin Air, Toxic Air');
  });
});

describe('high pressure and the conditions a battle is set up with', () => {
  it('gives a hovercraft 1 more MP', () => {
    const walk = (atmosphere: Air) => {
      const { session } = battle(
        atmosphere,
        'vehicles/Saracen Medium Hover Tank',
      );
      const unit = session.getSession().currentState.units.target;
      const capability = session.getMovementCapability('target')!;
      return getMaxMP(
        resolveRuntimeMovementCapability(unit, capability)!,
        MovementType.Walk,
      );
    };
    expect(walk('high') - walk('standard')).toBe(1);
  });

  it('keeps no weather in trace or vacuum, and no wind in vacuum', () => {
    const chosen = {
      precipitation: 'heavy_rain',
      fog: 'light_fog',
      wind: 'strong',
      blowingSand: true,
    } as const;
    expect(describeBattleConditions({ ...chosen, atmosphere: 'vacuum' })).toBe(
      'Daylight, Clear, Vacuum',
    );
    expect(battleConditions({ ...chosen, atmosphere: 'trace' })).toMatchObject({
      precipitation: 'none',
      fog: 'none',
      wind: 'strong',
    });
  });
});
