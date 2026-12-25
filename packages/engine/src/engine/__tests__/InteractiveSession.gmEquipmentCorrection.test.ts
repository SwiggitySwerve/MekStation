/**
 * A game master takes one critical hit back. What it destroyed works again,
 * what other hits destroyed does not, and the hit stays in the log as rolled.
 */
import type {
  ICriticalHitResolvedPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { deriveUnitCombatDeltas } from '@/lib/battle-session/outcome/combatOutcome';
import { GameEventType, GameSide, PSRTrigger } from '@/types/gameplay';
import { gmCorrectionSchema } from '@/types/gameplay/GmCorrectionSchema';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState';
import { correctableAmmoBins } from '@/utils/gameplay/gmCorrectionRules';
import {
  gmEquipmentCorrection,
  hitsTakenBack,
  offeredHits,
} from '@/utils/gameplay/gmEquipmentCorrection';

import type { InteractiveSession } from '../InteractiveSession';

import { createMinimalGrid } from '../GameEngine.helpers';
import { catalogBattle } from './catalogBattle';
import { recordHit, recordPayload } from './recordHit';

const MECHS = 'battlemechs/';
const ATLAS = `${MECHS}2-star-league/standard/Atlas AS7-D`;
const CLAWS = `${MECHS}3-succession-wars/experimental/Crusader CRD-3R (Crael)`;
const TALONS = `${MECHS}6-dark-age/experimental/Caesar CES-5D`;
const JUMPER = `${MECHS}1-age-of-war/advanced/Guillotine GLT-3N`;
const COMPUTER = `${MECHS}3-succession-wars/advanced/Dasher D`;
const QUAD = `${MECHS}1-age-of-war/standard/Scorpion SCP-1N`;
const TANK = "vehicles/Manticore Heavy Tank 'The Ballista'";

const target = (session: InteractiveSession): IUnitGameState =>
  session.getState().units.target;

function takeBack(session: InteractiveSession, hitSequence: number): void {
  const worked = gmEquipmentCorrection(session.getSession(), hitSequence);
  if ('refusal' in worked) throw new Error(worked.refusal);
  // As a hosted order travels.
  const sent = gmCorrectionSchema.parse(
    JSON.parse(JSON.stringify(worked.correction)),
  );
  expect(sent).toEqual(worked.correction);
  session.applyGmCorrection(sent);
}

function refusal(
  session: InteractiveSession,
  hitSequence: number,
): string | undefined {
  const worked = gmEquipmentCorrection(session.getSession(), hitSequence);
  return 'refusal' in worked ? worked.refusal : undefined;
}

/** Damage without the empty map of actuators, which says nothing. */
const damageOf = (unit: IUnitGameState) => {
  const { actuatorsByLocation, ...rest } = unit.componentDamage!;
  return Object.keys(actuatorsByLocation ?? {}).length > 0
    ? unit.componentDamage
    : rest;
};

/** The hits that can go; those that stay are named with a reason. */
const offered = (session: InteractiveSession): readonly number[] =>
  offeredHits(session.getSession())
    .filter((hit) => !hit.refusal)
    .map(({ hitSequence }) => hitSequence);

/** The first slot of this kind on the target. */
function slotOf(
  session: InteractiveSession,
  type: string,
  place = '',
): readonly [string, number] {
  for (const [location, slots] of Object.entries(
    target(session).criticalSlotManifest!,
  ))
    for (const slot of slots)
      if (slot.componentType === type && location.includes(place))
        return [location, slot.slotIndex];
  throw new Error(`No ${type}`);
}

/** The roll a gyro or leg hit asks for, as the engine records it. */
function recordRoll(session: InteractiveSession, gyro: number): object {
  const roll = {
    unitId: 'target',
    reason: gyro ? 'Gyro hit' : 'Hip destroyed',
    additionalModifier: gyro ? 3 * gyro : 2,
    triggerSource: gyro ? 'gyro_critical' : 'actuator_critical',
    reasonCode: gyro ? PSRTrigger.GyroHit : PSRTrigger.HipActuatorDestroyed,
  };
  recordPayload(session, GameEventType.PSRTriggered, roll);
  return roll;
}

const repairs = (session: InteractiveSession) => {
  const delta = deriveUnitCombatDeltas(session.getSession()).find(
    ({ unitId }) => unitId === 'target',
  )!;
  return {
    hits: (delta.criticalHits ?? []).map(({ slotIndex }) => slotIndex),
    names: delta.destroyedComponents,
  };
};

/** The live state, a replay of the log and its stored form must all agree. */
function expectKept(session: InteractiveSession): void {
  const { id, events, currentState } = session.getSession();
  const stored = JSON.parse(JSON.stringify(events)) as typeof events;
  expect(deriveState(id, stored).units).toEqual(currentState.units);
  expect(hydrateGameSessionFromEvents(id, stored).currentState.units).toEqual(
    currentState.units,
  );
}

const works = (session: InteractiveSession, location: string, slot: number) =>
  target(session).criticalSlotManifest![location].find(
    (entry) => entry.slotIndex === slot,
  )!.destroyed === false;

describe('GM correction of a critical hit', () => {
  it('leaves the unit exactly as if the hit had never happened', () => {
    const inside = (type: string, place?: string) => {
      const { session } = catalogBattle(ATLAS, 3);
      return [ATLAS, ...slotOf(session, type, place)] as const;
    };
    // Weapon, heat sink, jump jet, claw, talon, targeting computer.
    for (const [unit, location, slot] of [
      [ATLAS, 'left_arm', 5],
      [ATLAS, 'left_arm', 4],
      [JUMPER, 'left_torso', 7],
      [CLAWS, 'left_arm', 3],
      [TALONS, 'left_leg', 4],
      [COMPUTER, 'right_torso', 6],
      inside('engine'),
      inside('gyro'),
      inside('sensor'),
      inside('life_support'),
      inside('actuator', 'arm'),
      inside('actuator', 'leg'),
    ] as const) {
      const { session } = catalogBattle(ATLAS, 3, unit);
      const whole = target(session);
      const hit = recordHit(session, location, slot);
      expect(target(session)).not.toEqual(whole);
      expect(offered(session)).toEqual([hit]);
      const rolled = session.getSession().events.slice();
      takeBack(session, hit);
      expect({
        ...target(session),
        componentDamage: damageOf(target(session)),
      }).toEqual({ ...whole, componentDamage: damageOf(whole) });
      expect(session.getSession().events.slice(0, rolled.length)).toEqual(
        rolled,
      );
      expect(repairs(session)).toEqual({ hits: [], names: [] });
      expect(offered(session)).toEqual([]);
      expect(refusal(session, hit)).toMatch(/already been taken back/);
      expectKept(session);
    }
  });

  it('gives back one of two lost pieces of the same name', () => {
    const { session } = catalogBattle(ATLAS, 3, CLAWS);
    const left = recordHit(session, 'left_arm', 3);
    const right = recordHit(session, 'right_arm', 3);
    expect(target(session).destroyedEquipment).toHaveLength(1);
    takeBack(session, left);
    expect(target(session)).toMatchObject({
      leftArmHasClaw: true,
      rightArmHasClaw: false,
    });
    // The other claw is still lost under the same name.
    expect(target(session).destroyedEquipment).toHaveLength(1);
    expect(repairs(session)).toMatchObject({ hits: [3] });
    takeBack(session, right);
    expect(target(session)).toMatchObject({ rightArmHasClaw: true });
    expect(target(session).destroyedEquipment).toEqual([]);
    expectKept(session);
  });

  it('keeps a weapon lost while another hit on it stands', () => {
    const { session } = catalogBattle(ATLAS, 3);
    const first = recordHit(session, 'right_torso', 0);
    const second = recordHit(session, 'right_torso', 1);
    takeBack(session, first);
    expect(target(session).componentDamage!.weaponsDestroyed).toHaveLength(1);
    expect(works(session, 'right_torso', 0)).toBe(true);
    expect(works(session, 'right_torso', 1)).toBe(false);
    takeBack(session, second);
    expect(target(session).componentDamage!.weaponsDestroyed).toEqual([]);
    expectKept(session);
  });

  it('counts a later hit on the slot that works again', () => {
    const battle = catalogBattle(ATLAS, 3);
    const { session } = battle;
    const first = recordHit(session, 'left_arm', 5);
    takeBack(session, first);
    battle.nextWeaponPhase();
    const later = recordHit(session, 'left_arm', 5);
    expect(target(session).componentDamage!.weaponsDestroyed).toHaveLength(1);
    expect(repairs(session).hits).toEqual([5]);
    expect(offered(session)).toEqual([later]);
    takeBack(session, later);
    expect(target(session).componentDamage!.weaponsDestroyed).toEqual([]);
    expect([...hitsTakenBack(session.getSession().events)]).toEqual([
      first,
      later,
    ]);
    expectKept(session);
  });

  it('restores nothing in a location that was destroyed, even one given back', () => {
    const { session } = catalogBattle(ATLAS, 3, CLAWS);
    const hit = recordHit(session, 'left_arm', 3);
    const other = recordHit(session, 'right_arm', 3);
    const arm = { family: 'damage', unitId: 'target', location: 'left_arm' };
    const { armor, structure } = target(session);
    const set = (points: object) =>
      session.applyGmCorrection({ ...arm, ...points } as Parameters<
        typeof session.applyGmCorrection
      >[0]);
    set({ armor: 0, structure: 0 });
    expect(offered(session)).toEqual([other]);
    expect(refusal(session, hit)).toMatch(/location was destroyed as well/);
    set({ armor: armor.left_arm, structure: structure.left_arm });
    expect(target(session).destroyedLocations).toEqual([]);
    expect(refusal(session, hit)).toMatch(/location was destroyed as well/);
    expect(offered(session)).toEqual([other]);
  });

  it("gives a vehicle's gun back, and says why another hit stays", () => {
    const { session } = catalogBattle(ATLAS, 3, TANK);
    const whole = target(session);
    const hit = {
      unitId: 'target',
      location: 'turret',
      slotIndex: 0,
      componentType: 'weapon',
      componentName: 'PPC',
      weaponId: 'gun-1',
      effect: 'weapon_destroyed',
      destroyed: true,
    } satisfies ICriticalHitResolvedPayload;
    const type = GameEventType.CriticalHitResolved;
    const { weaponId: _, ...nameless } = hit;
    const sensors = {
      ...nameless,
      componentType: 'sensor',
      componentName: 'Sensors',
      effect: 'sensor_hit',
      destroyed: false,
    };
    const gun = recordPayload(session, type, hit);
    expect(target(session).componentDamage).toMatchObject({
      weaponsDestroyed: ['gun-1'],
      vehicleCriticalsByLocation: { turret: { weaponsDestroyed: 1 } },
    });
    takeBack(session, gun);
    const { componentDamage, ...rest } = target(session);
    const { componentDamage: before, ...unhurt } = whole;
    expect(rest).toEqual(unhurt);
    expect(componentDamage).toMatchObject(before!);
    expect(componentDamage!.vehicleCriticalsByLocation).toEqual({});
    expect(repairs(session).hits).toEqual([]);
    expectKept(session);

    expect(refusal(session, recordPayload(session, type, sensors))).toMatch(
      /only a destroyed gun/,
    );
    expect(refusal(session, recordPayload(session, type, nameless))).toMatch(
      /did not record which gun/,
    );
    expect(
      refusal(
        session,
        recordPayload(session, type, { ...hit, explosionDamage: 20 }),
      ),
    ).toMatch(/exploded/);
    expect(offered(session)).toEqual([]);
  });

  it('refuses what cannot be right, and records nothing', () => {
    const { session } = catalogBattle(ATLAS, 3);
    const [location, slotIndex] = slotOf(session, 'weapon');
    for (const [payload, reason] of [
      [{ componentType: 'weapon', explosionDamage: 20 }, /exploded/],
      [{ componentType: 'equipment', destroyed: false }, /destroyed nothing/],
    ] as const)
      expect(
        refusal(
          session,
          recordPayload(session, GameEventType.CriticalHitResolved, {
            unitId: 'target',
            location,
            slotIndex,
            componentName: 'Piece',
            effect: 'hit',
            destroyed: true,
            ...payload,
          }),
        ),
      ).toMatch(reason);
    expect(offered(session)).toEqual([]);
    expect(refusal(session, 0)).toMatch(/^Choose the critical hit/);

    // A correction is the battle's own sum, whoever sends it.
    const hit = recordHit(session, 'left_arm', 5);
    const worked = gmEquipmentCorrection(session.getSession(), hit);
    if ('refusal' in worked) throw new Error(worked.refusal);
    const honest = worked.correction;
    const { events } = session.getSession();
    for (const forged of [
      { ...honest, unitId: 'attacker' },
      { ...honest, gear: { partialWingJumpBonus: 9 } },
      { ...honest, slots: [] },
    ])
      expect(() => session.applyGmCorrection(forged)).toThrow(/moved on/);
    expect(session.getSession().events).toHaveLength(events.length);
    // Another hit since then changes the sum.
    recordHit(session, 'right_arm', 5);
    expect(() => session.applyGmCorrection(honest)).toThrow(/moved on/);
  });

  it('drops the piloting roll the hit asked for and keeps the others', () => {
    for (const [type, place, gyro] of [
      ['actuator', 'leg', 0],
      ['gyro', '', 1],
    ] as const) {
      const { session } = catalogBattle(ATLAS, 3);
      const kicked = {
        unitId: 'target',
        reason: 'Kicked',
        additionalModifier: 0,
        triggerSource: 'kicked',
        reasonCode: PSRTrigger.Kicked,
      };
      recordPayload(session, GameEventType.PSRTriggered, kicked);
      const before = target(session);
      const hit = recordHit(session, ...slotOf(session, type, place));
      recordRoll(session, gyro);
      recordPayload(session, GameEventType.PSRTriggered, {
        ...kicked,
        reason: 'Pushed',
      });
      expect(target(session).pendingPSRs).toHaveLength(3);
      takeBack(session, hit);
      expect(target(session).pendingPSRs!.map(({ reason }) => reason)).toEqual([
        'Kicked',
        'Pushed',
      ]);
      expect(damageOf(target(session))).toEqual(damageOf(before));
      expectKept(session);
    }
  });

  it('takes the later of two gyro hits back first while its roll waits', () => {
    const { session } = catalogBattle(ATLAS, 3);
    const [location, slot] = slotOf(session, 'gyro');
    const first = recordHit(session, location, slot);
    recordRoll(session, 1);
    const second = recordHit(session, location, slot + 1);
    recordRoll(session, 2);
    expect(refusal(session, first)).toMatch(/Take that one back first/);
    takeBack(session, second);
    expect(target(session)).toMatchObject({
      componentDamage: { gyroHits: 1 },
      pendingPSRs: [{ additionalModifier: 3 }],
    });
    takeBack(session, first);
    expect(target(session)).toMatchObject({
      componentDamage: { gyroHits: 0 },
      pendingPSRs: [],
    });
    expectKept(session);
  });

  it("keeps a leg hit after a fall, in a quad's front legs too", () => {
    const { session } = catalogBattle(ATLAS, 3, QUAD);
    const hits = Object.entries(target(session).criticalSlotManifest!).flatMap(
      ([location, slots]) =>
        slots
          .filter(({ componentType }) => componentType === 'actuator')
          .map(({ slotIndex }) => recordHit(session, location, slotIndex)),
    );
    // Hip, upper leg, lower leg and foot of four legs.
    expect(hits).toHaveLength(16);
    expect(offered(session)).toEqual(hits);
    recordPayload(session, GameEventType.UnitFell, {
      unitId: 'target',
      newFacing: 0,
    });
    expect(offered(session)).toEqual([]);
    for (const hit of hits)
      expect(refusal(session, hit)).toMatch(/has fallen since/);
  });

  it('keeps a hit something followed from, and says what', () => {
    const { UnitFell, ShutdownCheck, PilotHit, AmmoExplosion, UnitDestroyed } =
      GameEventType;
    const shutdown = { shutdownOccurred: true, heatLevel: 30 };
    const wound = { wounds: 1, totalWounds: 1 };
    for (const [type, place, follows, payload, reason] of [
      ['gyro', '', UnitFell, { newFacing: 0 }, /has fallen/],
      ['actuator', 'leg', UnitFell, { newFacing: 0 }, /has fallen/],
      ['engine', '', ShutdownCheck, shutdown, /has shut down/],
      ['heat_sink', '', ShutdownCheck, shutdown, /has shut down/],
      [
        'engine',
        '',
        AmmoExplosion,
        { source: 'HeatInduced', location: 'left_torso', damage: 1 },
        /exploded from heat/,
      ],
      [
        'engine',
        '',
        PilotHit,
        { ...wound, source: 'heat' },
        /Heat has wounded/,
      ],
      [
        'life_support',
        '',
        PilotHit,
        { ...wound, source: 'suffocation' },
        /want of life support/,
      ],
      [
        'engine',
        '',
        UnitDestroyed,
        { cause: 'engine_destroyed' },
        /lost with its engine/,
      ],
      [
        'ammo',
        '',
        AmmoExplosion,
        { source: 'CritInduced', location: 'left_torso', damage: 1 },
        /ammunition exploded/,
      ],
    ] as const) {
      const { session } = catalogBattle(ATLAS, 3);
      const hit = recordHit(session, ...slotOf(session, type, place));
      expect(offered(session)).toEqual([hit]);
      const other = { ...payload, unitId: 'attacker' };
      recordPayload(session, follows, other);
      expect(offered(session)).toEqual([hit]);
      recordPayload(session, follows, { ...payload, unitId: 'target' });
      expect(refusal(session, hit)).toMatch(reason);
      expect(refusal(session, hit)).toMatch(
        /A correction does not undo that\.$/,
      );
      expect(offeredHits(session.getSession())).toEqual([
        expect.objectContaining({
          hitSequence: hit,
          refusal: expect.stringMatching(reason),
        }),
      ]);
      const { events } = session.getSession();
      expect(() =>
        session.applyGmCorrection({
          family: 'equipment',
          unitId: 'target',
          hitSequence: hit,
          location: 'head',
          componentName: 'Piece',
          componentDamage: {},
          gear: {},
          slots: [],
        }),
      ).toThrow(reason);
      expect(session.getSession().events).toHaveLength(events.length);
    }
  });

  it('keeps a hit that nothing more followed from', () => {
    const { session } = catalogBattle(ATLAS, 3);
    recordPayload(session, GameEventType.UnitFell, {
      unitId: 'target',
      newFacing: 0,
    });
    const gyro = recordHit(session, ...slotOf(session, 'gyro'));
    const arm = recordHit(session, ...slotOf(session, 'actuator', 'arm'));
    // The roll was made and passed.
    const { reason } = recordRoll(session, 1) as { reason: string };
    recordPayload(session, GameEventType.PSRResolved, {
      unitId: 'target',
      reason,
      passed: true,
    });
    expect(offered(session)).toEqual([gyro, arm]);
    recordPayload(session, GameEventType.UnitFell, {
      unitId: 'target',
      newFacing: 0,
    });
    expect(offered(session)).toEqual([arm]);
    takeBack(session, arm);
    expect(refusal(session, gyro)).toMatch(/has fallen/);
  });

  it('gives an ammunition bin back that did not explode', () => {
    const { session } = catalogBattle(ATLAS, 3);
    const [location, slot] = slotOf(session, 'ammo');
    const { ammoBinId } = target(session).criticalSlotManifest![location].find(
      ({ slotIndex }) => slotIndex === slot,
    )!;
    const bins = () =>
      correctableAmmoBins(session.getSession(), 'target').map(
        ({ binId }) => binId,
      );
    const hit = recordHit(session, location, slot);
    expect(bins()).not.toContain(ammoBinId);
    takeBack(session, hit);
    expect(bins()).toContain(ammoBinId);
    expectKept(session);
  });

  it('keeps a cockpit hit', () => {
    const { session } = catalogBattle(ATLAS, 3);
    const hit = recordHit(session, ...slotOf(session, 'cockpit'));
    expect(refusal(session, hit)).toMatch(/kills whoever sits there/);
  });

  it('is undone when the log goes back to before it', () => {
    const { session } = catalogBattle(ATLAS, 3);
    const hit = recordHit(session, 'left_arm', 5);
    const hurt = target(session);
    const { id, events } = session.getSession();
    takeBack(session, hit);
    const back = hydrateGameSessionFromEvents(id, events);
    expect(back.currentState.units.target).toEqual(hurt);
    expect(offeredHits(back).map((entry) => entry.hitSequence)).toEqual([hit]);
  });

  it('holds when the battle goes on and ends', () => {
    const battle = catalogBattle(ATLAS, 3);
    const { session } = battle;
    const laser = recordHit(session, 'left_arm', 5);
    recordHit(session, 'left_arm', 4);
    takeBack(session, laser);
    battle.nextWeaponPhase();
    session.concede(GameSide.Player);
    expect(session.getSession().currentState.status).toBe('completed');
    expect(repairs(session).hits).toEqual([4]);
    expectKept(session);
    expect(() =>
      session.applyGmCorrection({ family: 'heat', unitId: 'target', heat: 1 }),
    ).toThrow(/not in play/);
  });

  it('refuses a kind of correction it does not know', () => {
    expect(
      gmCorrectionSchema.safeParse({ family: 'later', unitId: 'target' })
        .success,
    ).toBe(false);
  });
});
