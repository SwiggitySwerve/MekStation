/**
 * A failed piloting check drops a Mek: its armor, structure, criticals and
 * pilot take what the log says. MegaMek 48fcb2f64 TWGameManager.java:24785-25275.
 */
import type { SeededRandom } from '@/simulation/core/SeededRandom';

import { runPSRPhase } from '@/simulation/runner/phases/postCombatPsr';
import {
  Facing,
  GameEventType as Event,
  GameSide,
  type ICriticalHitResolvedPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IHexGrid,
  type IPSRTriggeredPayload,
  type IUnitDestroyedPayload,
  type IUnitFellPayload,
  PSRTrigger,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';

import { buildDefaultCriticalSlotManifest } from '../criticalHitResolution';
import { createEnvironmentalConditions } from '../environmentalModifiers';
import { resolveFallPilotDamageAvoidance } from '../fallMechanics';
import {
  createPSRTriggeredEvent,
  createPilotHitEvent,
  createUnitFellEvent,
} from '../gameEvents';
import { serializeEvent } from '../gameEvents/serialization';
import {
  createGameSession,
  hydrateGameSessionFromEvents,
  startGame,
} from '../gameSessionCore';
import { appendEvent } from '../gameSessionEvents';
import { attemptStandUp, resolvePendingPSRs } from '../gameSessionPSR';
import { createHexGrid } from '../hexGrid';
import { coordToKey } from '../hexMath';
import { createDiceRoll } from '../hitLocation';
import { appendUnitFall } from '../unitFall';

/** A failed 5+ check, landing on the front with the hits on location 7. */
const FALLS = [1, 1, 1];
const TORSO = [3, 4];
const PILOT_SAFE = [6, 6];

/** A check rolled 12, landing on the front; a pilot who is out already makes
 * no roll to stay awake. */
const OUT_COLD = [6, 6, 1, ...TORSO];

/** Ones fail the check and the pilot's own roll; the dead roll no further. */
const LAST_WOUND = [...FALLS, ...TORSO, 1, 1];

function script(values: readonly number[]) {
  let drawn = 0;
  const roller = () => {
    const die = values[drawn++];
    if (die === undefined) throw new Error(`unscripted die ${drawn}`);
    return createDiceRoll(die, die);
  };
  return { roller, drawn: () => drawn };
}

function battle(
  overrides: Partial<IGameUnit> = {},
  gravity?: number,
): IGameSession {
  return startGame(
    createGameSession(
      {
        mapRadius: 4,
        turnLimit: 0,
        victoryConditions: ['elimination'],
        optionalRules: [],
        ...(gravity === undefined
          ? {}
          : {
              environmentalConditions: createEnvironmentalConditions({
                gravity,
              }),
            }),
      },
      [turnUnit('p', overrides), turnUnit('o')],
    ),
    GameSide.Player,
  );
}

/** A pilot with this many wounds, awake or out. */
function wounded(
  session: IGameSession,
  wounds: number,
  awake: boolean,
): IGameSession {
  return appendEvent(
    session,
    createPilotHitEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      session.currentState.phase,
      'p',
      wounds,
      wounds,
      'heat',
      true,
      awake,
    ),
  );
}

const knockedOut = (session: IGameSession) => wounded(session, 2, false);

function owesCheck(
  session: IGameSession,
  fallDrop?: IPSRTriggeredPayload['fallDrop'],
): IGameSession {
  return appendEvent(
    session,
    createPSRTriggeredEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      phase: session.currentState.phase,
      unitId: 'p',
      reason: 'Damage',
      additionalModifier: 0,
      triggerSource: 'damage',
      reasonCode: PSRTrigger.PhaseDamage20Plus,
      fallDrop,
    }),
  );
}

function resolve(
  before: IGameSession,
  dice: readonly number[],
  grid?: IHexGrid,
) {
  const { drawn, roller } = script(dice);
  const after = resolvePendingPSRs(before, roller, grid);
  expect(drawn()).toBe(dice.length);
  // The log alone rebuilds the same battle, and every event can be stored.
  expect(() => after.events.map((e) => serializeEvent(e))).not.toThrow();
  expect(
    hydrateGameSessionFromEvents(
      after.id,
      JSON.parse(JSON.stringify(after.events)) as IGameEvent[],
    ).currentState,
  ).toEqual(after.currentState);
  return {
    after,
    added: after.events.slice(before.events.length),
    unit: after.currentState.units.p,
  };
}

const payloadsOf = <T>(events: readonly IGameEvent[], type: Event) =>
  events
    .filter((event) => event.type === type)
    .map((event) => event.payload as T);
const fallOf = (events: readonly IGameEvent[]) =>
  payloadsOf<IUnitFellPayload>(events, Event.UnitFell)[0];
const hitsOf = (events: readonly IGameEvent[]) =>
  payloadsOf<IDamageAppliedPayload>(events, Event.DamageApplied).map(
    ({ damage, location }) => [location, damage],
  );

function board(
  hexes: Readonly<Record<string, { elevation?: number; water?: number }>>,
) {
  const grid = createHexGrid({ radius: 4 });
  for (const [key, { elevation = 0, water }] of Object.entries(hexes)) {
    const hex = grid.hexes.get(key);
    if (!hex) throw new Error(`No hex ${key}`);
    grid.hexes.set(key, {
      ...hex,
      elevation,
      terrain:
        water === undefined
          ? hex.terrain
          : JSON.stringify([{ type: TerrainType.Water, level: water }]),
    });
  }
  return grid;
}

describe('a fall after a failed check', () => {
  it('damages the armor it reports and lets the pilot roll', () => {
    const { added, unit } = resolve(owesCheck(battle()), [
      ...FALLS,
      ...TORSO,
      ...PILOT_SAFE,
    ]);
    expect(fallOf(added)).toMatchObject({
      fallDamage: 5,
      pilotDamage: 0,
      newFacing: Facing.North,
    });
    expect(hitsOf(added)).toEqual([['center_torso', 5]]);
    expect(unit.armor.center_torso).toBe(19);
    expect(unit).toMatchObject({ prone: true, pilotWounds: 0 });
  });

  it('uses the mass of the unit, in 5-point groups on the side it lands on', () => {
    const { added, unit } = resolve(owesCheck(battle({ tonnage: 80 })), [
      // Fails, then turns two hexsides onto its right side.
      ...[1, 1, 3],
      ...[4, 4],
      ...[4, 5],
      ...PILOT_SAFE,
    ]);
    expect(fallOf(added)).toMatchObject({ fallDamage: 8 });
    expect(hitsOf(added).map(([, damage]) => damage)).toEqual([5, 3]);
    expect(unit.facing).toBe(fallOf(added).newFacing);
    // The torso lands square with the hips.
    expect(unit.secondaryFacing).toBe(unit.facing);
    expect(unit.facing).toBe(Facing.Southeast);
  });

  it('wounds the pilot when the second roll fails', () => {
    const { added, unit } = resolve(owesCheck(battle()), [
      ...FALLS,
      ...TORSO,
      ...[1, 1],
      ...[6, 6],
    ]);
    expect(fallOf(added).pilotDamage).toBe(1);
    expect(payloadsOf(added, Event.PilotHit)).toMatchObject([
      { unitId: 'p', source: 'fall', wounds: 1, totalWounds: 1 },
    ]);
    expect(unit.pilotWounds).toBe(1);
  });

  it('falls harder, and is harder on the pilot, from a height', () => {
    // 50 tons, two levels: 15 damage and the pilot needs 6+.
    const dice = [...FALLS, ...TORSO, ...TORSO, ...TORSO];
    const hurt = resolve(owesCheck(battle(), { height: 2 }), [
      ...dice,
      ...[2, 3],
      ...[6, 6],
    ]);
    expect(fallOf(hurt.added)).toMatchObject({
      fallDamage: 15,
      pilotDamage: 1,
    });
    expect(hurt.unit.armor.center_torso).toBe(9);
    const safe = resolve(owesCheck(battle(), { height: 2 }), [
      ...dice,
      ...[3, 3],
    ]);
    expect(safe.unit.pilotWounds).toBe(0);
  });

  it.each([
    [2, 10],
    [0.5, 3],
  ])('scales with a gravity of %d', (gravity, fallDamage) => {
    const { added } = resolve(owesCheck(battle({}, gravity)), [
      ...FALLS,
      ...Array.from({ length: Math.ceil(fallDamage / 5) }, () => TORSO).flat(),
      ...PILOT_SAFE,
    ]);
    expect(fallOf(added).fallDamage).toBe(fallDamage);
  });

  it('halves a fall in the water the unit stands in', () => {
    const before = owesCheck(battle());
    const grid = board({
      [coordToKey(before.currentState.units.p.position)]: { water: 1 },
    });
    const { added } = resolve(
      before,
      [...FALLS, ...TORSO, ...PILOT_SAFE],
      grid,
    );
    expect(fallOf(added).fallDamage).toBe(2);
  });

  it('rolls criticals where a bare location takes structure damage', () => {
    const armorByLocation = {
      ...turnUnit('p').armorByLocation,
      center_torso: 0,
    };
    const { added, unit } = resolve(owesCheck(battle({ armorByLocation })), [
      ...FALLS,
      ...TORSO,
      // Two criticals, both engine.
      ...[5, 5],
      ...[1, 1],
      ...[1, 2],
      ...PILOT_SAFE,
    ]);
    expect(unit.structure.center_torso).toBe(11);
    expect(payloadsOf(added, Event.CriticalHitResolved)).toHaveLength(2);
    expect(unit.componentDamage?.engineHits).toBe(2);
  });

  it('marks the slots two rear criticals hit, and never the same one twice', () => {
    const { roller } = script([
      // Fails, then lands on its back: 5 and 3 to the rear center torso.
      ...[1, 1, 4],
      ...TORSO,
      ...TORSO,
      // One critical each, both on the same first dice.
      ...[4, 4],
      ...[1, 1],
      ...[4, 4],
      ...[1, 1],
      ...Array.from({ length: 20 }, (_, index) => (index % 6) + 1),
    ]);
    const before = owesCheck(
      battle({
        tonnage: 80,
        armorByLocation: {
          ...turnUnit('p').armorByLocation,
          center_torso_rear: 0,
        },
        criticalSlotManifest: buildDefaultCriticalSlotManifest(),
      }),
    );
    const after = resolvePendingPSRs(before, roller);
    const criticals = payloadsOf<ICriticalHitResolvedPayload>(
      after.events.slice(before.events.length),
      Event.CriticalHitResolved,
    );
    expect(criticals).toHaveLength(2);
    expect(criticals[0].slotIndex).not.toBe(criticals[1].slotIndex);
    const slots = after.currentState.units.p.criticalSlotManifest?.center_torso;
    expect(
      slots?.filter(({ destroyed }) => destroyed).map((s) => s.slotIndex),
    ).toEqual(criticals.map(({ slotIndex }) => slotIndex).sort());
  });

  it('counts damage that moves inward once towards the 20 points', () => {
    const { unit } = resolve(
      owesCheck(
        battle({
          armorByLocation: { ...turnUnit('p').armorByLocation, left_arm: 0 },
          structureByLocation: {
            ...turnUnit('p').structureByLocation,
            left_arm: 2,
          },
        }),
      ),
      // The arm takes 2 of the 5 points and passes 3 on.
      [...FALLS, ...[5, 5], ...PILOT_SAFE],
    );
    expect(unit.destroyedLocations).toContain('left_arm');
    expect(unit.damageThisPhase).toBe(5);
  });

  it('can break through armor on a location roll of 2', () => {
    const { unit } = resolve(owesCheck(battle()), [
      ...FALLS,
      ...[1, 1],
      // One critical, engine.
      ...[4, 4],
      ...[1, 1],
      ...PILOT_SAFE,
    ]);
    expect(unit.structure.center_torso).toBe(16);
    expect(unit.componentDamage?.engineHits).toBe(1);
  });

  it.each([
    // A 9 scores one critical; hardened armor that held takes 2 off the roll.
    ['STANDARD', 1],
    ['HARDENED', 0],
  ])('rolls through %s armor for %i engine criticals', (type, engineHits) => {
    const { unit } = resolve(
      owesCheck(battle({ armorTypeByLocation: { center_torso: type } })),
      [
        ...FALLS,
        ...[1, 1],
        ...[4, 5],
        ...(engineHits > 0 ? [1, 1] : []),
        ...PILOT_SAFE,
      ],
    );
    expect(unit.componentDamage?.engineHits).toBe(engineHits);
  });

  it('cannot break through Ferro-Lamellor armor that stopped the group', () => {
    // 60 tons falls for 5 and 1; the armor reduces the 1 to nothing.
    const { added } = resolve(
      owesCheck(
        battle({
          tonnage: 60,
          armorTypeByLocation: { center_torso: 'FERRO_LAMELLOR' },
        }),
      ),
      [...FALLS, ...TORSO, ...[1, 1], ...PILOT_SAFE],
    );
    expect(hitsOf(added)).toHaveLength(2);
    expect(payloadsOf(added, Event.CriticalHitResolved)).toEqual([]);
  });

  it('drops a unit whose pilot is out cold, whatever the dice say', () => {
    const { added, unit } = resolve(owesCheck(knockedOut(battle())), OUT_COLD);
    expect(unit).toMatchObject({ pilotWounds: 3, pilotConscious: false });
    expect(payloadsOf(added, Event.PSRResolved)).toMatchObject([
      { automaticFailure: true, passed: false },
    ]);
    expect(unit.prone).toBe(true);
    expect(unit.armor.center_torso).toBe(19);
  });

  it.each([
    // Rounds, structure left in the side torso, damage this phase.
    [2, 5, 7],
    // The torso keeps 7 of 20 and passes 13 on, which count once.
    [20, 0, 25],
  ])('sets off %i rounds that a critical hits', (rounds, left, phaseDamage) => {
    const before = owesCheck(
      battle({
        armorByLocation: { ...turnUnit('p').armorByLocation, left_torso: 0 },
        ammoConstruction: [
          {
            binId: 'bin',
            weaponType: 'LRM 10',
            location: 'left_torso',
            maxRounds: rounds,
            damagePerRound: 1,
            isExplosive: true,
          },
        ],
        criticalSlotManifest: {
          left_torso: [
            {
              slotIndex: 0,
              componentType: 'ammo',
              componentName: 'LRM 10 Ammo',
              ammoBinId: 'bin',
              destroyed: false,
            },
          ],
        },
      }),
    );
    const { roller } = script([
      ...FALLS,
      ...[4, 4],
      // One critical, then sixes keep the pilot awake.
      ...[4, 4],
      ...Array.from({ length: 12 }, () => 6),
    ]);
    const after = resolvePendingPSRs(before, roller);
    const added = after.events.slice(before.events.length);
    expect(payloadsOf(added, Event.AmmoExplosion)).toMatchObject([
      { unitId: 'p', location: 'left_torso' },
    ]);
    // Five points from the fall and the rest from the bin.
    expect(after.currentState.units.p.structure.left_torso).toBe(left);
    expect(after.currentState.units.p.damageThisPhase).toBe(phaseDamage);
    expect(new Set(added.map((event) => event.phase))).toEqual(
      new Set([before.currentState.phase]),
    );
  });

  it('stops when the head breaks, with no roll against the fall', () => {
    const { added, unit } = resolve(
      owesCheck(
        battle({
          armorByLocation: { ...turnUnit('p').armorByLocation, head: 0 },
        }),
      ),
      // The broken head wounds the pilot, who stays awake for a moment.
      [...FALLS, ...[6, 6], ...[6, 6]],
    );
    expect(unit.destroyed).toBe(true);
    expect(payloadsOf(added, Event.UnitDestroyed)).toHaveLength(1);
    expect(fallOf(added).pilotDamage).toBe(0);
  });

  it('does not drop a unit that is already down', () => {
    const down = resolve(owesCheck(battle()), [
      ...FALLS,
      ...TORSO,
      ...PILOT_SAFE,
    ]).after;
    const { added } = resolve(owesCheck(down), []);
    expect(added).toEqual([]);
  });

  it('kills the pilot on the sixth wound', () => {
    const { added, unit } = resolve(
      owesCheck(wounded(battle(), 5, true)),
      LAST_WOUND,
    );
    expect(unit).toMatchObject({ destroyed: true, pilotWounds: 6 });
    expect(payloadsOf(added, Event.UnitDestroyed)).toMatchObject([
      { unitId: 'p', cause: 'pilot_death' },
    ]);
  });

  it('keeps reading a fall recorded before falls did damage', () => {
    const session = battle();
    const recorded = appendEvent(
      session,
      createUnitFellEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        session.currentState.phase,
        'p',
        5,
        Facing.South,
        1,
      ),
    );
    expect(recorded.currentState.units.p).toMatchObject({
      prone: true,
      facing: Facing.South,
      pilotWounds: 0,
      armor: session.currentState.units.p.armor,
    });
  });
});

describe('the Core seatbelt check, a house rule', () => {
  // CoreRulesPilot.java:218-242: piloting 5 plus the levels fallen.
  it.each([
    // [case, the failed roll's target, height, pilot's dice, wounds off, on]
    ['leaves out what the damage added', 11, 0, [3, 3], 1, 0],
    ['adds every level fallen', 5, 1, [2, 3], 0, 1],
  ])('%s', (_case, pilotingTarget, height, pilot, off, on) => {
    const wounds = (optionalRules: readonly string[]) => {
      const before = battle();
      const dice = [
        1,
        ...Array.from({ length: height + 1 }, () => TORSO).flat(),
        ...pilot,
      ];
      return appendUnitFall(
        { ...before, config: { ...before.config, optionalRules } },
        {
          unitId: 'p',
          pilotingTarget,
          drop: { height },
          d6Roller: () => dice.shift() ?? 6,
        },
      ).currentState.units.p.pilotWounds;
    };
    expect(wounds([])).toBe(off);
    expect(wounds(['core_seatbelt'])).toBe(on);
  });

  it('wounds the pilot of a shut down Mek without a roll', () => {
    let drawn = 0;
    expect(
      resolveFallPilotDamageAvoidance(5, 0, () => ++drawn, [], true, {
        piloting: 5,
        shutdown: true,
      }).pilotDamage,
    ).toBe(1);
    expect(drawn).toBe(0);
  });
});

describe('a failed attempt to stand', () => {
  const down = () =>
    resolve(owesCheck(battle()), [...FALLS, ...TORSO, ...PILOT_SAFE]).after;

  it('drops the unit again with damage', () => {
    const before = down();
    const { roller } = script([1, 4, ...TORSO, 1, 1, 6, 6]);
    const after = attemptStandUp(before, 'p', roller);
    const added = after.events.slice(before.events.length);
    expect(added.map((event) => event.type)).toEqual([
      Event.PSRTriggered,
      Event.PSRResolved,
      Event.UnitFell,
      Event.FacingChanged,
      Event.DamageApplied,
      Event.PilotHit,
    ]);
    expect(fallOf(added)).toMatchObject({
      fallDamage: 5,
      reasonCode: PSRTrigger.StandingUp,
    });
    expect(after.currentState.units.p).toMatchObject({
      prone: true,
      facing: Facing.South,
      pilotWounds: 1,
    });
  });

  it('costs nothing when the roll succeeds', () => {
    const before = down();
    const after = attemptStandUp(before, 'p', script([6]).roller);
    expect(after.currentState.units.p).toMatchObject({
      prone: false,
      armor: before.currentState.units.p.armor,
    });
  });
});

describe('the simulation runner', () => {
  it.each([
    [
      'awake',
      battle({ tonnage: 80 }),
      { height: 1 },
      [
        ...[1, 1, 5],
        ...[3, 4],
        ...[5, 4],
        ...[1, 1],
        ...[2, 6],
        // No critical through the armor, then the pilot is hurt but awake.
        ...[2, 2],
        ...[1, 2],
        ...[6, 6],
      ],
    ],
    ['out cold', knockedOut(battle()), undefined, OUT_COLD],
    ['killed', wounded(battle(), 5, true), undefined, LAST_WOUND],
    ['out cold and killed', wounded(battle(), 5, false), undefined, OUT_COLD],
  ])(
    'drops a unit with its pilot %s exactly as the session does with the same dice',
    (_pilot, standing, drop, dice) => {
      const before = owesCheck(standing, drop);
      const session = resolve(before, dice);

      const events = [...before.events];
      let drawn = 0;
      const state = runPSRPhase({
        state: before.currentState,
        events,
        gameId: before.id,
        random: { next: () => (dice[drawn++] - 0.5) / 6 } as SeededRandom,
      });
      const log = (entries: readonly IGameEvent[]) =>
        entries.map(({ payload, phase, type }) => ({ payload, phase, type }));
      expect(drawn).toBe(dice.length);
      expect(log(events.slice(before.events.length))).toEqual(
        log(session.added),
      );
      expect(state.units.p).toEqual(session.unit);
      const { pilotWounds } = before.currentState.units.p;
      expect(state.units.p.pilotWounds).toBe(pilotWounds + 1);
      expect(
        payloadsOf<IUnitDestroyedPayload>(events, Event.UnitDestroyed).map(
          ({ cause }) => cause,
        ),
      ).toEqual(pilotWounds === 5 ? ['pilot_death'] : []);
    },
  );
});
